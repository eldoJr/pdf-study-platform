from typing import Dict, List, Optional

from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel, ConfigDict
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.api.deps import get_current_user
from app.core.database import get_db
from app.models.user import User
from app.models.worked_answers import WorkedBook, WorkedFeedback

router = APIRouter(prefix="/api/worked-answers", tags=["worked-answers"])

SUBJECTS = ["Chemistry", "Calculus", "Engineering", "Linear Algebra", "Physics", "Biology", "Languages", "Business"]


# ---- output schemas ----

class BookCard(BaseModel):
    """Lightweight book info for the catalog page — no chapters."""
    model_config = ConfigDict(from_attributes=True)

    slug: str
    subject: str
    title: str
    edition: str
    authors: str
    isbn: Optional[str]
    more_isbns: int
    solutions_count: int


class BookDetail(BookCard):
    """Full book with chapters/sections/exercises for the book page."""
    chapters: list


class FeedbackIn(BaseModel):
    helpful: bool


class FeedbackOut(BaseModel):
    exercise_id: str
    helpful: bool


# ---- helpers ----

def _get_book(db: Session, slug: str) -> WorkedBook:
    book = db.scalar(select(WorkedBook).where(WorkedBook.slug == slug))
    if not book:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Book not found.")
    return book


def _find_exercise(chapters: list, exercise_id: str) -> Optional[dict]:
    for chapter in chapters:
        for section in chapter.get("sections", []):
            for ex in section.get("exercises", []):
                if ex.get("id") == exercise_id:
                    return ex
    return None


# ---- endpoints ----

@router.get("/catalog", response_model=List[BookCard])
def get_catalog(db: Session = Depends(get_db)) -> List[WorkedBook]:
    """All books grouped by subject. Public — no auth required."""
    return list(db.scalars(select(WorkedBook).order_by(WorkedBook.subject, WorkedBook.title)).all())


@router.get("/subjects", response_model=List[str])
def get_subjects() -> List[str]:
    """Ordered subject list. Public."""
    return SUBJECTS


@router.get("/books/{slug}", response_model=BookDetail)
def get_book(slug: str, db: Session = Depends(get_db)) -> WorkedBook:
    """Full book with chapters, sections and exercises. Public."""
    return _get_book(db, slug)


@router.get("/books/{slug}/exercises/{exercise_id}")
def get_exercise(slug: str, exercise_id: str, db: Session = Depends(get_db)) -> dict:
    """One exercise with its steps. Public."""
    book = _get_book(db, slug)
    ex = _find_exercise(book.chapters, exercise_id)
    if not ex:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Exercise not found.")
    return ex


@router.post("/books/{slug}/exercises/{exercise_id}/feedback", response_model=FeedbackOut)
def save_feedback(
    slug: str,
    exercise_id: str,
    body: FeedbackIn,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> FeedbackOut:
    """Save or update a helpful/not-helpful vote. Requires auth."""
    book = _get_book(db, slug)
    if not _find_exercise(book.chapters, exercise_id):
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Exercise not found.")

    def current() -> Optional[WorkedFeedback]:
        return db.scalar(
            select(WorkedFeedback).where(
                WorkedFeedback.user_id == user.id,
                WorkedFeedback.book_slug == slug,
                WorkedFeedback.exercise_id == exercise_id,
            )
        )

    existing = current()
    if existing:
        existing.helpful = body.helpful
        db.commit()
    else:
        db.add(WorkedFeedback(user_id=user.id, exercise_id=exercise_id, book_slug=slug, helpful=body.helpful))
        try:
            db.commit()
        except IntegrityError:
            # Two votes raced; the other one won the insert, so update it instead.
            db.rollback()
            row = current()
            if row is not None:
                row.helpful = body.helpful
                db.commit()
    return FeedbackOut(exercise_id=exercise_id, helpful=body.helpful)


@router.get("/books/{slug}/feedback", response_model=Dict[str, bool])
def get_my_feedback(slug: str, user: User = Depends(get_current_user), db: Session = Depends(get_db)) -> Dict[str, bool]:
    """The user's votes in one book, by exercise id, so the page can show what they chose before."""
    _get_book(db, slug)
    rows = db.scalars(select(WorkedFeedback).where(WorkedFeedback.user_id == user.id, WorkedFeedback.book_slug == slug)).all()
    return {r.exercise_id: r.helpful for r in rows}
