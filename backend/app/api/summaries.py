from datetime import datetime, timezone
from typing import Any, Dict, List, Literal, Optional

from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel, field_validator
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.api.deps import get_current_user, get_nvidia
from app.api.study_common import PageRange, ready_document, run_generation
from app.core.database import get_db
from app.models.document import Document
from app.models.study import Summary
from app.models.user import User
from app.services import summary_service
from app.services.nvidia_client import NvidiaClient

router = APIRouter(prefix="/api", tags=["summaries"])


class SummaryIn(PageRange):
    length: Literal["short", "detailed"] = "short"


class SummaryOut(BaseModel):
    id: int
    document_id: int
    document_title: str
    title: str
    length: str
    page_start: Optional[int]
    page_end: Optional[int]
    content: Dict[str, Any]
    created_at: datetime

    @field_validator("created_at")
    @classmethod
    def _utc(cls, v: datetime) -> datetime:
        return v if v.tzinfo else v.replace(tzinfo=timezone.utc)


class SummaryListItem(BaseModel):
    id: int
    document_id: int
    document_title: str
    title: str
    length: str
    page_start: Optional[int]
    page_end: Optional[int]
    overview: str
    created_at: datetime

    @field_validator("created_at")
    @classmethod
    def _utc(cls, v: datetime) -> datetime:
        return v if v.tzinfo else v.replace(tzinfo=timezone.utc)


def _out(summary: Summary, document_title: str) -> SummaryOut:
    return SummaryOut(
        id=summary.id,
        document_id=summary.document_id,
        document_title=document_title,
        title=summary.title,
        length=summary.length,
        page_start=summary.page_start,
        page_end=summary.page_end,
        content=summary.content,
        created_at=summary.created_at,
    )


def _owned(db: Session, user: User, summary_id: int):
    row = db.execute(
        select(Summary, Document.title)
        .join(Document, Document.id == Summary.document_id)
        .where(Summary.id == summary_id, Summary.user_id == user.id)
    ).first()
    if row is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Summary not found.")
    return row


@router.post("/documents/{doc_id}/summaries", response_model=SummaryOut, status_code=status.HTTP_201_CREATED)
def create_summary(
    doc_id: int,
    body: SummaryIn,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
    client: NvidiaClient = Depends(get_nvidia),
) -> SummaryOut:
    doc = ready_document(db, user, doc_id, body)
    summary = run_generation(
        lambda: summary_service.generate_summary(db, user.id, doc, client, body.length, body.page_start, body.page_end)
    )
    return _out(summary, doc.title)


@router.get("/summaries", response_model=List[SummaryListItem])
def list_summaries(user: User = Depends(get_current_user), db: Session = Depends(get_db)) -> List[SummaryListItem]:
    rows = db.execute(
        select(Summary, Document.title)
        .join(Document, Document.id == Summary.document_id)
        .where(Summary.user_id == user.id)
        .order_by(Summary.created_at.desc(), Summary.id.desc())
    ).all()
    return [
        SummaryListItem(
            id=s.id,
            document_id=s.document_id,
            document_title=title,
            title=s.title,
            length=s.length,
            page_start=s.page_start,
            page_end=s.page_end,
            overview=s.content.get("overview", ""),
            created_at=s.created_at,
        )
        for s, title in rows
    ]


@router.get("/summaries/{summary_id}", response_model=SummaryOut)
def get_summary(summary_id: int, user: User = Depends(get_current_user), db: Session = Depends(get_db)) -> SummaryOut:
    summary, title = _owned(db, user, summary_id)
    return _out(summary, title)


@router.delete("/summaries/{summary_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_summary(summary_id: int, user: User = Depends(get_current_user), db: Session = Depends(get_db)) -> None:
    summary, _ = _owned(db, user, summary_id)
    db.delete(summary)
    db.commit()
