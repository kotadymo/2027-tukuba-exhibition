import csv
import io
import json
import os
import unittest
import zipfile
from unittest.mock import patch

import test_education as fixtures

from app.database import AlertEvent, AlertRule, HazardReason
from app.study import session


def seed(case, db):
    db.add(
        HazardReason(
            id=1,
            name="hand",
            correct_reason="危険",
            wrong_reason="誤答",
            explanation="解説",
        )
    )
    db.flush()
    rule = AlertRule(id=1, name="hand + tool", hazard_reason_id=1)
    db.add(rule)
    db.flush()
    for i in range(1, 4):
        frame, target = case._frame(db, i)
        db.add(case._event(frame, target, rule, i))
    db.commit()


class StudyTests(unittest.TestCase):
    def setUp(self):
        self.case = fixtures.EducationTests()
        self.case.setUp()
        self.addCleanup(self.case.tearDown)
        self.client = self.case.client
        self.env = patch.dict(os.environ, STUDY_TEACHER_KEY="test-key")
        self.env.start()
        self.addCleanup(self.env.stop)
        overrides = fixtures.app.dependency_overrides
        overrides[session] = overrides[fixtures._get_db]
        self.addCleanup(overrides.pop, session)
        with self.case.session_factory() as db:
            seed(self.case, db)

    def call(self, path, data=None, key="test-key", status=200):
        response = self.client.request(
            "GET" if data is None else "POST",
            "/api/study/" + path,
            headers={"Authorization": "Bearer " + key},
            json=data,
        )
        self.assertEqual(response.status_code, status, response.text[:200])
        return (
            response.text.lstrip("\ufeff")
            if path.endswith("export")
            else response.json()
        )

    def prepare(self):
        self.call(
            "teacher/roster", {"group": "A", "names": [f"S{i}" for i in range(35)]}
        )
        for i, c in enumerate(self.call("teacher/candidates")["items"]):
            self.call(
                f"teacher/candidates/{c['id']}",
                {"source": c["source"], "excluded": "重複" if i == 2 else ""},
            )
        self.assertFalse(self.call("teacher/candidates")["items"])
        for items in [[3], [1, 2], [1]]:
            self.call(
                "teacher/tasks",
                {
                    "title": "test",
                    "group": "A",
                    "due": "2099-01-01T00:00:00Z",
                    "items": items,
                },
                status=200 if items == [1] else 422,
            )
        return self.call("teacher/dashboard")["roster"]

    def test_record(self):
        roster = self.prepare()
        code = roster[0]["code"]
        self.call("teacher/dashboard", key=code, status=403)
        self.call("work/1", {"op": "start", "version": 1}, roster[1]["code"], 404)
        self.call("plan", {"body": "夕食後"}, code)

        def step(op, v, **data):
            return self.call("work/1", dict(op=op, version=v, **data), code)

        self.assertNotIn("box", step("start", 1))
        self.call("work/1", {"op": "start", "version": 1}, code, 409)
        self.call("work/1", {"op": "reason", "version": 2, "choice": 1}, code, 422)
        step("tap", 2, x=0, y=0)
        step("pause", 3)
        self.assertEqual(self.call("me", key=code)["works"][0]["status"], "paused")
        self.assertEqual(step("resume", 4)["tries"], 1)
        q = step("tap", 5, x=0.3, y=0.25)
        self.assertNotIn("correct", q)
        wrong = q["choices"].index("工具の色が明るいため")
        self.assertNotEqual(step("reason", 6, choice=wrong)["correct"], wrong)
        self.assertEqual(step("next", 7)["reviews"], [1])
        with self.case.session_factory() as db:
            db.query(AlertEvent).delete()
            db.commit()
        self.assertTrue(self.call("work/1/image/1", key=code))
        self.assertEqual(step("review", 8, item=1)["item"], 2)
        self.call(
            "work/1/report", {"item": 2, "x": 0.4, "y": 0.5, "body": "別の危険"}, code
        )
        self.call("teacher/reports/1?decision=KYT候補", {})
        self.call("teacher/support/1", {"body": "声かけ"})
        d = self.call("teacher/dashboard")
        self.assertEqual(d["notes"][1]["decision"], "KYT候補")
        response = self.client.get(
            "/api/study/teacher/reports.zip",
            headers={"Authorization": "Bearer test-key"},
        )
        with zipfile.ZipFile(io.BytesIO(response.content)) as archive:
            item = json.loads(archive.read("reports.json"))[0]
            self.assertEqual(item["normalized_xy"], [0.4, 0.5])
            self.assertTrue(archive.read(item["file"]))
        self.assertTrue(d["works"][0]["completed"])
        rows = list(csv.DictReader(io.StringIO(self.call("teacher/export"))))
        self.assertEqual(len(rows), 36)
        self.assertGreaterEqual(float(rows[0]["seconds"]), 0)
        self.assertEqual(rows[0]["first_hit"], "False")
        self.assertEqual(rows[0]["reason_hit"], "False")
        self.assertEqual(rows[1]["review"], "True")
        self.assertNotIn(code, str(rows))

    def test_class(self):
        roster = self.prepare()
        for i, u in enumerate(roster[:31]):
            path = f"work/{i + 1}"

            def step(op, v, **args):
                return self.call(path, dict(op=op, version=v, **args), u["code"])

            step("start", 1)
            if i >= 25:
                step("pause", 2)
                continue
            q = step("tap", 2, x=0.3, y=0.25)
            step(
                "reason",
                3,
                choice=q["choices"].index("工具の色が明るいため")
                if i < 5
                else 1 - q["choices"].index("工具の色が明るいため"),
            )
            step("next", 4)
        works = self.call("teacher/dashboard")["works"]
        self.assertEqual(
            [sum(w["status"] == s for w in works) for s in ["done", "paused", "new"]],
            [25, 6, 4],
        )
        rows = list(csv.DictReader(io.StringIO(self.call("teacher/export"))))
        self.assertEqual(len(rows), 35)
        self.assertEqual(sum(r["reason_hit"] == "True" for r in rows), 20)
