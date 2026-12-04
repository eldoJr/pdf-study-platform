from datetime import date, datetime, timezone
from typing import List, Optional

from sqlalchemy import JSON, Date, DateTime, String
from sqlalchemy.orm import Mapped, mapped_column

from app.core.database import Base


class User(Base):
    __tablename__ = "users"

    id: Mapped[int] = mapped_column(primary_key=True)
    name: Mapped[str] = mapped_column(String(100))
    # Stored lowercase; the unique index makes duplicate sign-ups race-safe.
    email: Mapped[str] = mapped_column(String(254), unique=True, index=True)
    password_hash: Mapped[str] = mapped_column(String(255))
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=lambda: datetime.now(timezone.utc)
    )

    # ---- profile, filled in during onboarding. All of it is private to the user. ----
    # Lowercase handle, unique. Null until onboarding step one is done.
    username: Mapped[Optional[str]] = mapped_column(String(30), unique=True, index=True, nullable=True)
    date_of_birth: Mapped[Optional[date]] = mapped_column(Date, nullable=True)
    # null = not asked yet, [] = skipped.
    subjects: Mapped[Optional[List[str]]] = mapped_column(JSON, nullable=True)
    goal: Mapped[Optional[str]] = mapped_column(String(40), nullable=True)
    study_frequency: Mapped[Optional[str]] = mapped_column(String(40), nullable=True)
    onboarded_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True), nullable=True)

    @property
    def onboarded(self) -> bool:
        return self.onboarded_at is not None
