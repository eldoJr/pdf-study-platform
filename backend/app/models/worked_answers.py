"""Worked answers: textbook catalog and step-by-step exercise solutions."""
from datetime import datetime, timezone
from typing import Optional

from sqlalchemy import Boolean, DateTime, ForeignKey, Integer, JSON, String, Text, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column

from app.core.database import Base


def _now() -> datetime:
    return datetime.now(timezone.utc)


class WorkedBook(Base):
    __tablename__ = "worked_books"

    id: Mapped[int] = mapped_column(primary_key=True)
    slug: Mapped[str] = mapped_column(String(200), unique=True, index=True)
    subject: Mapped[str] = mapped_column(String(60), index=True)
    title: Mapped[str] = mapped_column(String(250))
    edition: Mapped[str] = mapped_column(String(100))
    authors: Mapped[str] = mapped_column(String(300))
    isbn: Mapped[Optional[str]] = mapped_column(String(20), nullable=True)
    more_isbns: Mapped[int] = mapped_column(Integer, default=0)
    # Total published solutions count (shown on catalog card before exercises are loaded)
    solutions_count: Mapped[int] = mapped_column(Integer, default=0)
    # Full chapter/section/exercise tree as JSON
    # [{number, title, sections: [{number, title, exercises: [{id, number, problem, steps, result, verified}]}]}]
    chapters: Mapped[list] = mapped_column(JSON, default=list)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now)


class WorkedFeedback(Base):
    """Helpful / not-helpful vote on one exercise solution.

    Exercise ids such as "1.3-1" repeat across books, so a vote is keyed by user, book and exercise.
    An earlier table, worked_feedback, keyed votes by exercise only and is no longer used.
    """
    __tablename__ = "worked_answer_votes"
    __table_args__ = (UniqueConstraint("user_id", "book_slug", "exercise_id", name="uq_vote_user_book_exercise"),)

    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    # e.g. "1.3-1"
    exercise_id: Mapped[str] = mapped_column(String(40), index=True)
    book_slug: Mapped[str] = mapped_column(String(200), index=True)
    helpful: Mapped[bool] = mapped_column(Boolean)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now)
