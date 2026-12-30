"""Deterministic, explicitly labelled simulated histories for a teacher demo."""

import random
from datetime import datetime, timedelta, timezone

from fastapi import APIRouter, Depends
from pydantic import BaseModel, Field
from sqlalchemy import delete, select
from sqlalchemy.orm import Mapped, mapped_column

from .database import Base
from .study import (
    Learner,
    Material,
    Note,
    PlanEntry,
    Task,
    Work,
    check,
    session,
    target,
    teacher,
)

router = APIRouter(prefix="/teacher", dependencies=[Depends(teacher)])


class Simulation(Base):
    __tablename__ = "study_simulations"
    group: Mapped[str] = mapped_column(primary_key=True)
    config: Mapped[str]


class Scenario(BaseModel):
    seed: int = Field(ge=0, le=999999)
    count: int = Field(ge=1, le=50)
    days: int = Field(ge=2, le=365)
    tasks: int = Field(ge=1, le=30)
    missing: int = Field(ge=0, le=100)
    pause: int = Field(ge=0, le=100)
    accuracy: int = Field(ge=0, le=100)


@router.post("/simulate")
def generate(data: Scenario, db=Depends(session)):
    name = f"模擬#{data.seed}"
    check(
        not db.get(Simulation, name)
        and not db.scalar(select(Learner.id).where(Learner.group == name))
        and not db.scalar(select(Task.id).where(Task.group == name)),
        "同じ名前が存在します。別のシードを指定してください",
        409,
    )
    check(
        data.tasks <= data.days and data.missing + data.pause <= 100,
        "課題数は日数以内、未開始と中断は合計100%以内です",
    )
    pool = [
        m
        for m in db.scalars(
            select(Material).where(Material.excluded == "").order_by(Material.id)
        )
        if m.question.get("purpose", "learn") == "learn"
        and not m.question.get("archived")
    ]
    check(pool, "先に学習用教材を1件以上承認してください")
    rng = random.Random(data.seed)
    db.add(Simulation(group=name, config=data.model_dump_json()))
    users = [Learner(group=name, name=f"S{i + 1:02}") for i in range(data.count)]
    db.add_all(users)
    start = datetime.now(timezone.utc).replace(
        hour=0, minute=0, second=0, microsecond=0
    ) - timedelta(days=data.days)
    for i in range(data.tasks):
        m = pool[i % len(pool)]
        at = start + timedelta(days=round(i * (data.days - 1) / max(data.tasks - 1, 1)))
        task = Task(
            group=name,
            title=f"模擬課題 {i + 1}",
            items=[m.id],
            assigned=at.isoformat(),
            due=(at + timedelta(hours=12)).isoformat(),
        )
        db.add(task)
        db.flush()
        for u in users:
            row = Work(learner=u.id, task=task.id)
            db.add(row)
            state = rng.randrange(100)
            if state < data.missing:
                continue
            begin = at + timedelta(minutes=rng.randint(1, 300))

            def stamp(offset):
                return (begin + timedelta(seconds=offset)).isoformat()

            events = [{"op": "start", "at": stamp(0)}]
            a = {
                "item": m.id,
                "reason": m.reason,
                "started": stamp(0),
                "review": False,
                "choice": None,
                "correct": 0,
                "taps": [],
            }
            if state < data.missing + data.pause:
                events.append({"op": "pause", "at": stamp(3)})
                row.status = "paused"
            else:
                x, y, r, b = rng.choice(m.question.get("boxes", [target(m.question)]))
                if rng.randrange(100) >= data.accuracy:
                    boxes = m.question.get("boxes", [target(m.question)])
                    miss = next(
                        (
                            (i / 10, j / 10)
                            for i, j in rng.sample(
                                [(i, j) for i in range(11) for j in range(11)], 121
                            )
                            if not any(
                                l <= i / 10 <= rr and t <= j / 10 <= bb
                                for l, t, rr, bb in boxes
                            )
                        ),
                        None,
                    )
                    if miss:
                        a["taps"].append(
                            {"x": miss[0], "y": miss[1], "at": stamp(2), "hit": False}
                        )
                        events.append({"op": "tap", "at": stamp(2)})
                a["taps"].append(
                    {
                        "x": rng.uniform(x, r),
                        "y": rng.uniform(y, b),
                        "at": stamp(5),
                        "hit": True,
                    }
                )
                a.update(
                    choice=int(rng.randrange(100) >= data.accuracy), answered=stamp(10)
                )
                events.extend(
                    [
                        {"op": op, "at": stamp(t)}
                        for op, t in [("tap", 5), ("reason", 10), ("next", 13)]
                    ]
                )
                row.status = "done"
                row.completed = stamp(13)
            row.answers = [a]
            row.history = events
        if i == data.tasks // 2:
            db.flush()
            row = db.scalar(
                select(Work).where(Work.task == task.id, Work.learner == users[0].id)
            )
            db.add(Note(work=row.id, body="模擬の個別指導", created=task.due))
    db.commit()
    return name


def remove_student(db, uid):
    works = select(Work.id).where(Work.learner == uid)
    db.execute(delete(Note).where(Note.work.in_(works)))
    db.execute(delete(PlanEntry).where(PlanEntry.learner == uid))
    db.execute(delete(Work).where(Work.learner == uid))
    db.execute(delete(Learner).where(Learner.id == uid))


@router.post("/simulation/{seed}/clear")
def clear(seed: int, confirmation: str, db=Depends(session)):
    name = f"模擬#{seed}"
    batch = db.get(Simulation, name)
    check(batch and name == confirmation, "模擬クラス名を確認してください")
    for uid in db.scalars(select(Learner.id).where(Learner.group == name)).all():
        remove_student(db, uid)
    db.execute(delete(Task).where(Task.group == name))
    db.delete(batch)
    db.commit()


class Remove(BaseModel):
    name: str
    group: str
    code: str


@router.post("/learner/{uid}/erase")
def erase(uid: int, data: Remove, db=Depends(session)):
    u = db.get(Learner, uid)
    check(
        u and (u.group, u.name, u.code) == (data.group, data.name, data.code),
        "登録情報を確認してください",
    )
    remove_student(db, uid)
    db.commit()
