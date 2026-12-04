from typing import Any, Dict, List, Optional

from sqlalchemy.orm import Session

from app.models.document import Document
from app.models.study import Summary
from app.services.generation import ask_json, clean_text, gather_context, valid_page
from app.services.nvidia_client import NvidiaClient

LENGTHS = ("short", "detailed")

INSTRUCTIONS = {
    "short": (
        "Summarize the excerpts for a student. Write an overview of 2 to 3 sentences, then 3 to 5 sections "
        "with 2 to 4 short bullet points each, then up to 6 key terms."
    ),
    "detailed": (
        "Summarize the excerpts thoroughly for a student. Write an overview of 4 to 6 sentences, then 5 to 10 "
        "sections with 3 to 6 bullet points each, then up to 12 key terms."
    ),
}

SHAPE = (
    ' Reply as JSON in exactly this shape: {"overview":"...","sections":[{"heading":"...","points":["..."],'
    '"pages":[1,2]}],"key_terms":[{"term":"...","definition":"..."}]}. '
    "pages lists the page numbers from the [p. N] markers that each section is based on."
)


def _validate(data: Any, page_count: Optional[int]) -> Dict[str, Any]:
    if not isinstance(data, dict):
        raise ValueError("not an object")
    overview = clean_text(data.get("overview"), 1500)
    if not overview:
        raise ValueError("no overview")

    sections: List[Dict[str, Any]] = []
    for raw in data.get("sections") or []:
        if not isinstance(raw, dict):
            continue
        heading = clean_text(raw.get("heading"), 150)
        points = [p for p in (clean_text(x, 500) for x in raw.get("points") or []) if p]
        if heading and points:
            pages = sorted({p for p in (valid_page(x, page_count) for x in raw.get("pages") or []) if p})
            sections.append({"heading": heading, "points": points[:10], "pages": pages})
    if not sections:
        raise ValueError("no usable sections")

    terms: List[Dict[str, str]] = []
    for raw in data.get("key_terms") or []:
        if isinstance(raw, dict):
            term, definition = clean_text(raw.get("term"), 100), clean_text(raw.get("definition"), 400)
            if term and definition:
                terms.append({"term": term, "definition": definition})
    return {"overview": overview, "sections": sections[:12], "key_terms": terms[:15]}


def page_label(page_start: Optional[int], page_end: Optional[int]) -> str:
    if page_start is None and page_end is None:
        return ""
    return f" (pages {page_start or 1}-{page_end})" if page_end else f" (from page {page_start})"


def generate_summary(
    db: Session,
    user_id: int,
    doc: Document,
    client: NvidiaClient,
    length: str = "short",
    page_start: Optional[int] = None,
    page_end: Optional[int] = None,
) -> Summary:
    context, _ = gather_context(db, doc.id, page_start, page_end)
    content = ask_json(client, INSTRUCTIONS[length] + SHAPE, context, lambda d: _validate(d, doc.page_count))
    summary = Summary(
        user_id=user_id,
        document_id=doc.id,
        title=f"Summary of {doc.title}{page_label(page_start, page_end)}"[:250],
        length=length,
        page_start=page_start,
        page_end=page_end,
        content=content,
    )
    db.add(summary)
    db.commit()
    db.refresh(summary)
    return summary
