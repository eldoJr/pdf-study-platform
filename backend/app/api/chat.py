from typing import Iterator, List, Literal

from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel, Field, field_validator
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.api.deps import get_current_user
from app.core.database import get_db
from app.models.document import Document
from app.models.user import User
from app.services import nvidia_client, rag_service
from app.services.embedding_service import READY
from app.services.nvidia_client import NotConfigured, NvidiaClient, NvidiaError

router = APIRouter(prefix="/api/documents", tags=["chat"])


class ChatTurn(BaseModel):
    role: Literal["user", "assistant"]
    content: str = Field(max_length=4000)


class ChatIn(BaseModel):
    message: str = Field(min_length=1, max_length=2000)
    # Earlier turns, sent by the client so follow-up questions have context.
    history: List[ChatTurn] = Field(default_factory=list, max_length=12)

    @field_validator("message")
    @classmethod
    def _not_blank(cls, v: str) -> str:
        v = v.strip()
        if not v:
            raise ValueError("Message must not be blank.")
        return v


class SourceOut(BaseModel):
    page: int
    text: str
    score: float


class ChatOut(BaseModel):
    answer: str
    sources: List[SourceOut]
    # How the excerpts were chosen: "excerpts" (similar passages), "pages" (pages named in the
    # question) or "overview" (a sample from the whole document).
    scope: str


def get_nvidia() -> Iterator[NvidiaClient]:
    try:
        client = nvidia_client.make_client()
    except NotConfigured:
        raise HTTPException(status.HTTP_503_SERVICE_UNAVAILABLE, "AI features are not set up on this server yet.")
    try:
        yield client
    finally:
        client.close()


@router.post("/{doc_id}/chat", response_model=ChatOut)
def chat(
    doc_id: int,
    body: ChatIn,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
    client: NvidiaClient = Depends(get_nvidia),
) -> ChatOut:
    doc = db.scalar(select(Document).where(Document.id == doc_id, Document.user_id == user.id))
    if doc is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Document not found.")
    if doc.status != READY:
        raise HTTPException(status.HTTP_409_CONFLICT, "This document has not finished processing yet.")

    try:
        reply, sources, scope = rag_service.answer(
            db, doc.id, body.message, [t.model_dump() for t in body.history], client
        )
    except NvidiaError:
        raise HTTPException(status.HTTP_502_BAD_GATEWAY, "The AI service is unavailable. Please try again.")

    return ChatOut(
        answer=reply,
        sources=[SourceOut(page=s.page, text=s.text[:400], score=round(s.score, 4)) for s in sources],
        scope=scope,
    )
