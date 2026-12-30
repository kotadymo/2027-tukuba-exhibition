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

from .database import AlertEvent, AlertFrame
from .education import _candidate_from_row, _candidate_query, render_quiz_image
from .study import (
    Learner,
    Material,
    Note,
    Task,
    Work,
    advance,
    check,
    learner,
    owned,
    session,
    target,
    teacher,
    view,
)

router = APIRouter(prefix="/api/study")
admin = APIRouter(prefix="/teacher", dependencies=[Depends(teacher)])


class Input(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True, extra="forbid")


class Roster(Input):
    group: str = Field(min_length=1, max_length=40)
    names: list[str] = Field(min_length=1, max_length=200)


class Review(Input):
    source: str
    excluded: str = Field(default="", max_length=120)


class Assignment(Input):
    group: str
    title: str = Field(min_length=1, max_length=100)
    due: AwareDatetime
    items: list[int] = Field(min_length=1, max_length=3)


class Action(Input):
    op: Literal["start", "pause", "resume", "tap", "reason", "next", "review"]
    version: int
    x: float | None = Field(default=None, ge=0, le=1)
    y: float | None = Field(default=None, ge=0, le=1)
    choice: Literal[0, 1] | None = None
    item: int | None = None


class Text(Input):
    body: str = Field(min_length=1, max_length=300)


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
    for name in data.names:
        check(0 < len(name) <= 40, "匿名IDを確認してください")
        db.add(Learner(group=data.group, name=name))
    commit(db)


def source_key(row):
    return f"{row.event_id}/{row.created_at.isoformat()}"


def candidate(db, row):
    q = _candidate_from_row(row)
    if not q:
        return None
    q["frame"] = (
        f"{row.frame_id}/{db.scalar(select(AlertFrame.captured_at).where(AlertFrame.id == row.frame_id)).isoformat()}"
    )
    return q


@admin.get("/candidates")
def candidates(before: int | None = None, db=Depends(session)):
    query = _candidate_query()
    if before is not None:
        query = query.where(AlertEvent.id < before)
    rows = db.execute(
        query.order_by(None).order_by(AlertEvent.id.desc()).limit(20)
    ).all()
    reviewed = set(
        db.scalars(
            select(Material.source).where(
                Material.source.in_([source_key(r) for r in rows])
            )
        )
    )
    items = []
    for r in rows:
        if source_key(r) in reviewed:
            continue
        q = candidate(db, r)
        if q:
            items.append(
                {
                    "id": r.event_id,
                    "source": source_key(r),
                    "reason": q["correct_reason"],
                    "wrong": q["wrong_reason"],
                    "box": target(q),
                    "explanation": q["explanation"],
                }
            )
    return {"items": items, "before": rows[-1].event_id if len(rows) == 20 else None}


@admin.post("/candidates/{eid}")
def approve(eid: int, data: Review, db=Depends(session)):
    row = db.execute(_candidate_query().where(AlertEvent.id == eid)).first()
    check(row and source_key(row) == data.source, "候補が変更されました", 409)
    q = candidate(db, row)
    check(q, "教材化できない画像です")
    try:
        image = None if data.excluded else render_quiz_image(db, eid)
    except (LookupError, ValueError):
        check(False, "画像を読み込めません")
    m = Material(
        source=data.source,
        question=q,
        image=image,
        reason=q["hazard_reason_id"],
        excluded=data.excluded,
    )
    db.add(m)
    commit(db)
    return m.id


@admin.post("/tasks")
def assign(data: Assignment, db=Depends(session)):
    users = db.scalars(
        select(Learner).where(Learner.group == data.group).order_by(Learner.id)
    ).all()
    check(users, "対象クラスに生徒がいません")
    check(data.due.timestamp() > time.time(), "期限は未来に設定してください")
    materials = [db.get(Material, i) for i in data.items]
    check(all(m and not m.excluded for m in materials), "未承認の教材です")
    check(
        len({m.reason for m in materials}) == len(materials)
        and len({m.question["frame"] for m in materials}) == len(materials),
        "同じ危険理由・画像は一度だけ選んでください",
    )
    task = Task(
        group=data.group, title=data.title, due=data.due.isoformat(), items=data.items
    )
    db.add(task)
    db.flush()
    db.add_all([Work(task=task.id, learner=u.id) for u in users])
    commit(db)
    return task.id


@router.get("/me")
def mine(user=Depends(learner), db=Depends(session)):
    return {
        "name": user.name,
        "plan": user.plan,
        "works": [
            view(db, w)
            for w in db.scalars(
                select(Work).where(Work.learner == user.id).order_by(Work.id.desc())
            )
        ],
    }


@router.post("/plan")
def plan(data: Text, user=Depends(learner), db=Depends(session)):
    user.plan = data.body
    commit(db)


@router.post("/work/{wid}")
def action(wid: int, data: Action, user=Depends(learner), db=Depends(session)):
    w = owned(db, user, wid)
    check(w.version == data.version, "回答は更新済みです。再読み込みしてください", 409)
    advance(db, w, data)
    commit(db)
    return view(db, w)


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
    check(m and not m.excluded, "教材がありません", 404)
    return base64.b64encode(m.image).decode()


def work_row(w):
    return {
        "id": w.id,
        "learner": w.learner,
        "task": w.task,
        "status": w.status,
        "history": w.history,
        "answers": w.answers,
        "completed": w.completed,
    }


@admin.get("/dashboard")
def dashboard(db=Depends(session)):
    return {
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
            }
            for m in db.scalars(select(Material).order_by(Material.id.desc()))
        ],
        "tasks": [
            {
                "id": t.id,
                "title": t.title,
                "group": t.group,
                "due": t.due,
                "assigned": t.assigned,
                "items": t.items,
            }
            for t in db.scalars(select(Task).order_by(Task.id.desc()))
        ],
        "works": [work_row(w) for w in db.scalars(select(Work).order_by(Work.id))],
        "notes": [
            {
                "id": n.id,
                "work": n.work,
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
        ]
    )

    def safe(s):
        return "'" + s if s.startswith(("=", "+", "-", "@")) else s

    data = dashboard(db)
    users = {u["id"]: u for u in data["roster"]}
    tasks = {t["id"]: t for t in data["tasks"]}
    for w in data["works"]:
        u, t = users[w["learner"]], tasks[w["task"]]
        notes = [n for n in data["notes"] if n["work"] == w["id"]]
        for a in w["answers"] or [{}]:
            taps = a.get("taps", [])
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
            select(Note).where(Note.decision == "KYT候補").order_by(Note.id)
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


router.include_router(admin)
