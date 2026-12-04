from typing import Any, Dict, List, Optional

from sqlalchemy.orm import Session

from app.models.document import Document
from app.models.study import Flashcard, FlashcardSet
from app.services.generation import ask_json, clean_text, gather_context, valid_page
from app.services.nvidia_client import NvidiaClient
from app.services.summary_service import page_label

SHAPE = (
    ' Reply as JSON in exactly this shape: {"cards":[{"front":"term or question","back":"short answer",'
    '"page":1}]}. front is a term, concept or question; back is a clear answer of one or two sentences. '
    "page is the page number from the [p. N] marker the fact comes from. Do not repeat a card."
)


def _instruction(count: int) -> str:
    return f"Create {count} flashcards that cover the most important ideas in the excerpts, spread across the pages." + SHAPE


def _validate(data: Any, count: int, page_count: Optional[int]) -> List[Dict[str, Any]]:
    if not isinstance(data, dict):
        raise ValueError("not an object")
    cards: List[Dict[str, Any]] = []
    seen = set()
    for raw in data.get("cards") or []:
        if not isinstance(raw, dict):
            continue
        front, back = clean_text(raw.get("front"), 300), clean_text(raw.get("back"), 700)
        if not front or not back or front.lower() in seen:
            continue
        seen.add(front.lower())
        cards.append({"front": front, "back": back, "page": valid_page(raw.get("page"), page_count)})
    # The model sometimes returns a few too few or too many; accept anything close, retry if it is thin.
    if len(cards) < max(3, count // 2):
        raise ValueError(f"only {len(cards)} usable cards")
    return cards[:count]


def generate_flashcards(
    db: Session,
    user_id: int,
    doc: Document,
    client: NvidiaClient,
    count: int = 15,
    page_start: Optional[int] = None,
    page_end: Optional[int] = None,
) -> FlashcardSet:
    context, _ = gather_context(db, doc.id, page_start, page_end)
    cards = ask_json(client, _instruction(count), context, lambda d: _validate(d, count, doc.page_count))

    card_set = FlashcardSet(
        user_id=user_id,
        document_id=doc.id,
        title=f"Flashcards: {doc.title}{page_label(page_start, page_end)}"[:250],
        page_start=page_start,
        page_end=page_end,
    )
    db.add(card_set)
    db.flush()
    for position, card in enumerate(cards):
        db.add(Flashcard(set_id=card_set.id, position=position, front=card["front"], back=card["back"], page=card["page"]))
    db.commit()
    db.refresh(card_set)
    return card_set
