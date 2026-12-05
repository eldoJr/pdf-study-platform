from datetime import datetime, timezone
from typing import Optional

from sqlalchemy import DateTime, ForeignKey, Integer, String
from sqlalchemy.orm import Mapped, mapped_column

from app.core.database import Base


class Document(Base):
    __tablename__ = "documents"

    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    # Null means the document is not in a folder. Set to null again when the folder is deleted.
    folder_id: Mapped[Optional[int]] = mapped_column(ForeignKey("folders.id", ondelete="SET NULL"), nullable=True, index=True)
    title: Mapped[str] = mapped_column(String(200))
    original_filename: Mapped[str] = mapped_column(String(255))
    # Path relative to the storage dir, e.g. "uploads/3/<uuid>.pdf". Never taken from user input.
    stored_path: Mapped[str] = mapped_column(String(300), unique=True)
    size_bytes: Mapped[int] = mapped_column(Integer)
    page_count: Mapped[Optional[int]] = mapped_column(Integer, nullable=True)
    # uploaded, processing, ready, no_text or failed. See services/embedding_service.py.
    status: Mapped[str] = mapped_column(String(20), default="uploaded")
    # A short, user-safe reason shown with "failed" and "no_text".
    status_detail: Mapped[Optional[str]] = mapped_column(String(300), nullable=True)
    # While processing scanned pages: how many of them have been read so far.
    progress_done: Mapped[Optional[int]] = mapped_column(Integer, nullable=True)
    progress_total: Mapped[Optional[int]] = mapped_column(Integer, nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=lambda: datetime.now(timezone.utc)
    )
