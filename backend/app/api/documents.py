import re
from datetime import datetime, timezone
from typing import List, Optional

from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException, UploadFile, status
from fastapi.responses import Response
from pydantic import BaseModel, ConfigDict, field_validator
from sqlalchemy import delete, select
from sqlalchemy.orm import Session

from app.api.deps import get_current_user
from app.core.config import Settings, get_settings
from app.core.database import get_db
from app.models.chunk import Chunk
from app.models.document import Document
from app.api.folders import owned_folder
from app.models.user import User
from app.services import nvidia_client, storage
from app.services.embedding_service import PROCESSING, process_document
from app.services.pdf_processor import InvalidPdf, inspect_pdf

router = APIRouter(prefix="/api/documents", tags=["documents"])

_CHUNK = 1024 * 1024


class DocumentOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    title: str
    original_filename: str
    size_bytes: int
    page_count: Optional[int] = None
    folder_id: Optional[int] = None
    status: str
    status_detail: Optional[str] = None
    progress_done: Optional[int] = None
    progress_total: Optional[int] = None
    created_at: datetime

    @field_validator("created_at")
    @classmethod
    def _as_utc(cls, v: datetime) -> datetime:
        # SQLite returns naive datetimes; they are stored as UTC.
        return v if v.tzinfo else v.replace(tzinfo=timezone.utc)


def _title_from(filename: str) -> str:
    name = re.split(r"[\\/]", filename or "")[-1]
    name = re.sub(r"\.pdf$", "", name, flags=re.IGNORECASE)
    name = re.sub(r"[\x00-\x1f]", "", name).strip()
    return (name or "Untitled document")[:200]


def _owned(db: Session, user: User, doc_id: int) -> Document:
    doc = db.scalar(select(Document).where(Document.id == doc_id, Document.user_id == user.id))
    if doc is None:  # 404 (not 403) so other users' document ids are not revealed
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Document not found.")
    return doc


@router.post("", response_model=DocumentOut, status_code=status.HTTP_201_CREATED)
async def upload(
    file: UploadFile,
    background: BackgroundTasks,
    folder_id: Optional[int] = None,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
) -> Document:
    if folder_id is not None:
        owned_folder(db, user, folder_id)
    limit = settings.max_upload_mb * 1024 * 1024
    chunks: List[bytes] = []
    size = 0
    while chunk := await file.read(_CHUNK):
        size += len(chunk)
        if size > limit:
            raise HTTPException(
                413,
                f"This file is larger than {settings.max_upload_mb} MB.",
            )
        chunks.append(chunk)
    data = b"".join(chunks)

    try:
        info = inspect_pdf(data)
    except InvalidPdf as e:
        raise HTTPException(422, str(e))

    relative = storage.new_relative_path(user.id)
    storage.save(relative, data)
    doc = Document(
        user_id=user.id,
        folder_id=folder_id,
        title=_title_from(file.filename or ""),
        original_filename=(file.filename or "document.pdf")[:255],
        stored_path=relative,
        size_bytes=size,
        page_count=info.page_count,
    )
    db.add(doc)
    try:
        db.commit()
    except Exception:
        db.rollback()
        storage.delete(relative)  # do not leave an orphaned file behind
        raise
    _start_processing(db, doc, background)
    return doc


def _start_processing(db: Session, doc: Document, background: BackgroundTasks) -> None:
    """Queue text extraction and embedding. Without an NVIDIA key the document just stays "uploaded"."""
    if not nvidia_client.is_configured():
        return
    doc.status = PROCESSING
    doc.status_detail = None
    doc.progress_done = None
    doc.progress_total = None
    db.commit()
    background.add_task(process_document, doc.id)


@router.get("", response_model=List[DocumentOut])
def list_documents(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    return db.scalars(
        select(Document).where(Document.user_id == user.id).order_by(Document.created_at.desc(), Document.id.desc())
    ).all()


class MoveIn(BaseModel):
    folder_id: Optional[int]  # required, null means "no folder"


@router.patch("/{doc_id}", response_model=DocumentOut)
def move_document(doc_id: int, body: MoveIn, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    """Put a document in a folder, or take it out with folder_id null."""
    doc = _owned(db, user, doc_id)
    if body.folder_id is not None:
        owned_folder(db, user, body.folder_id)
    doc.folder_id = body.folder_id
    db.commit()
    return doc


@router.get("/{doc_id}", response_model=DocumentOut)
def get_document(doc_id: int, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    return _owned(db, user, doc_id)


@router.get("/{doc_id}/file")
def get_file(doc_id: int, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    doc = _owned(db, user, doc_id)
    headers = {"X-Content-Type-Options": "nosniff", "Cache-Control": "private, max-age=0"}
    try:
        data = storage.read(doc.stored_path)
    except (ValueError, FileNotFoundError):
        raise HTTPException(status.HTTP_404_NOT_FOUND, "The file for this document is missing.")
    return Response(
        data,
        media_type="application/pdf",
        headers={**headers, "Content-Disposition": _inline_disposition(doc.original_filename)},
    )


def _inline_disposition(filename: str) -> str:
    # Same header FileResponse builds: an ASCII-safe name plus a UTF-8 form for the rest.
    from urllib.parse import quote

    return f"inline; filename*=utf-8''{quote(filename)}"


@router.post("/{doc_id}/process", response_model=DocumentOut, status_code=status.HTTP_202_ACCEPTED)
def reprocess(
    doc_id: int,
    background: BackgroundTasks,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> Document:
    """(Re)run text extraction and embedding, e.g. after a failure or once AI is set up."""
    doc = _owned(db, user, doc_id)
    if not nvidia_client.is_configured():
        raise HTTPException(status.HTTP_503_SERVICE_UNAVAILABLE, "AI features are not set up on this server yet.")
    if doc.status == PROCESSING:
        return doc
    _start_processing(db, doc, background)
    return doc


@router.delete("/{doc_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_document(doc_id: int, user: User = Depends(get_current_user), db: Session = Depends(get_db)) -> None:
    doc = _owned(db, user, doc_id)
    relative = doc.stored_path
    db.execute(delete(Chunk).where(Chunk.document_id == doc.id))
    db.delete(doc)
    db.commit()
    storage.delete(relative)
