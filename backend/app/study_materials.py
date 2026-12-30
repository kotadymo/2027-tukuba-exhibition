"""Keep capture splits and accepted revisions independent of alert retention."""

from typing import Literal

from fastapi import APIRouter, Depends
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Mapped, mapped_column

from .database import AlertFrame, AlertFrameDetection, Base, Video
from .education import _candidate_from_row, _candidate_query, render_quiz_image
from .study import Material, check, session, target, teacher

router = APIRouter(prefix="/teacher", dependencies=[Depends(teacher)])
Purpose = Literal["learn", "review", "pre", "post", "exhibit"]


class Split(Base):
    __tablename__ = "study_splits"
    capture: Mapped[str] = mapped_column(primary_key=True)
    purpose: Mapped[str]


class Review(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)
    source: str
    excluded: str = Field(default="", max_length=120)
    purpose: Purpose = "learn"
    group: list[str] = Field(default_factory=list, max_length=500)
    seconds: float | None = Field(default=None, ge=0, le=86400)


class Revision(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)
    boxes: list[tuple[float, float, float, float]] = Field(min_length=1, max_length=12)
    correct_reason: str = Field(min_length=1, max_length=500)
    wrong_reason: str = Field(min_length=1, max_length=500)
    explanation: str = Field(min_length=1, max_length=2000)
    excluded: str = Field(default="", max_length=120)


def source_key(row):
    return f"{row.event_id}/{row.created_at.isoformat()}"


def query():
    return (
        _candidate_query()
        .outerjoin(Video, Video.id == AlertFrame.video_id)
        .add_columns(
            AlertFrame.source_session_id,
            AlertFrame.captured_at,
            AlertFrame.video_id,
            Video.stored_filename,
            AlertFrame.media_time_ms,
            AlertFrameDetection.confidence,
        )
    )


def capture(r):
    if r.video_id is not None:
        return "video:" + (r.stored_filename or str(r.video_id))
    return "session:" + r.source_session_id


def stamp(r):
    return (
        r.media_time_ms
        if r.media_time_ms is not None
        else round(r.captured_at.timestamp() * 1000)
    )


def batches(rows):
    # Temporal clustering only within a single recording run and rule.
    previous = None
    last, chunk = 0, []
    for r in rows:
        key = (capture(r), r.source_session_id, r.hazard_reason_id, r.rule_id)
        if previous != key or stamp(r) - last > 1000 or len(chunk) >= 500:
            if previous is not None:
                yield chunk
            chunk = []
        chunk.append(r)
        previous, last = key, stamp(r)
    if previous is not None:
        yield chunk


def describe(r):
    q = _candidate_from_row(r)
    return {
        "id": r.event_id,
        "source": source_key(r),
        "reason": q["correct_reason"],
        "wrong": q["wrong_reason"],
        "box": target(q),
        "explanation": q["explanation"],
        "confidence": r.confidence,
        "ms": r.media_time_ms,
    }


def records(db):
    used = set()
    for source, q in db.execute(select(Material.source, Material.question)):
        used.add(source)
        used.update(q.get("members", []))
    return [
        r
        for r in db.execute(query())
        if source_key(r) not in used and _candidate_from_row(r)
    ]


@router.get("/candidates")
def candidates(before: int | None = None, grouped: bool = False, db=Depends(session)):
    rows = records(db)
    locked = {s.capture: s.purpose for s in db.scalars(select(Split))}
    if grouped:
        rows.sort(
            key=lambda r: (
                capture(r),
                r.source_session_id,
                r.hazard_reason_id,
                r.rule_id or 0,
                stamp(r),
                r.event_id,
            )
        )
        groups = list(batches(rows))
    else:
        groups = [[r] for r in rows]
    groups.sort(key=lambda g: max(r.event_id for r in g), reverse=True)
    remaining = [
        g for g in groups if before is None or max(r.event_id for r in g) < before
    ]
    items = []
    for g in remaining[:20]:

        def rank(r):
            area = (r.target_x2 - r.target_x1) * (r.target_y2 - r.target_y1)
            return (r.confidence, area, r.event_id)

        rep = max(g, key=rank)
        items.append(
            dict(
                **describe(rep),
                capture=capture(rep),
                fixed=locked.get(capture(rep)),
                members=[describe(r) for r in g],
            )
        )
    return {
        "items": items,
        "before": max(r.event_id for r in remaining[19])
        if len(remaining) > 20
        else None,
        "raw": len(rows),
        "groups": len(groups),
    }


def save(db):
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        check(False, "別の操作で更新されました。再読込してください", 409)


@router.post("/candidates/{eid}")
def approve(eid: int, data: Review, db=Depends(session)):
    members = set(data.group or [data.source])
    check(data.source in members, "代表画像が不正です")
    if db.bind.dialect.name == "sqlite":
        db.connection().exec_driver_sql("BEGIN IMMEDIATE")
    m = stage(db, eid, data, records(db))
    save(db)
    return m.id


class BatchReject(BaseModel):
    items: list[Review] = Field(min_length=1, max_length=20)


@router.post("/exclude-batch")
def exclude_batch(data: BatchReject, db=Depends(session)):
    if db.bind.dialect.name == "sqlite":
        db.connection().exec_driver_sql("BEGIN IMMEDIATE")
    rows = records(db)
    used = set()
    for item in data.items:
        members = set(item.group or [item.source])
        check(
            item.excluded and not used.intersection(members),
            "除外理由または対象を確認してください",
        )
        used.update(members)
        row = next((r for r in rows if source_key(r) == item.source), None)
        check(row, "候補が変更されました", 409)
        stage(db, row.event_id, item, rows)
    save(db)
    return len(data.items)


def stage(db, eid, data, rows):
    members = set(data.group or [data.source])
    check(data.source in members, "代表画像が不正です")
    group = [r for r in rows if source_key(r) in members]
    check(len(group) == len(members), "候補が変更されました", 409)
    group.sort(key=stamp)
    check(len(list(batches(group))) == 1, "異なる場面を一括処理できません")
    r = next(
        (r for r in group if r.event_id == eid and source_key(r) == data.source), None
    )
    check(r, "候補がありません", 409)
    q = _candidate_from_row(r)
    key = capture(r)
    split = db.get(Split, key)
    if not data.excluded:
        if split:
            check(split.purpose == data.purpose, "この撮影元は別用途で承認済みです")
        else:
            db.add(Split(capture=key, purpose=data.purpose))
    q.update(
        frame=f"{r.frame_id}/{r.captured_at.isoformat()}",
        capture=key,
        captured=r.captured_at.isoformat(),
        purpose=data.purpose,
        members=sorted(members),
        revision=1,
        seconds=data.seconds,
    )
    try:
        image = render_quiz_image(db, eid)
    except (LookupError, ValueError):
        check(data.excluded, "画像を読み込めません")
        image = None
    m = Material(
        source=data.source,
        question=q,
        image=image,
        reason=q["hazard_reason_id"],
        excluded=data.excluded,
    )
    db.add(m)
    return m


@router.post("/materials/{mid}/revise")
def revise(mid: int, data: Revision, db=Depends(session)):
    old = db.get(Material, mid)
    check(old and old.image, "元の画像がありません", 404)
    check(not old.question.get("archived"), "最新版を選択してください", 409)
    check(
        all(0 <= x < r <= 1 and 0 <= y < b <= 1 for x, y, r, b in data.boxes),
        "領域を確認してください",
    )
    check(
        data.correct_reason.split() != data.wrong_reason.split(),
        "正答と誤答は別の文章にしてください",
    )
    q = old.question
    if not data.excluded and q.get("capture"):
        split = db.get(Split, q["capture"])
        if split:
            check(split.purpose == q["purpose"], "撮影元の用途が一致しません")
        else:
            db.add(Split(capture=q["capture"], purpose=q["purpose"]))
    old.question = {**q, "archived": True}
    revised = {
        **q,
        **data.model_dump(exclude={"excluded"}),
        "revision": q.get("revision", 1) + 1,
        "root": q.get("root", mid),
        "parent": mid,
    }
    m = Material(
        source=f"revision:{mid}",
        question=revised,
        image=old.image,
        reason=old.reason,
        excluded=data.excluded,
    )
    db.add(m)
    save(db)
    return m.id


@router.get("/preview/{eid}")
def preview(eid: int, db=Depends(session)):
    import base64

    try:
        return base64.b64encode(render_quiz_image(db, eid)).decode()
    except (LookupError, ValueError):
        check(False, "画像を読み込めません", 404)
