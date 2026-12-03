"""PDF validation. Text extraction and chunking will be added here later."""
from dataclasses import dataclass
from io import BytesIO
from typing import Optional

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
