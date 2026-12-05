from datetime import datetime, timezone
from typing import Literal, Optional

from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.api.deps import get_current_user
from app.core.database import get_db
from app.models.study import ChallengeResult, FlashcardSet, MatchResult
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


# ---------------------------------------------------------------- Speed run, Memory, Blitz

Game = Literal["speed", "memory", "blitz"]
DAY_MS = 24 * 60 * 60 * 1000


class ChallengeResultIn(BaseModel):
    score: int = Field(ge=0, le=10_000)
    streak: int = Field(default=0, ge=0, le=10_000)
    moves: int = Field(default=0, ge=0, le=100_000)
    elapsed_ms: int = Field(ge=1, le=DAY_MS)


class ChallengeResultOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    set_id: int
    game: str
    score: int
    streak: int
    moves: int
    elapsed_ms: int
    created_at: datetime


class ChallengeBestOut(BaseModel):
    """Personal bests on one set. Speed run and Blitz rank by score; Memory by time, then flips."""

    rounds: int
    best_score: Optional[int]
    best_streak: Optional[int]
    best_ms: Optional[int]
    best_moves: Optional[int]


@router.post("/flashcard-sets/{set_id}/challenges/{game}/results", response_model=ChallengeResultOut, status_code=status.HTTP_201_CREATED)
def save_challenge_result(
    set_id: int,
    game: Game,
    body: ChallengeResultIn,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> ChallengeResult:
    _owned_set(db, user, set_id)
    result = ChallengeResult(
        set_id=set_id,
        user_id=user.id,
        game=game,
        score=body.score,
        streak=min(body.streak, body.score) if game != "memory" else 0,
        moves=body.moves,
        elapsed_ms=body.elapsed_ms,
        created_at=datetime.now(timezone.utc),
    )
    db.add(result)
    db.commit()
    db.refresh(result)
    return result


@router.get("/flashcard-sets/{set_id}/challenges/{game}/best", response_model=ChallengeBestOut)
def get_challenge_best(
    set_id: int,
    game: Game,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> ChallengeBestOut:
    _owned_set(db, user, set_id)
    mine = (ChallengeResult.set_id == set_id, ChallengeResult.user_id == user.id, ChallengeResult.game == game)
    rounds = db.scalar(select(func.count()).select_from(ChallengeResult).where(*mine)) or 0
    if not rounds:
        return ChallengeBestOut(rounds=0, best_score=None, best_streak=None, best_ms=None, best_moves=None)
    if game == "memory":
        # Fastest finished board; fewer flips breaks a tie.
        best = db.scalars(select(ChallengeResult).where(*mine).order_by(ChallengeResult.elapsed_ms, ChallengeResult.moves).limit(1)).first()
        return ChallengeBestOut(rounds=rounds, best_score=best.score, best_streak=None, best_ms=best.elapsed_ms, best_moves=best.moves)
    best_score = db.scalar(select(func.max(ChallengeResult.score)).where(*mine))
    best_streak = db.scalar(select(func.max(ChallengeResult.streak)).where(*mine))
    return ChallengeBestOut(rounds=rounds, best_score=best_score, best_streak=best_streak, best_ms=None, best_moves=None)
