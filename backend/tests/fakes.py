"""Test doubles: a local stand-in for the NVIDIA API and a tiny text-PDF builder."""
import re
import zlib
from typing import List

from app.services.nvidia_client import NvidiaError

DIM = 64


def _words(text: str) -> List[str]:
    return re.findall(r"[a-z0-9]+", text.lower())


class FakeNvidia:
    """Deterministic bag-of-words embeddings, word-overlap reranking, scripted chat replies."""

    def __init__(self) -> None:
        self.fail_embed = False
        self.fail_rerank = False
        self.fail_chat = False
        self.chat_reply = "Mitochondria produce most of the cell's ATP [p. 2]."
        self.embed_calls: List[tuple] = []
        self.chat_messages: List[List[dict]] = []
        self.closed = 0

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

    def chat(self, messages, max_tokens=1024, temperature=0.2):
        if self.fail_chat:
            raise NvidiaError("NVIDIA API returned HTTP 500.")
        self.chat_messages.append(messages)
        return self.chat_reply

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


BIOLOGY_PAGES = [
    "Chapter 4 introduces the cell and explains why cells are the basic unit of every living thing.",
    "The mitochondrion is the organelle that produces most of the cell's ATP through oxidative phosphorylation.",
    "The nucleus stores DNA and controls gene expression, while ribosomes build proteins from amino acids.",
]
