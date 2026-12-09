from sqlalchemy import LargeBinary, String
from sqlalchemy.orm import Mapped, mapped_column

from app.core.database import Base


class StoredFile(Base):
    """An uploaded PDF kept in the database, for hosts with no persistent disk (e.g. Vercel)."""

    __tablename__ = "stored_files"

    path: Mapped[str] = mapped_column(String(300), primary_key=True)
    data: Mapped[bytes] = mapped_column(LargeBinary)
