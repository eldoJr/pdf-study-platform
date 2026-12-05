from datetime import datetime, timezone
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.api.deps import get_current_user
from app.core.database import get_db
from app.models.study import FlashcardSet, MatchResult
from app.models.user import User

router = APIRouter(prefix="/api", tags=["challenges"])


class MatchResultIn(BaseModel):
    # A round takes at least a moment and at most a day; misses are bounded so totals stay sane.
    elapsed_ms: int = Field(ge=1, le=24 * 60 * 60 * 1000)
    misses: int = Field(ge=0, le=10_000)


class MatchResultOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    set_id: int
    elapsed_ms: int
    misses: int
    created_at: datetime


class MatchBestOut(BaseModel):
    best_ms: Optional[int]


def _owned_set(db: Session, user: User, set_id: int) -> FlashcardSet:
    row = db.scalar(select(FlashcardSet).where(FlashcardSet.id == set_id, FlashcardSet.user_id == user.id))
    if row is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Flashcard set not found.")
    return row


@router.post("/flashcard-sets/{set_id}/match-results", response_model=MatchResultOut, status_code=status.HTTP_201_CREATED)
def save_match_result(
    set_id: int,
    body: MatchResultIn,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> MatchResult:
    _owned_set(db, user, set_id)
    result = MatchResult(
        set_id=set_id,
        user_id=user.id,
        elapsed_ms=body.elapsed_ms,
        misses=body.misses,
        created_at=datetime.now(timezone.utc),
    )
    db.add(result)
    db.commit()
    db.refresh(result)
    return result


@router.get("/flashcard-sets/{set_id}/match-results/best", response_model=MatchBestOut)
def get_match_best(
    set_id: int,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> MatchBestOut:
    _owned_set(db, user, set_id)
    best = db.scalar(
        select(func.min(MatchResult.elapsed_ms)).where(
            MatchResult.set_id == set_id, MatchResult.user_id == user.id
        )
    )
    return MatchBestOut(best_ms=best)
