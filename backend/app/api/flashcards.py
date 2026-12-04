from datetime import datetime, timezone
from typing import Dict, List, Optional, Tuple

from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel, ConfigDict, Field, field_validator
from sqlalchemy import case, func, select, update
from sqlalchemy.orm import Session

from app.api.deps import get_current_user, get_nvidia
from app.api.study_common import PageRange, ready_document, run_generation
from app.core.database import get_db
from app.models.document import Document
from app.models.study import Flashcard, FlashcardSet
from app.models.user import User
from app.services import flashcard_service
from app.services.nvidia_client import NvidiaClient

router = APIRouter(prefix="/api", tags=["flashcards"])


class FlashcardSetIn(PageRange):
    count: int = Field(default=15, ge=5, le=30)


class CardOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    front: str
    back: str
    page: Optional[int]
    known: bool


class FlashcardSetOut(BaseModel):
    id: int
    document_id: int
    document_title: str
    title: str
    page_start: Optional[int]
    page_end: Optional[int]
    total: int
    known: int
    created_at: datetime

    @field_validator("created_at")
    @classmethod
    def _utc(cls, v: datetime) -> datetime:
        return v if v.tzinfo else v.replace(tzinfo=timezone.utc)


class FlashcardSetDetail(FlashcardSetOut):
    cards: List[CardOut]


class KnownIn(BaseModel):
    known: bool


def _counts(db: Session, set_ids: List[int]) -> Dict[int, Tuple[int, int]]:
    """set id -> (total cards, known cards)."""
    if not set_ids:
        return {}
    rows = db.execute(
        select(Flashcard.set_id, func.count(), func.sum(case((Flashcard.known.is_(True), 1), else_=0)))
        .where(Flashcard.set_id.in_(set_ids))
        .group_by(Flashcard.set_id)
    ).all()
    return {set_id: (total, int(known or 0)) for set_id, total, known in rows}


def _out(card_set: FlashcardSet, document_title: str, counts: Tuple[int, int]) -> FlashcardSetOut:
    return FlashcardSetOut(
        id=card_set.id,
        document_id=card_set.document_id,
        document_title=document_title,
        title=card_set.title,
        page_start=card_set.page_start,
        page_end=card_set.page_end,
        total=counts[0],
        known=counts[1],
        created_at=card_set.created_at,
    )


def _owned_set(db: Session, user: User, set_id: int) -> Tuple[FlashcardSet, str]:
    row = db.execute(
        select(FlashcardSet, Document.title)
        .join(Document, Document.id == FlashcardSet.document_id)
        .where(FlashcardSet.id == set_id, FlashcardSet.user_id == user.id)
    ).first()
    if row is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Flashcard set not found.")
    return row[0], row[1]


def _detail(db: Session, card_set: FlashcardSet, title: str) -> FlashcardSetDetail:
    cards = db.scalars(select(Flashcard).where(Flashcard.set_id == card_set.id).order_by(Flashcard.position)).all()
    known = sum(1 for c in cards if c.known)
    base = _out(card_set, title, (len(cards), known))
    return FlashcardSetDetail(**base.model_dump(), cards=[CardOut.model_validate(c) for c in cards])


@router.post("/documents/{doc_id}/flashcard-sets", response_model=FlashcardSetDetail, status_code=status.HTTP_201_CREATED)
def create_set(
    doc_id: int,
    body: FlashcardSetIn,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
    client: NvidiaClient = Depends(get_nvidia),
) -> FlashcardSetDetail:
    doc = ready_document(db, user, doc_id, body)
    card_set = run_generation(
        lambda: flashcard_service.generate_flashcards(db, user.id, doc, client, body.count, body.page_start, body.page_end)
    )
    return _detail(db, card_set, doc.title)


@router.get("/flashcard-sets", response_model=List[FlashcardSetOut])
def list_sets(user: User = Depends(get_current_user), db: Session = Depends(get_db)) -> List[FlashcardSetOut]:
    rows = db.execute(
        select(FlashcardSet, Document.title)
        .join(Document, Document.id == FlashcardSet.document_id)
        .where(FlashcardSet.user_id == user.id)
        .order_by(FlashcardSet.created_at.desc(), FlashcardSet.id.desc())
    ).all()
    counts = _counts(db, [s.id for s, _ in rows])
    return [_out(s, title, counts.get(s.id, (0, 0))) for s, title in rows]


@router.get("/flashcard-sets/{set_id}", response_model=FlashcardSetDetail)
def get_set(set_id: int, user: User = Depends(get_current_user), db: Session = Depends(get_db)) -> FlashcardSetDetail:
    card_set, title = _owned_set(db, user, set_id)
    return _detail(db, card_set, title)


@router.post("/flashcard-sets/{set_id}/reset", response_model=FlashcardSetDetail)
def reset_set(set_id: int, user: User = Depends(get_current_user), db: Session = Depends(get_db)) -> FlashcardSetDetail:
    """Mark every card as not yet known, to study the set again from scratch."""
    card_set, title = _owned_set(db, user, set_id)
    db.execute(update(Flashcard).where(Flashcard.set_id == card_set.id).values(known=False))
    db.commit()
    return _detail(db, card_set, title)


@router.delete("/flashcard-sets/{set_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_set(set_id: int, user: User = Depends(get_current_user), db: Session = Depends(get_db)) -> None:
    card_set, _ = _owned_set(db, user, set_id)
    db.delete(card_set)
    db.commit()


@router.patch("/flashcards/{card_id}", response_model=CardOut)
def mark_card(card_id: int, body: KnownIn, user: User = Depends(get_current_user), db: Session = Depends(get_db)) -> Flashcard:
    card = db.scalar(
        select(Flashcard)
        .join(FlashcardSet, FlashcardSet.id == Flashcard.set_id)
        .where(Flashcard.id == card_id, FlashcardSet.user_id == user.id)
    )
    if card is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Flashcard not found.")
    card.known = body.known
    db.commit()
    return card
