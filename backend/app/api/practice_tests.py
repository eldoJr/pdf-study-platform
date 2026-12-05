"""Practice test history: one record per finished test, so history follows the user across devices."""

from datetime import datetime, timezone
from typing import List, Literal, Optional

from fastapi import APIRouter, Depends, HTTPException, Query, Response, status
from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.api.deps import get_current_user
from app.core.database import get_db
from app.models.study import FlashcardSet, PracticeTestRecord, Quiz
from app.models.user import User

router = APIRouter(prefix="/api", tags=["practice-tests"])

MAX_HISTORY = 30
MAX_SOURCES = 10
MAX_QUESTIONS = 500
MAX_SECONDS = 24 * 60 * 60

Format = Literal["mcq", "tf", "written"]


def _utc(v: datetime) -> datetime:
    return v if v.tzinfo else v.replace(tzinfo=timezone.utc)


def _percent(score: int, questions: int) -> int:
    return round(100 * score / questions) if questions else 0


class ExamSettings(BaseModel):
    questions: int = Field(ge=1, le=MAX_QUESTIONS)
    minutes: int = Field(ge=0, le=600)
    formats: List[Format] = Field(min_length=1, max_length=3)


class PracticeTestIn(BaseModel):
    source: Literal["docs", "sets"]
    # Quiz ids for document tests, flashcard set ids for set tests.
    ids: List[int] = Field(min_length=1, max_length=MAX_SOURCES)
    title: str = Field(min_length=1, max_length=300)
    titles: List[str] = Field(default_factory=list, max_length=MAX_SOURCES)
    settings: ExamSettings
    questions: int = Field(ge=1, le=MAX_QUESTIONS)
    score: int = Field(ge=0, le=MAX_QUESTIONS)
    # Accepted for older clients; the server works the percentage out from score and questions.
    percent: Optional[int] = Field(default=None, ge=0, le=100)
    seconds: int = Field(ge=0, le=MAX_SECONDS)
    # Accepted for older clients and ignored: the server records when the result arrived.
    taken_at: Optional[str] = None

    @field_validator("ids")
    @classmethod
    def _positive_ids(cls, v: List[int]) -> List[int]:
        if any(i < 1 for i in v):
            raise ValueError("Ids must be positive.")
        return list(dict.fromkeys(v))

    @field_validator("titles")
    @classmethod
    def _short_titles(cls, v: List[str]) -> List[str]:
        return [t[:300] for t in v]

    @model_validator(mode="after")
    def _score_fits(self) -> "PracticeTestIn":
        if self.score > self.questions:
            raise ValueError("The score cannot be higher than the number of questions.")
        return self


class PracticeTestScoreIn(BaseModel):
    """A corrected score, for example after a written answer is marked right on review."""

    score: int = Field(ge=0, le=MAX_QUESTIONS)


class PracticeTestOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    source: str
    ids: List[int]
    title: str
    titles: List[str]
    settings: ExamSettings
    questions: int
    score: int
    percent: int
    seconds: int
    taken_at: datetime

    @field_validator("taken_at")
    @classmethod
    def _as_utc(cls, v: datetime) -> datetime:
        return _utc(v)


def _check_sources(db: Session, user: User, source: str, ids: List[int]) -> None:
    """A test may only point at the user's own quizzes or flashcard sets."""
    model = Quiz if source == "docs" else FlashcardSet
    owned = db.scalar(select(func.count()).select_from(model).where(model.id.in_(ids), model.user_id == user.id))
    if owned != len(ids):
        raise HTTPException(status.HTTP_404_NOT_FOUND, "One of the quizzes or flashcard sets was not found.")


def _owned(db: Session, user: User, record_id: int) -> PracticeTestRecord:
    record = db.scalar(
        select(PracticeTestRecord).where(PracticeTestRecord.id == record_id, PracticeTestRecord.user_id == user.id)
    )
    if record is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Practice test not found.")
    return record


@router.post("/practice-tests", response_model=PracticeTestOut, status_code=status.HTTP_201_CREATED)
def save_practice_test(
    body: PracticeTestIn,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> PracticeTestRecord:
    _check_sources(db, user, body.source, body.ids)
    record = PracticeTestRecord(
        user_id=user.id,
        source=body.source,
        ids=body.ids,
        title=body.title.strip() or "Practice Test",
        titles=body.titles,
        settings=body.settings.model_dump(),
        questions=body.questions,
        score=body.score,
        percent=_percent(body.score, body.questions),
        seconds=body.seconds,
        taken_at=datetime.now(timezone.utc),
    )
    db.add(record)
    # Keep the history bounded: drop the oldest records beyond the ones the user can see.
    db.flush()
    stale = db.scalars(
        select(PracticeTestRecord.id)
        .where(PracticeTestRecord.user_id == user.id)
        .order_by(PracticeTestRecord.taken_at.desc(), PracticeTestRecord.id.desc())
        .offset(MAX_HISTORY * 2)
    ).all()
    for old_id in stale:
        db.delete(db.get(PracticeTestRecord, old_id))
    db.commit()
    db.refresh(record)
    return record


@router.get("/practice-tests", response_model=List[PracticeTestOut])
def list_practice_tests(
    limit: int = Query(MAX_HISTORY, ge=1, le=MAX_HISTORY),
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> List[PracticeTestRecord]:
    return list(
        db.scalars(
            select(PracticeTestRecord)
            .where(PracticeTestRecord.user_id == user.id)
            .order_by(PracticeTestRecord.taken_at.desc(), PracticeTestRecord.id.desc())
            .limit(limit)
        ).all()
    )


@router.patch("/practice-tests/{record_id}", response_model=PracticeTestOut)
def update_practice_test_score(
    record_id: int,
    body: PracticeTestScoreIn,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> PracticeTestRecord:
    record = _owned(db, user, record_id)
    if body.score > record.questions:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, "The score cannot be higher than the number of questions.")
    record.score = body.score
    record.percent = _percent(body.score, record.questions)
    db.commit()
    db.refresh(record)
    return record


@router.delete("/practice-tests/{record_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_practice_test(
    record_id: int,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> Response:
    db.delete(_owned(db, user, record_id))
    db.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)
