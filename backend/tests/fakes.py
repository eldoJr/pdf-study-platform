"""Test doubles: a local stand-in for the NVIDIA API and builders for small test PDFs."""
import io
import re
import threading
import zlib
from typing import Dict, List, Optional, Tuple

from PIL import Image, ImageDraw
from pypdf import PdfReader, PdfWriter

from app.services.nvidia_client import NvidiaError

DIM = 64


def _words(text: str) -> List[str]:
    return re.findall(r"[a-z0-9]+", text.lower())


class FakeNvidia:
    """Deterministic bag-of-words embeddings, word-overlap reranking, scripted chat and OCR."""

    def __init__(self) -> None:
        self.fail_embed = False
        self.fail_rerank = False
        self.fail_chat = False
        self.fail_ocr = False
        self.chat_reply = "Mitochondria produce most of the cell's ATP [p. 2]."
        self.embed_calls: List[tuple] = []
        self.chat_messages: List[List[dict]] = []
        self.chat_replies: List[str] = []
        self.json_modes: List[bool] = []
        self.ocr_calls = 0
        # background colour of a scanned test page -> the text "printed" on it
        self.ocr_texts: Dict[Tuple[int, int, int], str] = {}
        self.on_ocr = None  # optional hook, called at the start of every OCR call
        self.closed = 0
        self._lock = threading.Lock()

    def embed(self, texts, input_type):
        if self.fail_embed:
            raise NvidiaError("NVIDIA API returned HTTP 500.")
        self.embed_calls.append((list(texts), input_type))
        vectors = []
        for text in texts:
            v = [0.0] * DIM
            for w in _words(text):
                v[zlib.crc32(w.encode()) % DIM] += 1.0
            vectors.append(v)
        return vectors

    def rerank(self, query, passages):
        if self.fail_rerank:
            raise NvidiaError("NVIDIA API returned HTTP 500.")
        q = set(_words(query))
        scored = [(i, float(len(q & set(_words(p))))) for i, p in enumerate(passages)]
        return sorted(scored, key=lambda pair: pair[1], reverse=True)

    def chat(self, messages, max_tokens=None, temperature=0.2, json_mode=False):
        if self.fail_chat:
            raise NvidiaError("NVIDIA API returned HTTP 500.")
        self.chat_messages.append(messages)
        self.json_modes.append(json_mode)
        replies = self.chat_replies
        if replies:  # scripted sequence: each call gets the next reply (the last one repeats)
            return replies.pop(0) if len(replies) > 1 else replies[0]
        return self.chat_reply

    def ocr(self, image_jpeg):
        with self._lock:
            self.ocr_calls += 1
        if self.on_ocr:
            self.on_ocr()
        if self.fail_ocr:
            raise NvidiaError("NVIDIA API returned HTTP 429.")
        r, g, b = Image.open(io.BytesIO(image_jpeg)).convert("RGB").getpixel((3, 3))
        nearest = min(self.ocr_texts, key=lambda c: (c[0] - r) ** 2 + (c[1] - g) ** 2 + (c[2] - b) ** 2)
        return self.ocr_texts[nearest]

    def close(self):
        self.closed += 1


def _escape(text: str) -> str:
    return text.replace("\\", "\\\\").replace("(", "\\(").replace(")", "\\)")


def make_text_pdf(pages: List[str]) -> bytes:
    """A small valid PDF with one line of selectable text per page."""
    n = len(pages)
    kids = " ".join(f"{4 + 2 * i} 0 R" for i in range(n))
    objs = [
        "<< /Type /Catalog /Pages 2 0 R >>",
        f"<< /Type /Pages /Kids [{kids}] /Count {n} >>",
        "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
    ]
    for i, text in enumerate(pages):
        objs.append(
            f"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents {5 + 2 * i} 0 R "
            "/Resources << /Font << /F1 3 0 R >> >> >>"
        )
        stream = f"BT /F1 11 Tf 40 700 Td ({_escape(text)}) Tj ET"
        objs.append(f"<< /Length {len(stream)} >>\nstream\n{stream}\nendstream")

    out = b"%PDF-1.4\n"
    offsets = []
    for number, body in enumerate(objs, start=1):
        offsets.append(len(out))
        out += f"{number} 0 obj\n{body}\nendobj\n".encode()
    xref = len(out)
    out += f"xref\n0 {len(objs) + 1}\n0000000000 65535 f \n".encode()
    out += b"".join(f"{o:010d} 00000 n \n".encode() for o in offsets)
    out += f"trailer\n<< /Size {len(objs) + 1} /Root 1 0 R >>\nstartxref\n{xref}\n%%EOF\n".encode()
    return out


def make_scanned_pdf(backgrounds: List[Optional[Tuple[int, int, int]]]) -> bytes:
    """A PDF whose pages are pictures only (no text layer), like a phone scan.

    Each page is a coloured sheet with a black block on it, so it is not "blank paper".
    A background of None is plain white paper with nothing on it.
    """
    images = []
    for colour in backgrounds:
        image = Image.new("RGB", (300, 400), colour or (255, 255, 255))
        if colour is not None:
            ImageDraw.Draw(image).rectangle((60, 100, 240, 300), fill=(20, 20, 20))
        images.append(image)
    buffer = io.BytesIO()
    images[0].save(buffer, "PDF", save_all=True, append_images=images[1:], resolution=72.0)
    return buffer.getvalue()


def merge_pdfs(*pdfs: bytes) -> bytes:
    """Concatenate PDFs, e.g. a text page followed by scanned pages."""
    writer = PdfWriter()
    for data in pdfs:
        for page in PdfReader(io.BytesIO(data)).pages:
            writer.add_page(page)
    buffer = io.BytesIO()
    writer.write(buffer)
    return buffer.getvalue()


BIOLOGY_PAGES = [
    "Chapter 4 introduces the cell and explains why cells are the basic unit of every living thing.",
    "The mitochondrion is the organelle that produces most of the cell's ATP through oxidative phosphorylation.",
    "The nucleus stores DNA and controls gene expression, while ribosomes build proteins from amino acids.",
]
