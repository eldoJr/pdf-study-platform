from datetime import datetime, timezone
from typing import List

from fastapi import APIRouter, Depends, status
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.api.deps import get_current_user
from app.core.database import get_db
from app.models.study import PracticeTestRecord
from app.models.user import User

router = APIRouter(prefix="/api", tags=["practice-tests"])

MAX_HISTORY = 30


class ExamSettings(BaseModel):
    questions: int
    minutes: int
    formats: List[str]


class PracticeTestIn(BaseModel):
    source: str = Field(pattern="^(docs|sets)$")
    ids: List[int]
    title: str = Field(max_length=300)
    titles: List[str]
    settings: ExamSettings
    questions: int = Field(ge=0)
    score: int = Field(ge=0)
    percent: int = Field(ge=0, le=100)
    seconds: int = Field(ge=0)
    taken_at: str  # ISO string from the client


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


@router.post("/practice-tests", response_model=PracticeTestOut, status_code=status.HTTP_201_CREATED)
def save_practice_test(
    body: PracticeTestIn,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> PracticeTestRecord:
    try:
        taken_at = datetime.fromisoformat(body.taken_at.replace("Z", "+00:00"))
    except ValueError:
        taken_at = datetime.now(timezone.utc)

    record = PracticeTestRecord(
        user_id=user.id,
        source=body.source,
        ids=body.ids,
        title=body.title,
        titles=body.titles,
        settings=body.settings.model_dump(),
        questions=body.questions,
        score=body.score,
        percent=body.percent,
        seconds=body.seconds,
        taken_at=taken_at,
    )
    db.add(record)
    db.commit()
    db.refresh(record)
    return record


@router.get("/practice-tests", response_model=List[PracticeTestOut])
def list_practice_tests(
    limit: int = MAX_HISTORY,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> List[PracticeTestRecord]:
    return list(
        db.scalars(
            select(PracticeTestRecord)
            .where(PracticeTestRecord.user_id == user.id)
            .order_by(PracticeTestRecord.taken_at.desc())
            .limit(min(limit, MAX_HISTORY))
        ).all()
    )
