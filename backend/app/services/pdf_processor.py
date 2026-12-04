"""PDF validation. Text extraction and chunking will be added here later."""
from dataclasses import dataclass
from io import BytesIO
from typing import List, Optional

from pypdf import PdfReader
from pypdf.errors import PyPdfError


class InvalidPdf(Exception):
    """Raised with a message that is safe to show to the user."""


@dataclass
class PdfInfo:
    page_count: int


def inspect_pdf(data: bytes) -> PdfInfo:
    if not data.startswith(b"%PDF-"):
        raise InvalidPdf("This file is not a PDF.")
    try:
        reader = PdfReader(BytesIO(data))
        if reader.is_encrypted:
            raise InvalidPdf("This PDF is password protected. Remove the password and try again.")
        pages: Optional[int] = len(reader.pages)
    except InvalidPdf:
        raise
    except (PyPdfError, ValueError, KeyError, RecursionError, OSError):
        raise InvalidPdf("This PDF could not be read. It may be damaged.")
    if not pages:
        raise InvalidPdf("This PDF has no pages.")
    return PdfInfo(page_count=pages)


def extract_pages(data: bytes) -> List[str]:
    """Plain text of each page, in order. Pages with no selectable text come back empty."""
    reader = PdfReader(BytesIO(data))
    pages: List[str] = []
    for page in reader.pages:
        try:
            pages.append(page.extract_text() or "")
        except (PyPdfError, ValueError, KeyError, RecursionError):
            pages.append("")  # one bad page should not sink the whole document
    return pages
