"""Research-mode snapshots, allocated work and server-side assessment."""

import secrets
from datetime import datetime, timezone
from ipaddress import ip_address
from typing import ClassVar

from fastapi import Depends, Header, HTTPException, Request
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


class PlanEntry(Base):
    __tablename__ = "study_plans"
    id: Mapped[int] = mapped_column(primary_key=True)
    learner: Mapped[int] = mapped_column(ForeignKey("study_learners.id"))
    body: Mapped[str]
    at: Mapped[str] = mapped_column(default=now)
    scheduled: Mapped[str | None]
    work: Mapped[int | None] = mapped_column(ForeignKey("study_work.id"))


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


class Distribution(Base):
    __tablename__ = "study_distribution"
    task: Mapped[int] = mapped_column(ForeignKey("study_tasks.id"), primary_key=True)
    state: Mapped[str] = mapped_column(default="open")
    conditions: Mapped[dict] = mapped_column(JSON, default=dict)
    changes: Mapped[list] = mapped_column(JSON, default=list)
    version: Mapped[int] = mapped_column(default=1)
    __mapper_args__: ClassVar[dict] = {"version_id_col": version}


def available(db, w):
    d = db.get(Distribution, w.task)
    return not d or d.state == "open"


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
    __mapper_args__: ClassVar[dict] = {"version_id_col": version}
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


def teacher(request: Request):
    # Teacher operations include access to the entire roster and deletion.
    try:
        local = request.client is not None and ip_address(request.client.host).is_loopback
    except ValueError:
        local = False
    check(local, "教員画面はサーバーを起動したPCで開いてください", 403)
    check(not request.headers.get("authorization"), "教員画面から操作してください", 403)


def learner(authorization: str = Header(""), db=Depends(session)):
    user = db.scalar(
        select(Learner).where(Learner.code == authorization.removeprefix("Bearer "))
    )
    check(user, "学習コードを確認してください", 403)
    return user


def owned(db, user, wid):
    work = db.get(Work, wid)
    check(work and work.learner == user.id, "課題がありません", 404)
    check(
        available(db, work), "配信停止または取消済みです。再読み込みしてください", 409
    )
    return work


def target(q):
    if q.get("boxes"):
        return q["boxes"][0]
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


def mastered(answers):
    return {
        a.get("source")
        for a in answers
        if a["review"] and a["choice"] is not None and not missed(a)
    }


def advance(db, work, action):
    task = db.get(Task, work.task)
    at = now()
    answers = list(work.answers)
    op = action.op
    if (
        work.status == "active"
        and answers
        and not answers[-1].get("answered")
        and "pending" not in answers[-1]
    ):
        last = dict(answers[-1])
        for name in ("visible", "engaged"):
            if getattr(action, name, None) is not None:
                last[name] = round(last.get(name, 0) + getattr(action, name), 3)
        answers[-1] = last
    if op == "start":
        check(work.status == "new")
        items = list(task.items)
        if action.item is not None:
            check(
                action.item in items
                and db.get(Material, items[0]).question.get("purpose", "learn")
                == "learn"
            )
            items.remove(action.item)
            items.insert(0, action.item)
        answers.append(question(db, items[0], False))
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
        check(
            original and action.item not in mastered(answers), "復習対象ではありません"
        )
        # Use only teacher-approved images. Prefer a different, unseen frame.
        frame = db.get(Material, original["item"]).question["frame"]
        pool = db.scalars(
            select(Material)
            .where(Material.reason == original["reason"], Material.excluded == "")
            .order_by(Material.id)
        ).all()
        check(
            db.get(Material, original["item"]).question.get("purpose", "learn")
            == "learn",
            "評価問題は復習できません",
        )
        pool = [
            m
            for m in pool
            if not m.question.get("archived")
            and m.question.get("purpose", "learn") in ("learn", "review")
        ]
        seen = {
            a["item"]
            for attempts in db.scalars(
                select(Work.answers).where(Work.learner == work.learner)
            )
            for a in attempts
        }
        check(pool, "復習用の承認済み教材がありません")
        pool.sort(
            key=lambda m: (
                m.question["frame"] == frame,
                m.question.get("purpose") != "review",
            )
        )
        alt = next(
            (m.id for m in pool if m.id not in seen and m.question["frame"] != frame),
            pool[0].id,
        )
        a = question(db, alt, True)
        a["source"] = original["item"]
        if original["choice"] != original["correct"]:
            source = db.get(Material, original["item"])
            if not source.question.get("archived"):
                a["hint"] = source.question["explanation"]
        answers.append(a)
        work.status = "active"
    else:
        check(work.status == "active")
        a = dict(answers[-1])
        answers[-1] = a
        q = db.get(Material, a["item"]).question
        evaluation = q.get("purpose") in ("pre", "post")
        hit = bool(a["taps"] and (evaluation or a["taps"][-1]["hit"]))
        if op == "tap":
            check(not hit and action.x is not None and action.y is not None)
            regions = q.get("boxes", [target(q)])
            a["taps"] = a["taps"] + [
                {
                    "x": action.x,
                    "y": action.y,
                    "at": at,
                    "hit": any(
                        x1 <= action.x <= x2 and y1 <= action.y <= y2
                        for x1, y1, x2, y2 in regions
                    ),
                }
            ]
        elif op == "reason":
            check(hit and a["choice"] is None and action.choice is not None)
            check("pending" not in a)
            d = db.get(Distribution, work.task)
            if d and d.conditions.get("confidence"):
                a.update(pending=action.choice, reason_at=at)
            else:
                a.update(choice=action.choice, answered=at)
        elif op == "confidence":
            check("pending" in a and action.confidence is not None)
            a.update(
                choice=a.pop("pending"),
                answered=a["reason_at"],
                confidence=action.confidence,
                confidence_at=at,
            )
        elif op == "next":
            check(a["choice"] is not None)
            if a["review"] or len(answers) == len(task.items):
                work.status = "done"
                if not a["review"]:
                    work.completed = at
            else:
                remaining = next(
                    i for i in task.items if i not in {row["item"] for row in answers}
                )
                answers.append(question(db, remaining, False))
        else:
            check(False)
    work.answers = answers
    work.history = work.history + [{"op": op, "at": at}]


def view(db, w):
    t = db.get(Task, w.task)
    purpose = db.get(Material, t.items[0]).question.get("purpose", "learn")
    distribution = db.get(Distribution, t.id)
    main = [a for a in w.answers if not a["review"]]
    result = {
        "id": w.id,
        "title": t.title,
        "ask_confidence": bool(distribution and distribution.conditions.get("confidence")),
        "purpose": purpose,
        "due": t.due,
        "status": w.status,
        "completed": w.completed,
        "version": w.version,
        "total": len(t.items),
        "index": len(main),
        "reviews": [
            a["item"]
            for a in main
            if purpose == "learn" and missed(a) and a["item"] not in mastered(w.answers)
        ],
        "score": sum(a["choice"] == a["correct"] for a in main),
        "first": sum(bool(a["taps"] and a["taps"][0]["hit"]) for a in main),
    }
    if purpose in ("pre", "post") and not w.completed:
        result.pop("score")
        result.pop("first")
    if w.status == "new" and purpose == "learn":
        result["options"] = t.items
        d = db.get(Distribution, t.id)
        result["captions"] = d.conditions.get("captions", {}) if d else {}
    if w.status != "active":
        return result
    a = w.answers[-1]
    q = db.get(Material, a["item"]).question
    result.update(
        item=a["item"], review=a["review"], tries=len(a["taps"]), hint=a.get("hint")
    )
    if "pending" in a:
        result["needs_confidence"] = True
    if a["taps"]:
        result["marker"] = {k: a["taps"][-1][k] for k in ("x", "y")}
    if a["taps"] and (purpose in ("pre", "post") or a["taps"][-1]["hit"]):
        choices = [q["correct_reason"], q["wrong_reason"]]
        if a["correct"]:
            choices.reverse()
        result.update(choices=choices, box=target(q), boxes=q.get("boxes", [target(q)]))
        if "pending" in a:
            result.pop("box")
            result.pop("boxes")
        elif purpose in ("pre", "post"):
            result.pop("box")
            result.pop("boxes")
            result["recorded"] = a["choice"] is not None
        elif a["choice"] is not None:
            result.update(
                correct=a["correct"], choice=a["choice"], explanation=q["explanation"]
            )
    return result
