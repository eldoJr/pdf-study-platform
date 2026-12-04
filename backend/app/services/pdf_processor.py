"""PDF validation, text extraction and page rendering."""
import io
from dataclasses import dataclass
from io import BytesIO
from typing import Iterator, List, Optional, Tuple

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


# ---- rendering pages to images, for OCR ----

# A page whose pixels barely vary is blank paper: not worth an API call.
_BLANK_STDDEV = 3.0


def render_pages(data: bytes, indexes: List[int], max_side: int = 1800, quality: int = 85) -> Iterator[Tuple[int, Optional[bytes]]]:
    """Yields (page index, JPEG bytes) for each requested page, or (index, None) for blank pages.

    Pages are rendered with pdfium, which handles every image format a scanner can produce.
    pdfium is not thread-safe, so call this from a single thread.
    """
    import pypdfium2 as pdfium
    from PIL import ImageStat

    pdf = pdfium.PdfDocument(data)
    try:
        for index in indexes:
            page = pdf[index]
            try:
                width, height = page.get_size()
                scale = min(max_side / max(width, height), 3.0)
                image = page.render(scale=scale).to_pil().convert("RGB")
            finally:
                page.close()
            if max(ImageStat.Stat(image.convert("L")).stddev) < _BLANK_STDDEV:
                yield index, None
                continue
            buffer = io.BytesIO()
            image.save(buffer, "JPEG", quality=quality)
            yield index, buffer.getvalue()
    finally:
        pdf.close()
