"""Pieces shared by the summary, flashcard and quiz endpoints."""
from typing import Callable, Optional, TypeVar

from fastapi import HTTPException, status
from pydantic import BaseModel, Field, model_validator
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models.document import Document
from app.models.user import User
from app.services.embedding_service import READY
from app.services.generation import GenerationFailed, NoContent
from app.services.nvidia_client import NvidiaError

T = TypeVar("T")


class PageRange(BaseModel):
    """Optional page range ("only pages 10 to 20"). Leave both out for the whole document."""

    page_start: Optional[int] = Field(default=None, ge=1)
    page_end: Optional[int] = Field(default=None, ge=1)

    @model_validator(mode="after")
    def _ordered(self) -> "PageRange":
        if self.page_start and self.page_end and self.page_start > self.page_end:
            raise ValueError("The first page must not be after the last page.")
        return self


def ready_document(db: Session, user: User, doc_id: int, page_range: PageRange) -> Document:
    """The user's document, if it can be studied and the page range fits it."""
    doc = db.scalar(select(Document).where(Document.id == doc_id, Document.user_id == user.id))
    if doc is None:  # 404, not 403, so other users' document ids are not revealed
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Document not found.")
    if doc.status != READY:
        raise HTTPException(status.HTTP_409_CONFLICT, "This document has not finished processing yet.")
    pages = doc.page_count or 0
    if (page_range.page_start or 1) > pages or (page_range.page_end or 1) > pages:
        raise HTTPException(422, f"This document has {pages} pages.")
    return doc


def run_generation(make: Callable[[], T]) -> T:
    """Run a generator and turn its failures into clear HTTP errors."""
    try:
        return make()
    except NoContent as e:
        raise HTTPException(422, str(e))
    except GenerationFailed:
        raise HTTPException(status.HTTP_502_BAD_GATEWAY, "We could not generate that this time. Please try again.")
    except NvidiaError:
        raise HTTPException(status.HTTP_502_BAD_GATEWAY, "The AI service is unavailable. Please try again.")
