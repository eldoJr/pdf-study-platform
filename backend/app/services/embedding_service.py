"""Turns an uploaded PDF into searchable chunks: extract text, chunk, embed, store."""
import logging
from typing import List, Optional, Tuple

import numpy as np
from sqlalchemy import delete
from sqlalchemy.orm import Session

from app.core.config import Settings, get_settings
from app.core.database import SessionLocal
from app.models.chunk import Chunk
from app.models.document import Document
from app.services import nvidia_client, storage
from app.services.chunker import split_page
from app.services.nvidia_client import NotConfigured, NvidiaClient, NvidiaError
from app.services.pdf_processor import extract_pages

log = logging.getLogger(__name__)

# Document.status values
UPLOADED = "uploaded"      # stored, not processed (AI not configured or never started)
PROCESSING = "processing"
READY = "ready"
NO_TEXT = "no_text"        # no selectable text, e.g. a scanned document
FAILED = "failed"


def to_unit_vectors(vectors: List[List[float]]) -> np.ndarray:
    matrix = np.asarray(vectors, dtype=np.float32)
    norms = np.linalg.norm(matrix, axis=1, keepdims=True)
    norms[norms == 0] = 1.0
    return matrix / norms


def build_chunks(pages: List[str], settings: Settings) -> List[Tuple[int, str]]:
    """(page number, text) for every chunk, in document order."""
    chunks: List[Tuple[int, str]] = []
    for number, text in enumerate(pages, start=1):
        for piece in split_page(text, settings.chunk_chars, settings.chunk_overlap):
            chunks.append((number, piece))
    return chunks


def index_document(db: Session, doc: Document, client: NvidiaClient, settings: Optional[Settings] = None) -> None:
    """Re-indexes `doc` from its stored file. Sets the final status itself."""
    settings = settings or get_settings()
    try:
        data = storage.absolute_path(doc.stored_path).read_bytes()
        chunks = build_chunks(extract_pages(data), settings)
        if not chunks:
            _replace_chunks(db, doc, [], None)
            doc.status = NO_TEXT
        else:
            vectors = to_unit_vectors(client.embed([text for _, text in chunks], input_type="passage"))
            _replace_chunks(db, doc, chunks, vectors)
            doc.status = READY
    except NvidiaError as e:
        db.rollback()
        log.warning("Embedding failed for document %s: %s", doc.id, e)
        doc.status = FAILED
    except Exception:  # unreadable file, disk error... never leave a document stuck "processing"
        db.rollback()
        log.exception("Indexing failed for document %s", doc.id)
        doc.status = FAILED
    db.commit()


def _replace_chunks(db: Session, doc: Document, chunks: List[Tuple[int, str]], vectors: Optional[np.ndarray]) -> None:
    db.execute(delete(Chunk).where(Chunk.document_id == doc.id))
    for position, (page, text) in enumerate(chunks):
        db.add(Chunk(document_id=doc.id, page=page, position=position, text=text, embedding=vectors[position].tobytes()))


def process_document(doc_id: int) -> None:
    """Background task entry point. Opens its own session, since the request's is already closed."""
    db = SessionLocal()
    try:
        doc = db.get(Document, doc_id)
        if doc is None:
            return
        try:
            client = nvidia_client.make_client()
        except NotConfigured:
            doc.status = UPLOADED
            db.commit()
            return
        try:
            index_document(db, doc, client)
        finally:
            client.close()
    finally:
        db.close()
