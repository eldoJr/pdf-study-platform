"""Split page text into chunks for embedding. Chunks never cross a page, so every
chunk maps to one page number and answers can cite it exactly."""
import re
from typing import List

MIN_CHUNK_CHARS = 30


def normalise(text: str) -> str:
    text = text.replace("\x00", "")
    text = re.sub(r"-\n(?=[a-z])", "", text)        # re-join words hyphenated across lines
    text = re.sub(r"[ \t\r\f\v]+", " ", text)
    text = re.sub(r" ?\n ?", "\n", text)
    text = re.sub(r"\n{3,}", "\n\n", text)
    return text.strip()


def _hard_split(piece: str, size: int, overlap: int) -> List[str]:
    """For a single run of text longer than `size` with no sentence breaks."""
    step = max(size - overlap, 1)
    return [piece[i : i + size].strip() for i in range(0, len(piece), step) if piece[i : i + size].strip()]


def _tail(text: str, overlap: int) -> str:
    """Last ~`overlap` characters, starting at a word boundary."""
    if overlap <= 0 or len(text) <= overlap:
        return text if overlap > 0 else ""
    tail = text[-overlap:]
    space = tail.find(" ")
    return tail[space + 1 :] if space != -1 else tail


def split_page(text: str, size: int = 1200, overlap: int = 150) -> List[str]:
    text = normalise(text)
    if len(text) < MIN_CHUNK_CHARS:
        return []
    if len(text) <= size:
        return [text]

    pieces: List[str] = []
    for sentence in re.split(r"(?<=[.!?])\s+|\n{2,}", text):
        sentence = sentence.strip()
        if not sentence:
            continue
        pieces.extend(_hard_split(sentence, size, overlap) if len(sentence) > size else [sentence])

    chunks: List[str] = []
    current = ""
    for piece in pieces:
        if not current:
            current = piece
        elif len(current) + 1 + len(piece) <= size:
            current = f"{current} {piece}"
        else:
            chunks.append(current)
            carry = _tail(current, overlap)
            current = f"{carry} {piece}" if carry and len(carry) + 1 + len(piece) <= size else piece
    if current and (not chunks or current != chunks[-1]):
        chunks.append(current)
    return [c for c in chunks if len(c) >= MIN_CHUNK_CHARS]
