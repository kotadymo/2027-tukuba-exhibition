"""Research-mode snapshots, allocated work and server-side assessment."""

import os
import secrets
from datetime import datetime, timezone

from fastapi import Depends, Header, HTTPException
from sqlalchemy import JSON, ForeignKey, LargeBinary, UniqueConstraint, select
from sqlalchemy.orm import Mapped, deferred, mapped_column

from .database import Base, SessionLocal


def now():
    return datetime.now(timezone.utc).isoformat()


class Learner(Base):
    __tablename__ = "study_learners"
    id: Mapped[int] = mapped_column(primary_key=True)
    group: Mapped[str]
    name: Mapped[str]
    code: Mapped[str] = mapped_column(
        unique=True, default=lambda: secrets.token_urlsafe(12)
    )
    plan: Mapped[str] = mapped_column(default="")
    __table_args__ = (UniqueConstraint("group", "name"),)


class Material(Base):
    # Deliberately independent of the exhibition's deletable alerts.
    __tablename__ = "study_materials"
    id: Mapped[int] = mapped_column(primary_key=True)
    source: Mapped[str] = mapped_column(unique=True)
    reason: Mapped[int]
    question: Mapped[dict] = mapped_column(JSON)
    image = deferred(mapped_column(LargeBinary))
    excluded: Mapped[str]
    reviewed: Mapped[str] = mapped_column(default=now)


class Task(Base):
    __tablename__ = "study_tasks"
    id: Mapped[int] = mapped_column(primary_key=True)
    group: Mapped[str]
    title: Mapped[str]
    assigned: Mapped[str] = mapped_column(default=now)
    due: Mapped[str]
    items: Mapped[list] = mapped_column(JSON)


class Work(Base):
    __tablename__ = "study_work"
    id: Mapped[int] = mapped_column(primary_key=True)
    learner: Mapped[int] = mapped_column(ForeignKey("study_learners.id"), index=True)
    task: Mapped[int] = mapped_column(ForeignKey("study_tasks.id"))
    status: Mapped[str] = mapped_column(default="new")
    history: Mapped[list] = mapped_column(JSON, default=list)
    answers: Mapped[list] = mapped_column(JSON, default=list)
    completed: Mapped[str | None]
    version: Mapped[int] = mapped_column(default=1)
    __mapper_args__ = {"version_id_col": version}
    __table_args__ = (UniqueConstraint("learner", "task"),)


class Note(Base):
    __tablename__ = "study_notes"
    id: Mapped[int] = mapped_column(primary_key=True)
    work: Mapped[int] = mapped_column(ForeignKey("study_work.id"))
    material: Mapped[int | None] = mapped_column(ForeignKey("study_materials.id"))
    x: Mapped[float | None]
    y: Mapped[float | None]
    body: Mapped[str]
    decision: Mapped[str] = mapped_column(default="")
    created: Mapped[str] = mapped_column(default=now)


def session():
    with SessionLocal() as db:
        yield db


def check(condition, message="操作できません", status=422):
    if not condition:
        raise HTTPException(status, message)


def teacher(authorization: str = Header("")):
    key = os.getenv("STUDY_TEACHER_KEY", "")
    check(
        key
        and secrets.compare_digest(authorization.encode(), ("Bearer " + key).encode()),
        "教員キーを確認してください（STUDY_TEACHER_KEY）",
        403,
    )


def learner(authorization: str = Header(""), db=Depends(session)):
    user = db.scalar(
        select(Learner).where(Learner.code == authorization.removeprefix("Bearer "))
    )
    check(user, "学習コードを確認してください", 403)
    return user


def owned(db, user, wid):
    work = db.get(Work, wid)
    check(work and work.learner == user.id, "課題がありません", 404)
    return work


def target(q):
    g = q["geometry"]
    return [
        v / g["image_width" if i % 2 == 0 else "image_height"]
        for i, v in enumerate(g["target_bbox"])
    ]


def question(db, item, review):
    material = db.get(Material, item)
    return {
        "item": item,
        "reason": material.reason,
        "review": review,
        "started": now(),
        "taps": [],
        "correct": secrets.randbelow(2),
        "choice": None,
    }


def missed(a):
    return a["choice"] is not None and (
        not a["taps"][0]["hit"] or a["choice"] != a["correct"]
    )


def advance(db, work, action):
    task = db.get(Task, work.task)
    at = now()
    answers = list(work.answers)
    op = action.op
    if op == "start":
        check(work.status == "new")
        answers.append(question(db, task.items[0], False))
        work.status = "active"
    elif op == "pause":
        check(work.status == "active")
        work.status = "paused"
    elif op == "resume":
        check(work.status == "paused")
        work.status = "active"
    elif op == "review":
        check(work.status == "done")
        original = next(
            (
                a
                for a in answers
                if not a["review"] and a["item"] == action.item and missed(a)
            ),
            None,
        )
        check(original, "復習対象ではありません")
        # Use only teacher-approved images. Prefer a different, unseen frame.
        frame = db.get(Material, original["item"]).question["frame"]
        pool = db.scalars(
            select(Material)
            .where(Material.reason == original["reason"], Material.excluded == "")
            .order_by(Material.id)
        ).all()
        pool = [m for m in pool if m.question["frame"] != frame]
        seen = {a["item"] for a in answers}
        alt = next(
            (m.id for m in pool if m.id not in seen),
            pool[0].id if pool else original["item"],
        )
        a = question(db, alt, True)
        a["source"] = original["item"]
        if original["choice"] != original["correct"]:
            a["hint"] = db.get(Material, original["item"]).question["explanation"]
        answers.append(a)
        work.status = "active"
    else:
        check(work.status == "active")
        a = dict(answers[-1])
        answers[-1] = a
        q = db.get(Material, a["item"]).question
        hit = bool(a["taps"] and a["taps"][-1]["hit"])
        if op == "tap":
            check(not hit and action.x is not None and action.y is not None)
            x1, y1, x2, y2 = target(q)
            a["taps"] = a["taps"] + [
                {
                    "x": action.x,
                    "y": action.y,
                    "at": at,
                    "hit": x1 <= action.x <= x2 and y1 <= action.y <= y2,
                }
            ]
        elif op == "reason":
            check(hit and a["choice"] is None and action.choice is not None)
            a.update(choice=action.choice, answered=at)
        elif op == "next":
            check(a["choice"] is not None)
            if a["review"] or len(answers) == len(task.items):
                work.status = "done"
                if not a["review"]:
                    work.completed = at
            else:
                answers.append(question(db, task.items[len(answers)], False))
        else:
            check(False)
    work.answers = answers
    work.history = work.history + [{"op": op, "at": at}]


def view(db, w):
    t = db.get(Task, w.task)
    main = [a for a in w.answers if not a["review"]]
    result = {
        "id": w.id,
        "title": t.title,
        "due": t.due,
        "status": w.status,
        "version": w.version,
        "total": len(t.items),
        "index": len(main),
        "reviews": [a["item"] for a in main if missed(a)],
        "score": sum(a["choice"] == a["correct"] for a in main),
        "first": sum(bool(a["taps"] and a["taps"][0]["hit"]) for a in main),
    }
    if w.status != "active":
        return result
    a = w.answers[-1]
    q = db.get(Material, a["item"]).question
    result.update(
        item=a["item"], review=a["review"], tries=len(a["taps"]), hint=a.get("hint")
    )
    if a["taps"] and a["taps"][-1]["hit"]:
        choices = [q["correct_reason"], q["wrong_reason"]]
        if a["correct"]:
            choices.reverse()
        result.update(choices=choices, box=target(q))
        if a["choice"] is not None:
            result.update(
                correct=a["correct"], choice=a["choice"], explanation=q["explanation"]
            )
    return result
