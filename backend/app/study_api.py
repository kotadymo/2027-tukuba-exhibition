import base64
import csv
import io
import json
import time
import zipfile
from datetime import datetime
from typing import Literal

from fastapi import APIRouter, Depends, Response
from pydantic import AwareDatetime, BaseModel, ConfigDict, Field
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm.exc import StaleDataError

from .study import (
    Distribution,
    Learner,
    Material,
    Note,
    PlanEntry,
    Task,
    Work,
    advance,
    available,
    check,
    learner,
    now,
    owned,
    session,
    target,
    teacher,
    view,
)
from .study_demo import Simulation
from .study_demo import router as demo_router
from .study_materials import Purpose, fingerprint, video_index
from .study_materials import router as materials_router
from .study_results import write_results

router = APIRouter(prefix="/api/study")
admin = APIRouter(prefix="/teacher", dependencies=[Depends(teacher)])


class Input(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True, extra="forbid")


class Roster(Input):
    group: str = Field(min_length=1, max_length=40)
    names: list[str] = Field(min_length=1, max_length=200)


class Manage(Input):
    version: int
    state: Literal["open", "paused", "cancelled"] | None = None
    due: AwareDatetime | None = None


class Assignment(Input):
    confidence: bool = False
    cohort: str = Field(default="", max_length=80)
    assistance: str = Field(default="", max_length=200)
    captions: dict[int, str] = Field(default_factory=dict, max_length=3)
    purpose: Purpose = "learn"
    group: str
    title: str = Field(min_length=1, max_length=100)
    due: AwareDatetime
    items: list[int] = Field(min_length=1, max_length=3)


class Action(Input):
    visible: float | None = Field(default=None, ge=0, le=86400)
    engaged: float | None = Field(default=None, ge=0, le=86400)
    op: Literal[
        "start", "pause", "resume", "tap", "reason", "next", "review", "confidence"
    ]
    confidence: Literal["high", "medium", "low"] | None = None
    version: int
    x: float | None = Field(default=None, ge=0, le=1)
    y: float | None = Field(default=None, ge=0, le=1)
    choice: Literal[0, 1] | None = None
    item: int | None = None


class Text(Input):
    body: str = Field(min_length=1, max_length=300)


class Plan(Text):
    work: int | None = None
    scheduled: AwareDatetime | None = None


class Report(Text):
    item: int
    x: float = Field(ge=0, le=1)
    y: float = Field(ge=0, le=1)


def commit(db):
    try:
        db.commit()
    except (IntegrityError, StaleDataError):
        db.rollback()
        check(False, "登録済みまたは更新済みです。再読み込みしてください", 409)


@admin.post("/roster")
def register(data: Roster, db=Depends(session)):
    check(not data.group.startswith("模擬#"), "模擬用の予約名です")
    for name in data.names:
        check(0 < len(name) <= 40, "匿名IDを確認してください")
        db.add(Learner(group=data.group, name=name))
    commit(db)


@admin.post("/tasks")
def assign(data: Assignment, db=Depends(session)):
    if db.bind.dialect.name == "sqlite":
        db.connection().exec_driver_sql("BEGIN IMMEDIATE")
    check(not db.get(Simulation, data.group), "模擬クラスに配信できません")
    users = db.scalars(
        select(Learner).where(Learner.group == data.group).order_by(Learner.id)
    ).all()
    check(users, "対象クラスに生徒がいません")
    check(data.due.timestamp() > time.time(), "期限は未来に設定してください")
    materials = [db.get(Material, i) for i in data.items]
    check(data.purpose in ("learn", "pre", "post"), "配信用途を確認してください")
    check(
        all(
            m
            and not m.question.get("archived")
            and m.question.get("purpose", "learn") == data.purpose
            and not m.excluded
            for m in materials
        ),
        "未承認の教材です",
    )
    check(
        len({m.reason for m in materials}) == len(materials)
        and len({m.question["frame"] for m in materials}) == len(materials),
        "同じ危険理由・画像は一度だけ選んでください",
    )
    if data.purpose in ("pre", "post"):
        prior_ids = {
            mid
            for items in db.scalars(select(Task.items).where(Task.group == data.group))
            for mid in items
        }

        known = video_index(db)

        def recording(m):
            key = m.question.get("capture")
            if key not in known:
                known[key] = fingerprint(key)
            return {value for value in (key, known[key]) if value}

        sources = set().union(*(recording(db.get(Material, i)) for i in prior_ids))
        for m in materials:
            key = recording(m)
            check(not key.intersection(sources), "同じ撮影元の評価問題が重複しています")
            sources.update(key)
        roots = {db.get(Material, mid).question.get("root", mid) for mid in prior_ids}
        check(
            all(m.question.get("root", m.id) not in roots for m in materials),
            "同じクラスに配信済みの評価教材です",
        )
    task = Task(
        group=data.group, title=data.title, due=data.due.isoformat(), items=data.items
    )
    db.add(task)
    db.flush()
    check(
        not data.captions
        or (
            data.purpose == "learn"
            and all(
                i in data.items and len(label) <= 50
                for i, label in data.captions.items()
            )
        ),
        "作業名を確認してください",
    )
    conditions = data.model_dump(mode="json")
    conditions["materials"] = [
        {
            "id": m.id,
            "revision": m.question.get("revision", 1),
            "capture": m.question.get("capture"),
            "digest": m.question.get("digest"),
            "inference": m.question.get("inference"),
            "boxes": m.question.get("boxes", [target(m.question)]),
            "reason": m.reason,
        }
        for m in materials
    ]
    db.add(Distribution(task=task.id, conditions=conditions))
    db.add_all([Work(task=task.id, learner=u.id) for u in users])
    commit(db)
    return task.id


@admin.post("/tasks/{tid}")
def manage(tid: int, data: Manage, db=Depends(session)):
    if db.bind.dialect.name == "sqlite":
        db.connection().exec_driver_sql("BEGIN IMMEDIATE")
    t = db.get(Task, tid)
    check(t and not t.group.startswith("模擬#"), "対象外の課題です")
    d = db.get(Distribution, tid)
    check((d.version if d else 0) == data.version, "再読み込みしてください", 409)
    if not d:
        d = Distribution(task=tid, state="open", changes=[])
        db.add(d)
    check(d.state != "cancelled", "取消済みです")
    check((data.state is None) != (data.due is None))
    previous = {"at": now(), "previous_due": t.due, "previous_state": d.state}
    if data.due:
        check(data.due.timestamp() > time.time(), "期限は未来に設定してください")
        if db.get(Material, t.items[0]).question.get("purpose") in ("pre", "post"):
            check(
                not (d.conditions or {}).get("locked")
                and not db.scalar(
                    select(Work.id).where(Work.task == tid, Work.status != "new")
                ),
                "開始済みの評価課題の期限は変更できません",
            )
        t.due = data.due.isoformat()
    else:
        check(d.state != data.state)
        d.state = data.state
    d.changes = [*d.changes, {**previous, "due": t.due, "state": d.state}]
    commit(db)


@router.get("/me")
def mine(user=Depends(learner), db=Depends(session)):
    return {
        "name": user.name,
        "group": user.group,
        "plan": user.plan,
        "plans": [
            {"body": p.body, "work": p.work, "at": p.at, "scheduled": p.scheduled}
            for p in db.scalars(
                select(PlanEntry)
                .where(PlanEntry.learner == user.id)
                .order_by(PlanEntry.id.desc())
            )
        ],
        "works": [
            view(db, w)
            for w in db.scalars(
                select(Work).where(Work.learner == user.id).order_by(Work.id.desc())
            )
            if available(db, w)
        ],
    }


@router.post("/plan")
def plan(data: Plan, user=Depends(learner), db=Depends(session)):
    if data.work is not None:
        check(
            owned(db, user, data.work).status == "new" and data.scheduled,
            "未開始の課題と予定日時を選択してください",
        )
    user.plan = data.body
    db.add(
        PlanEntry(
            learner=user.id,
            body=data.body,
            work=data.work,
            scheduled=data.scheduled.isoformat() if data.scheduled else None,
        )
    )
    commit(db)


@router.post("/work/{wid}")
def action(wid: int, data: Action, user=Depends(learner), db=Depends(session)):
    if db.bind.dialect.name == "sqlite":
        db.connection().exec_driver_sql("BEGIN IMMEDIATE")
    w = owned(db, user, wid)
    if data.op == "start":
        t = db.get(Task, w.task)
        if db.get(Material, t.items[0]).question.get("purpose") in ("pre", "post"):
            d = db.get(Distribution, t.id)
            if not d:
                db.add(Distribution(task=t.id, conditions={"locked": now()}))
            elif not d.conditions.get("locked"):
                d.conditions = {**d.conditions, "locked": now()}
    check(w.version == data.version, "回答は更新済みです。再読み込みしてください", 409)
    check((data.engaged or 0) <= (data.visible or 0), "計測値が不正です")
    advance(db, w, data)
    commit(db)
    return view(db, w)


@router.get("/work/{wid}/preview/{mid}")
def preview_work(wid: int, mid: int, user=Depends(learner), db=Depends(session)):
    w = owned(db, user, wid)
    check(w.status == "new" and mid in db.get(Task, w.task).items, "対象外です", 403)
    m = db.get(Material, mid)
    check(
        m.question.get("purpose", "learn") == "learn",
        "評価問題はプレビューできません",
        403,
    )
    return base64.b64encode(m.image).decode()


@router.get("/work/{wid}/image/{mid}")
def student_image(wid: int, mid: int, user=Depends(learner), db=Depends(session)):
    w = owned(db, user, wid)
    check(any(a["item"] == mid for a in w.answers), "未出題です", 403)
    return base64.b64encode(db.get(Material, mid).image).decode()


@router.post("/work/{wid}/report")
def report(wid: int, data: Report, user=Depends(learner), db=Depends(session)):
    w = owned(db, user, wid)
    check(any(a["item"] == data.item for a in w.answers), "未出題です", 403)
    db.add(Note(work=wid, material=data.item, x=data.x, y=data.y, body=data.body))
    commit(db)


@admin.post("/support/{wid}")
def support(wid: int, data: Text, db=Depends(session)):
    check(db.get(Work, wid), "課題がありません", 404)
    db.add(Note(work=wid, body=data.body))
    commit(db)


@admin.post("/reports/{nid}")
def decide(nid: int, decision: Literal["KYT候補", "除外"], db=Depends(session)):
    n = db.get(Note, nid)
    check(n and n.material, "報告がありません", 404)
    n.decision = decision
    commit(db)


@admin.get("/image/{mid}")
def image(mid: int, db=Depends(session)):
    m = db.get(Material, mid)
    check(m and m.image, "教材がありません", 404)
    return base64.b64encode(m.image).decode()


def distribution(db, t):
    d = db.get(Distribution, t.id)
    return {
        "state": d.state if d else "open",
        "version": d.version if d else 0,
        "conditions": d.conditions if d else {},
        "changes": d.changes if d else [],
    }


def timing(a, net):
    if net is None:
        return "incomplete"
    if "visible" not in a or "engaged" not in a:
        return "missing"
    if a["visible"] > net + 2:
        return "inconsistent"
    if net - a["visible"] > 5:
        return "hidden_or_gap"
    if a["visible"] - a["engaged"] > 5:
        return "idle"
    return "ok"


def work_row(w):
    return {
        "id": w.id,
        "learner": w.learner,
        "task": w.task,
        "status": w.status,
        "history": w.history,
        "answers": [{**a, "seconds": elapsed(a, w.history)} for a in w.answers],
        "completed": w.completed,
    }


@admin.get("/dashboard")
def dashboard(db=Depends(session)):
    simulated = {
        w.id
        for w in db.scalars(
            select(Work)
            .join(Learner, Work.learner == Learner.id)
            .where(Learner.group.startswith("模擬#"))
        )
    }
    return {
        "simulations": [json.loads(s.config) for s in db.scalars(select(Simulation))],
        "plans": [
            {
                "learner": p.learner,
                "simulated": db.get(Learner, p.learner).group.startswith("模擬#"),
                "body": p.body,
                "at": p.at,
                "scheduled": p.scheduled,
                "work": p.work,
            }
            for p in db.scalars(select(PlanEntry).order_by(PlanEntry.id.desc()))
        ],
        "roster": [
            {
                "id": u.id,
                "name": u.name,
                "group": u.group,
                "plan": u.plan,
                "code": u.code,
            }
            for u in db.scalars(select(Learner).order_by(Learner.id))
        ],
        "materials": [
            {
                "id": m.id,
                "reason": m.reason,
                "label": m.question["correct_reason"],
                "source": m.source,
                "excluded": m.excluded,
                "reviewed": m.reviewed,
                "box": target(m.question),
                "boxes": m.question.get("boxes", [target(m.question)]),
                "wrong": m.question["wrong_reason"],
                "explanation": m.question["explanation"],
                "purpose": m.question.get("purpose", "learn"),
                "capture": m.question.get("capture"),
                "root": m.question.get("root", m.id),
                "captured": m.question.get("captured")
                or m.question.get("frame", "").partition("/")[2],
                "revision": m.question.get("revision", 1),
                "archived": m.question.get("archived", False),
                "members": len(m.question.get("members", [m.source])),
                "seconds": m.question.get("seconds"),
            }
            for m in db.scalars(select(Material).order_by(Material.id.desc()))
        ],
        "tasks": [
            {
                "id": t.id,
                "title": t.title,
                "group": t.group,
                "simulated": t.group.startswith("模擬#"),
                "due": t.due,
                "assigned": t.assigned,
                "items": t.items,
                **distribution(db, t),
            }
            for t in db.scalars(select(Task).order_by(Task.id.desc()))
        ],
        "works": [work_row(w) for w in db.scalars(select(Work).order_by(Work.id))],
        "notes": [
            {
                "id": n.id,
                "work": n.work,
                "simulated": n.work in simulated,
                "item": n.material,
                "x": n.x,
                "y": n.y,
                "body": n.body,
                "decision": n.decision,
                "at": n.created,
            }
            for n in db.scalars(select(Note).order_by(Note.id.desc()))
        ],
    }


def elapsed(a, events):
    if not a.get("answered"):
        return None
    parse = datetime.fromisoformat
    start = parse(a["started"])
    end = parse(a["answered"])
    duration = end - start
    pause = None
    for event in events:
        at = parse(event["at"])
        if start <= at <= end:
            if event["op"] == "pause":
                pause = at
            elif event["op"] == "resume" and pause:
                duration -= at - pause
                pause = None
    return round(duration.total_seconds(), 3)


@admin.get("/export")
def export(db=Depends(session)):
    out = io.StringIO()
    writer = csv.writer(out)
    writer.writerow(
        [
            "work",
            "group",
            "learner",
            "task",
            "assigned",
            "due",
            "status",
            "completed",
            "material",
            "reason",
            "review",
            "started",
            "answered",
            "seconds",
            "first_hit",
            "tap_count",
            "choice",
            "correct_choice",
            "reason_hit",
            "taps",
            "events",
            "notes",
            "purpose",
            "revision",
            "elapsed_seconds",
            "visible_seconds",
            "active_estimate_seconds",
            "location_seconds",
            "reason_seconds",
            "simulated",
            "source_material",
            "confidence",
            "confidence_at",
            "timing_quality",
            "distribution_state",
        ]
    )

    def safe(s):
        return "'" + s if s.startswith(("=", "+", "-", "@")) else s

    data = dashboard(db)
    users = {u["id"]: u for u in data["roster"]}
    tasks = {t["id"]: t for t in data["tasks"]}
    materials = {m["id"]: m for m in data["materials"]}
    for w in data["works"]:
        u, t = users[w["learner"]], tasks[w["task"]]
        notes = [n for n in data["notes"] if n["work"] == w["id"]]
        for a in w["answers"] or [{}]:
            taps = a.get("taps", [])
            m = materials[a.get("item", t["items"][0])]
            total = elapsed(a, [])
            loc = (
                elapsed({**a, "answered": taps[-1]["at"]}, w["history"])
                if taps and (taps[-1]["hit"] or m["purpose"] in ("pre", "post"))
                else None
            )
            net = elapsed(a, w["history"])
            writer.writerow(
                [
                    w["id"],
                    safe(u["group"]),
                    safe(u["name"]),
                    t["id"],
                    t["assigned"],
                    t["due"],
                    w["status"],
                    w["completed"],
                    a.get("item"),
                    a.get("reason"),
                    a.get("review"),
                    a.get("started"),
                    a.get("answered"),
                    elapsed(a, w["history"]),
                    taps[0]["hit"] if taps else None,
                    len(taps),
                    a.get("choice"),
                    a.get("correct"),
                    a["choice"] == a["correct"]
                    if a.get("choice") is not None
                    else None,
                    json.dumps(taps),
                    json.dumps(w["history"]),
                    json.dumps(notes, ensure_ascii=False),
                    m["purpose"],
                    m["revision"],
                    total,
                    a.get("visible"),
                    a.get("engaged"),
                    loc,
                    round(net - loc, 3)
                    if net is not None and loc is not None
                    else None,
                    u["group"].startswith("模擬#"),
                    a.get("source"),
                    a.get("confidence"),
                    a.get("confidence_at"),
                    timing(a, net),
                    t["state"],
                ]
            )
    return Response(out.getvalue().encode("utf-8-sig"), media_type="text/csv")


@admin.get("/reports.zip")
def kyt_export(db=Depends(session)):
    output = io.BytesIO()
    reports = []
    images = set()
    with zipfile.ZipFile(output, "w", zipfile.ZIP_DEFLATED) as archive:
        for note in db.scalars(
            select(Note)
            .join(Work, Note.work == Work.id)
            .join(Learner, Work.learner == Learner.id)
            .where(Note.decision == "KYT候補", ~Learner.group.startswith("模擬#"))
            .order_by(Note.id)
        ):
            m = db.get(Material, note.material)
            path = f"material-{m.id}.jpg"
            if path not in images:
                archive.writestr(path, m.image)
                images.add(path)
            reports.append(
                {
                    "file": path,
                    "report": note.id,
                    "reason": note.body,
                    "normalized_xy": [note.x, note.y],
                    "source": m.source,
                    "crop": m.question["geometry"]["crop"],
                }
            )
        archive.writestr(
            "reports.json", json.dumps(reports, ensure_ascii=False, indent=2)
        )
    return Response(output.getvalue(), media_type="application/zip")


@admin.get("/anonymous.zip")
def anonymous_export(db=Depends(session)):
    out = io.BytesIO()
    with zipfile.ZipFile(out, "w", zipfile.ZIP_DEFLATED) as z:
        write_results(z, dashboard(db), anonymous=True)
    return Response(out.getvalue(), media_type="application/zip")


@admin.get("/analysis.zip")
def analysis_export(db=Depends(session)):
    data = dashboard(db)
    out = io.BytesIO()
    tasks = {t["id"]: t for t in data["tasks"]}
    users = {u["id"]: u for u in data["roster"]}
    items = {m["id"]: m for m in data["materials"]}
    summaries = []
    for w in data["works"]:
        t = tasks[w["task"]]
        u = users[w["learner"]]
        answers = [a for a in w["answers"] if not a["review"]]
        summaries.append(
            {
                "work": w["id"],
                "task": t["id"],
                "group": u["group"],
                "learner": u["name"],
                "simulated": u["group"].startswith("模擬#"),
                "purpose": items[t["items"][0]]["purpose"],
                "assigned": t["assigned"],
                "due": t["due"],
                "completed": w["completed"],
                "status": "done" if w["completed"] else w["status"],
                "questions": len(t["items"]),
                "first_attempts": sum(bool(a["taps"]) for a in answers),
                "first_hits": sum(
                    bool(a["taps"] and a["taps"][0]["hit"]) for a in answers
                ),
                "reason_attempts": sum(a["choice"] is not None for a in answers),
                "reason_hits": sum(a["choice"] == a["correct"] for a in answers),
                "reviews": len(w["answers"]) - len(answers),
            }
        )
    with zipfile.ZipFile(out, "w", zipfile.ZIP_DEFLATED) as z:
        write_results(z, data)
        z.writestr("attempts.csv", export(db).body)
        for name, rows in [
            ("work", summaries),
            ("materials", data["materials"]),
            ("notes", data["notes"]),
            ("plans", data["plans"]),
            ("tasks", data["tasks"]),
            ("simulation", data["simulations"]),
        ]:
            buf = io.StringIO()
            writer = csv.writer(buf)
            if rows:
                writer.writerow(rows[0].keys())
            for row in rows:
                writer.writerow(
                    [
                        "'" + v
                        if isinstance(v, str)
                        and v.lstrip().startswith(("=", "+", "-", "@"))
                        else v
                        for v in row.values()
                    ]
                )
            z.writestr(name + ".csv", buf.getvalue().encode("utf-8-sig"))
    return Response(out.getvalue(), media_type="application/zip")


router.include_router(materials_router)
router.include_router(demo_router)
router.include_router(admin)
