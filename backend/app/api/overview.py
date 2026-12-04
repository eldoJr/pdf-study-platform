from typing import Optional

from fastapi import APIRouter, Depends
from pydantic import BaseModel
from sqlalchemy import case, func, select
from sqlalchemy.orm import Session

from app.api.deps import get_current_user
from app.core.database import get_db
from app.models.document import Document
from app.models.study import Flashcard, FlashcardSet, Quiz, QuizAttempt, Summary
from app.models.user import User

router = APIRouter(prefix="/api", tags=["overview"])


class Overview(BaseModel):
    documents: int
    pages: int
    summaries: int
    flashcard_sets: int
    flashcards_total: int
    flashcards_known: int
    quizzes: int
    quiz_attempts: int
    average_quiz_percent: Optional[int]


@router.get("/overview", response_model=Overview)
def overview(user: User = Depends(get_current_user), db: Session = Depends(get_db)) -> Overview:
    """Totals for the dashboard."""
    documents, pages = db.execute(
        select(func.count(), func.coalesce(func.sum(Document.page_count), 0)).where(Document.user_id == user.id)
    ).one()
    cards_total, cards_known = db.execute(
        select(func.count(), func.coalesce(func.sum(case((Flashcard.known.is_(True), 1), else_=0)), 0))
        .join(FlashcardSet, FlashcardSet.id == Flashcard.set_id)
        .where(FlashcardSet.user_id == user.id)
    ).one()
    attempts, score, total = db.execute(
        select(func.count(), func.coalesce(func.sum(QuizAttempt.score), 0), func.coalesce(func.sum(QuizAttempt.total), 0))
        .where(QuizAttempt.user_id == user.id)
    ).one()

    def count(model) -> int:
        return db.scalar(select(func.count()).select_from(model).where(model.user_id == user.id)) or 0

    return Overview(
        documents=documents,
        pages=int(pages),
        summaries=count(Summary),
        flashcard_sets=count(FlashcardSet),
        flashcards_total=cards_total,
        flashcards_known=int(cards_known),
        quizzes=count(Quiz),
        quiz_attempts=attempts,
        average_quiz_percent=round(100 * score / total) if total else None,
    )
