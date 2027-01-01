import csv
import io
import json
import unittest
import zipfile
from unittest.mock import patch

import test_education as fixtures
from fastapi.testclient import TestClient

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
        self.client = TestClient(fixtures.app, client=("127.0.0.1", 50000))
        self.addCleanup(self.client.close)
        overrides = fixtures.app.dependency_overrides
        overrides[session] = overrides[fixtures._get_db]
        self.addCleanup(overrides.pop, session)
        with self.case.session_factory() as db:
            seed(self.case, db)

    def call(self, path, data=None, key=None, status=200):
        response = self.client.request(
            "GET" if data is None else "POST",
            "/api/study/" + path,
            headers={"Authorization": "Bearer " + key} if key else {},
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

            def step(op, v, path=path, code=u["code"], **args):
                return self.call(path, dict(op=op, version=v, **args), code)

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

    def test_splits_and_revisions(self):
        with self.case.session_factory() as db:
            from app.database import AlertFrame

            frames = db.query(AlertFrame).order_by(AlertFrame.id).all()
            frames[1].source_session_id = frames[0].source_session_id
            db.commit()
        grouped = self.call("teacher/candidates?grouped=true")
        self.assertEqual((grouped["raw"], grouped["groups"]), (3, 2))
        items = self.call("teacher/candidates")["items"]
        for i, c in enumerate(items):
            self.call(
                f"teacher/candidates/{c['id']}",
                {"source": c["source"], "purpose": "pre" if i == 1 else "learn"},
                status=422 if i == 2 else 200,
            )
        self.call("teacher/roster", {"group": "A", "names": ["A"]})
        t = {"group": "A", "title": "A", "items": [1], "due": "2099-01-01T00:00:00Z"}
        self.call("teacher/tasks", t)
        self.call("teacher/tasks", {**t, "items": [2]}, status=422)
        self.call("teacher/tasks", {**t, "items": [2], "purpose": "pre"})
        self.call("teacher/tasks", {**t, "items": [2], "purpose": "pre"}, status=422)
        self.call(
            "teacher/materials/1/revise",
            {
                "correct_reason": "yes",
                "wrong_reason": "no",
                "explanation": "ok",
                "boxes": [[0.01, 0.01, 0.1, 0.1], [0.8, 0.8, 1, 1]],
            },
        )
        self.call("teacher/tasks", t, status=422)
        self.call("teacher/tasks", {**t, "items": [3]})
        key = self.call("teacher/dashboard")["roster"][0]["code"]
        for wid in [1, 2, 3]:
            path = f"work/{wid}"
            self.call(path, {"op": "start", "version": 1}, key)
            q = self.call(
                path,
                {
                    "op": "tap",
                    "x": 0.9,
                    "y": 0.9,
                    "version": 2,
                    "engaged": 1,
                    "visible": 2,
                },
                key,
            )
            if wid == 1:
                self.assertNotIn("choices", q)
                continue
            self.assertIn("choices", q)
            a = self.call(path, {"op": "reason", "version": 3, "choice": 0}, key)
            if wid == 2:
                for field in [
                    "box",
                    "boxes",
                    "score",
                    "first",
                    "correct",
                    "explanation",
                ]:
                    self.assertNotIn(field, a)
                self.assertTrue(a["recorded"])
            else:
                self.assertEqual(a["first"], 1)
            self.call(path, {"op": "next", "version": 4}, key)
        self.call("work/2", {"op": "review", "version": 5, "item": 2}, key, 422)
        self.call("work/1", {"op": "tap", "version": 3, "x": 0.3, "y": 0.25}, key)
        self.call("work/1", {"op": "reason", "version": 4, "choice": 0}, key)
        self.call("work/1", {"op": "next", "version": 5}, key)
        review = self.call("work/1", {"op": "review", "version": 6, "item": 1}, key)
        self.assertEqual(review["item"], 3)

    def test_simulation(self):
        roster = self.prepare()
        params = {
            "seed": 42,
            "count": 35,
            "days": 30,
            "tasks": 10,
            "missing": 10,
            "pause": 15,
            "accuracy": 75,
        }
        self.call("teacher/simulate", params)
        self.call("teacher/simulate", params, status=409)
        rows = list(csv.DictReader(io.StringIO(self.call("teacher/export"))))
        self.assertEqual(sum(r["simulated"] == "True" for r in rows), 350)
        self.call("teacher/simulation/42/clear?confirmation=A", {}, status=422)
        self.call("teacher/simulation/42/clear?confirmation=模擬%2342", {})
        self.assertEqual(self.call("teacher/dashboard")["roster"], roster)
        self.assertEqual(len(self.call("teacher/dashboard")["works"]), 35)
        self.call(
            "teacher/learner/1/erase",
            {"name": roster[0]["name"], "group": "A", "code": roster[0]["code"]},
        )
        self.assertEqual(len(self.call("teacher/dashboard")["works"]), 34)

    def test_cluster(self):
        with self.case.session_factory() as db:
            from app.database import AlertFrame

            db.query(AlertFrame).update({"source_session_id": "same"})
            db.commit()
        c = self.call("teacher/candidates?grouped=true")["items"][0]
        self.assertEqual(len(c["members"]), 3)
        self.call(
            f"teacher/candidates/{c['id']}",
            {"source": c["source"], "group": [i["source"] for i in c["members"]]},
        )
        self.assertFalse(self.call("teacher/candidates")["items"])

    def test_backup(self):
        import sqlite3
        import tempfile
        from contextlib import closing
        from pathlib import Path

        from study_backup import copy_database

        with tempfile.TemporaryDirectory() as tmp:
            p = Path(tmp)
            with closing(sqlite3.connect(p / "a")) as db:
                db.executescript(
                    "create table study_work(id integer); insert into study_work values(7);"
                )
            copy_database(p / "a", p / "b")
            copy_database(p / "b", p / "c")
            with closing(sqlite3.connect(p / "c")) as db:
                self.assertEqual(
                    db.execute("select * from study_work").fetchone(), (7,)
                )
            with self.assertRaises(FileExistsError):
                copy_database(p / "a", p / "c")

    def test_standalone_and_export(self):
        from study_main import app

        self.prepare()
        app.dependency_overrides[session] = fixtures.app.dependency_overrides[session]
        self.addCleanup(app.dependency_overrides.pop, session)
        client = TestClient(app, client=("::1", 50000))
        self.addCleanup(client.close)
        self.assertEqual(client.get("/api/alerts").status_code, 404)
        path = "/api/study/teacher/analysis.zip"
        data = client.get(path)
        self.assertEqual(data.status_code, 200)
        with zipfile.ZipFile(io.BytesIO(data.content)) as z:
            self.assertIsNone(z.testzip())
            rows = list(
                csv.DictReader(io.StringIO(z.read("work.csv").decode("utf-8-sig")))
            )
            self.assertEqual(len(rows), 35)
            self.assertTrue(all(r["reason_attempts"] == "0" for r in rows))

    def test_review_mastery_and_plans(self):
        roster = self.prepare()
        code = roster[0]["code"]
        self.call(
            "plan",
            {"body": "予定1", "work": 1, "scheduled": "2030-01-01T00:00:00Z"},
            code,
        )
        self.assertEqual(len(self.call("me", key=code)["plans"]), 1)
        self.assertEqual(self.call("me", key=roster[1]["code"])["plans"], [])

        def act(v, op, **x):
            return self.call("work/1", dict(version=v, op=op, **x), code)

        act(1, "start")
        act(2, "tap", x=0, y=0)
        act(3, "tap", x=0.3, y=0.25)
        act(4, "reason", choice=0)
        done = act(5, "next")
        act(6, "review", item=1)
        self.assertEqual(act(7, "pause")["completed"], done["completed"])
        act(8, "resume")
        q = act(9, "tap", x=0.3, y=0.25)
        self.assertEqual(q["marker"], {"x": 0.3, "y": 0.25})
        act(10, "reason", choice=1 - q["choices"].index("工具の色が明るいため"))
        result = act(11, "next")
        self.assertEqual(result["reviews"], [])
        self.assertEqual(result["completed"], done["completed"])
        self.assertEqual(result["first"], 0)
        review_rows = [
            r
            for r in csv.DictReader(io.StringIO(self.call("teacher/export")))
            if r["review"] == "True"
        ]
        self.assertEqual(review_rows[-1]["source_material"], "1")
        self.call("work/1", {"version": 12, "op": "review", "item": 1}, code, 422)

    def test_batch_exclusion(self):
        items = [
            {"source": c["source"], "excluded": "重複"}
            for c in self.call("teacher/candidates")["items"]
        ]
        self.call("teacher/exclude-batch", {"items": [items[0], items[0]]}, status=422)
        self.call(
            "teacher/exclude-batch",
            {"items": [items[0], dict(items[1], excluded="")]},
            status=422,
        )
        self.assertEqual(self.call("teacher/candidates")["raw"], 3)
        self.assertEqual(self.call("teacher/exclude-batch", {"items": items[:2]}), 2)
        self.assertEqual(self.call("teacher/candidates")["raw"], 1)

    def test_distribution_and_confidence(self):
        key = self.prepare()[0]["code"]
        self.assertTrue(self.call("work/1/preview/1", key=key))
        self.call("work/1/preview/2", key=key, status=403)
        self.call("teacher/tasks/1", {"version": 1, "state": "paused"})
        self.assertFalse(self.call("me", key=key)["works"])
        self.call("work/1", {"version": 1, "op": "start"}, key, 409)
        self.call("teacher/tasks/1", {"version": 1, "state": "open"}, status=409)
        self.call("teacher/tasks/1", {"version": 2, "state": "open"})
        self.call("teacher/tasks/1", {"version": 3, "due": "2098-01-01T00:00:00Z"})
        self.call("teacher/tasks/1", {"version": 4, "state": "cancelled"})
        self.call("teacher/tasks/1", {"version": 5, "state": "open"}, status=422)
        self.call(
            "teacher/tasks",
            {
                "group": "A",
                "title": "secret-topic",
                "items": [1],
                "confidence": True,
                "cohort": "secret-cohort",
                "due": "2099-01-01T00:00:00Z",
            },
        )

        def step(v, op, status=200, **args):
            return self.call("work/36", dict(version=v, op=op, **args), key, status)

        step(1, "start")
        q = step(2, "tap", x=0.3, y=0.25)
        a = step(3, "reason", choice=q["choices"].index("工具の色が明るいため"))
        self.assertTrue(a["needs_confidence"])
        for field in ("correct", "explanation", "choice", "pending", "boxes"):
            self.assertNotIn(field, a)
        step(4, "reason", 422, choice=1)
        step(4, "next", 422)
        self.assertIn("explanation", step(4, "confidence", confidence="high"))
        step(5, "next")
        row = list(csv.DictReader(io.StringIO(self.call("teacher/export"))))[35]
        self.assertEqual(
            (row["confidence"], row["timing_quality"]), ("high", "missing")
        )
        for file in ["analysis", "anonymous"]:
            response = self.client.get(
                "/api/study/teacher/" + file + ".zip",
            )
            with zipfile.ZipFile(io.BytesIO(response.content)) as z:
                self.assertIn(b"1,learn,1,0,1,0,0,1", z.read("quadrants.csv"))
                if file == "anonymous":
                    self.assertEqual(
                        set(z.namelist()), {"quadrants.csv", "quadrants.svg"}
                    )
                    for name in z.namelist():
                        self.assertNotIn(b"secret", z.read(name))
                else:
                    c = json.loads(z.read("conditions.json"))[0]["conditions"]
                    self.assertEqual(c["cohort"], "secret-cohort")
                    self.assertEqual(c["materials"][0]["revision"], 1)

    def test_evaluation_lock(self):
        c = self.call("teacher/candidates")["items"][0]
        self.call(
            "teacher/candidates/" + str(c["id"]),
            {"source": c["source"], "purpose": "post"},
        )
        self.call("teacher/roster", {"group": "A", "names": ["id"]})
        self.call(
            "teacher/tasks",
            {
                "group": "A",
                "title": "t",
                "items": [1],
                "purpose": "post",
                "confidence": True,
                "due": "2099-01-01T00:00:00Z",
            },
        )
        key = self.call("teacher/dashboard")["roster"][0]["code"]
        self.call("work/1/preview/1", key=key, status=403)
        self.call("work/1", {"op": "start", "version": 1}, key)
        self.call(
            "teacher/tasks/1", {"version": 2, "due": "2098-01-01T00:00:00Z"}, status=422
        )
        self.call("work/1", {"op": "tap", "version": 2, "x": 0.5, "y": 0.5}, key)
        pending = self.call("work/1", {"op": "reason", "version": 3, "choice": 0}, key)
        done = self.call(
            "work/1", {"op": "confidence", "version": 4, "confidence": "low"}, key
        )
        self.assertTrue(done["recorded"])
        for row in (pending, done):
            for field in ("score", "first", "boxes", "correct", "explanation"):
                self.assertNotIn(field, row)

    def test_duplicate_video(self):
        from pathlib import Path
        from tempfile import TemporaryDirectory

        from app.database import AlertFrame, Video

        with (
            TemporaryDirectory() as directory,
            patch("app.study_materials.VIDEOS_DIR", Path(directory)),
        ):
            with self.case.session_factory() as db:
                for frame in db.query(AlertFrame):
                    name = str(frame.id) + ".mp4"
                    (Path(directory) / name).write_bytes(b"duplicate")
                    db.add(
                        Video(
                            id=frame.id,
                            name=name,
                            original_filename=name,
                            stored_filename=name,
                            file_size=9,
                        )
                    )
                    frame.video_id = frame.id
                db.commit()
            a, b, _ = self.call("teacher/candidates")["items"]
            self.call(
                "teacher/candidates/" + str(a["id"]),
                {"source": a["source"], "purpose": "learn"},
            )
            self.call(
                "teacher/candidates/" + str(b["id"]),
                {"source": b["source"], "purpose": "pre"},
                status=422,
            )

    def test_candidates_filtered_by_analysis_job(self):
        from app.database import BatchJob

        with self.case.session_factory() as db:
            job = BatchJob(
                model_name_snapshot="demo", settings_json="{}", total_videos=1
            )
            db.add(job)
            db.flush()
            event = db.query(AlertEvent).first()
            event.batch_job_id = job.id
            job_id, eid = job.id, event.id
            db.commit()
        result = self.call(f"teacher/candidates?grouped=true&job_id={job_id}")
        self.assertEqual([r["id"] for r in result["items"]], [eid])
        self.assertEqual(result["raw"], 1)
        self.assertEqual(self.call("teacher/candidates?job_id=999")["raw"], 0)
        self.assertEqual(self.call("teacher/candidates")["raw"], 3)

    def test_teacher_requires_no_password_on_local_pc(self):
        self.call("teacher/dashboard")
        self.call("me", status=403)
        remote = TestClient(fixtures.app, client=("192.0.2.8", 50000))
        self.addCleanup(remote.close)
        for route in ("dashboard", "candidates", "analysis.zip"):
            self.assertEqual(remote.get("/api/study/teacher/" + route).status_code, 403)
