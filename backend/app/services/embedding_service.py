"""Turns an uploaded PDF into searchable chunks: extract text, read scanned pages (OCR), chunk, embed, store."""
import logging
from concurrent.futures import ThreadPoolExecutor, as_completed
from typing import List, Optional, Tuple

import numpy as np
from sqlalchemy import delete
from sqlalchemy.orm import Session

from app.core.config import Settings, get_settings
from app.core.database import SessionLocal
from app.models.chunk import Chunk
from app.models.document import Document
from app.services import nvidia_client, storage
from app.services.chunker import normalise, split_page
from app.services.nvidia_client import NotConfigured, NvidiaClient, NvidiaError
from app.services.pdf_processor import extract_pages, render_pages

log = logging.getLogger(__name__)

# Document.status values
UPLOADED = "uploaded"      # stored, not processed (AI not configured or never started)
PROCESSING = "processing"
READY = "ready"
NO_TEXT = "no_text"        # nothing readable, even after OCR
FAILED = "failed"

# A page with fewer characters than this has no usable text layer and needs OCR.
MIN_PAGE_TEXT = 30


class IndexingFailed(Exception):
    """A failure whose message is safe to show to the user."""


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


def pages_needing_ocr(pages: List[str]) -> List[int]:
    return [i for i, text in enumerate(pages) if len(normalise(text)) < MIN_PAGE_TEXT]


def index_document(db: Session, doc: Document, client: NvidiaClient, settings: Optional[Settings] = None) -> None:
    """Re-indexes `doc` from its stored file. Sets the final status itself."""
    settings = settings or get_settings()
    try:
        data = storage.absolute_path(doc.stored_path).read_bytes()
        pages = extract_pages(data)

        scanned = pages_needing_ocr(pages)
        if scanned and settings.ocr_enabled:
            _read_scanned_pages(db, doc, client, data, pages, scanned, settings)

        chunks = build_chunks(pages, settings)
        if not chunks:
            _replace_chunks(db, doc, [], None)
            doc.status = NO_TEXT
            doc.status_detail = (
                "This looks like a scanned document, and reading scanned pages is switched off."
                if scanned and not settings.ocr_enabled
                else "No readable text was found in this document."
            )
        else:
            vectors = to_unit_vectors(client.embed([text for _, text in chunks], input_type="passage"))
            _replace_chunks(db, doc, chunks, vectors)
            doc.status = READY
            doc.status_detail = None
    except IndexingFailed as e:
        db.rollback()
        log.warning("Indexing failed for document %s: %s", doc.id, e)
        doc.status, doc.status_detail = FAILED, str(e)
    except NvidiaError as e:
        db.rollback()
        log.warning("AI service failed for document %s: %s", doc.id, e)
        doc.status = FAILED
        doc.status_detail = "The AI service was busy or unavailable. Try again in a minute."
    except Exception:  # unreadable file, disk error... never leave a document stuck "processing"
        db.rollback()
        log.exception("Indexing failed for document %s", doc.id)
        doc.status = FAILED
        doc.status_detail = "Something went wrong while reading this document."
    doc.progress_done = doc.progress_total = None
    db.commit()


def _read_scanned_pages(
    db: Session, doc: Document, client: NvidiaClient, data: bytes, pages: List[str], scanned: List[int], settings: Settings
) -> None:
    """OCR the pages with no text layer, in place. Raises on the first page that cannot be read."""
    if len(scanned) > settings.ocr_max_pages:
        raise IndexingFailed(
            f"This document has {len(scanned)} scanned pages. The limit is {settings.ocr_max_pages}."
        )

    doc.progress_total, doc.progress_done = len(scanned), 0
    db.commit()

    def advance() -> None:
        doc.progress_done = (doc.progress_done or 0) + 1
        db.commit()

    futures = {}
    with ThreadPoolExecutor(max_workers=max(1, settings.ocr_concurrency)) as pool:
        try:
            # Rendering stays on this thread (pdfium is not thread-safe); the slow API calls run in parallel.
            for index, image in render_pages(data, scanned, settings.ocr_image_max_side):
                if image is None:  # blank paper
                    pages[index] = ""
                    advance()
                else:
                    futures[pool.submit(client.ocr, image)] = index
            for future in as_completed(futures):
                pages[futures[future]] = future.result()
                advance()
        except BaseException:
            for pending in futures:
                pending.cancel()
            raise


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
