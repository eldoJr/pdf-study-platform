"""Thin client for the NVIDIA API: embeddings, reranking, chat and OCR, all with one key.

Every request/response shape lives in this file so a change in the API only touches one place.
The base URL is a setting, so the same code talks to NVIDIA's hosted API, a paid endpoint or a
self-hosted NIM container.
"""
import base64
import re
import threading
import time
from collections import deque
from typing import Callable, Deque, List, Optional, Sequence, Tuple

import httpx

from app.core.config import Settings, get_settings

_RETRY_STATUS = {429, 500, 502, 503, 504}
_MAX_ATTEMPTS = 4
_MAX_BACKOFF = 30.0
_EMBED_BATCH = 32

OCR_PROMPT = (
    "Transcribe all the text on this page exactly as written, in reading order. "
    "Keep line breaks and list markers. For tables, keep one row per line. "
    "If the page has no text, reply with nothing. Output only the transcription, with no commentary."
)


class NotConfigured(Exception):
    """No NVIDIA_API_KEY is set, so AI features are switched off."""


class NvidiaError(Exception):
    """The NVIDIA API failed. The message is safe to log: it never contains the key."""


class RateLimiter:
    """At most `per_minute` calls in any rolling 60 seconds, shared by every thread. 0 = unlimited."""

    def __init__(
        self,
        per_minute: int,
        clock: Callable[[], float] = time.monotonic,
        sleep: Callable[[float], None] = time.sleep,
    ) -> None:
        self._per_minute = per_minute
        self._clock = clock
        self._sleep = sleep
        self._calls: Deque[float] = deque()
        self._lock = threading.Lock()

    def wait(self) -> None:
        if self._per_minute <= 0:
            return
        while True:
            with self._lock:
                now = self._clock()
                while self._calls and now - self._calls[0] >= 60:
                    self._calls.popleft()
                if len(self._calls) < self._per_minute:
                    self._calls.append(now)
                    return
                delay = 60 - (now - self._calls[0])
            self._sleep(max(delay, 0.05))


# Clients are created per request, but the quota belongs to the key, so the limiter is process-wide.
_limiters: dict = {}
_limiters_lock = threading.Lock()


def shared_limiter(per_minute: int) -> RateLimiter:
    with _limiters_lock:
        return _limiters.setdefault(per_minute, RateLimiter(per_minute))


class NvidiaClient:
    def __init__(
        self,
        settings: Optional[Settings] = None,
        transport: Optional[httpx.BaseTransport] = None,
        sleep: Callable[[float], None] = time.sleep,
        limiter: Optional[RateLimiter] = None,
    ) -> None:
        self._settings = settings or get_settings()
        key = self._settings.nvidia_api_key
        if key is None or not key.get_secret_value().strip():
            raise NotConfigured("NVIDIA_API_KEY is not set.")
        self._sleep = sleep
        self._limiter = limiter or shared_limiter(self._settings.nvidia_requests_per_minute)
        self._http = httpx.Client(
            timeout=httpx.Timeout(120.0, connect=10.0),
            transport=transport,
            headers={
                "Authorization": f"Bearer {key.get_secret_value().strip()}",
                "Accept": "application/json",
            },
        )

    def close(self) -> None:
        self._http.close()

    # ---- transport with rate limiting and retries ----
    def _post(self, url: str, payload: dict) -> dict:
        for attempt in range(_MAX_ATTEMPTS):
            last = attempt == _MAX_ATTEMPTS - 1
            self._limiter.wait()
            try:
                response = self._http.post(url, json=payload)
            except httpx.HTTPError:
                if last:
                    raise NvidiaError("Could not reach the NVIDIA API.") from None
                self._sleep(min(2**attempt, _MAX_BACKOFF))
                continue
            if response.status_code in _RETRY_STATUS and not last:
                self._sleep(self._backoff(response, attempt))
                continue
            if response.status_code >= 400:
                raise NvidiaError(f"NVIDIA API returned HTTP {response.status_code}.")
            try:
                return response.json()
            except ValueError:
                raise NvidiaError("NVIDIA API returned an unreadable response.") from None
        raise NvidiaError("NVIDIA API request failed.")  # pragma: no cover

    @staticmethod
    def _backoff(response: httpx.Response, attempt: int) -> float:
        """Honour Retry-After when the server sends it; rate-limit responses wait longer by default."""
        header = response.headers.get("retry-after", "")
        if header.isdigit():
            return min(float(header), _MAX_BACKOFF)
        base = 4 if response.status_code == 429 else 1
        return min(base * 2**attempt, _MAX_BACKOFF)

    # ---- embeddings ----
    def embed(self, texts: Sequence[str], input_type: str) -> List[List[float]]:
        """input_type is "passage" for document chunks and "query" for questions."""
        vectors: List[List[float]] = []
        url = f"{self._settings.nvidia_base_url}/embeddings"
        for start in range(0, len(texts), _EMBED_BATCH):
            batch = list(texts[start : start + _EMBED_BATCH])
            body = self._post(
                url,
                {
                    "model": self._settings.embed_model,
                    "input": batch,
                    "input_type": input_type,
                    "encoding_format": "float",
                    "truncate": "END",
                },
            )
            try:
                rows = sorted(body["data"], key=lambda r: r["index"])
                embedded = [r["embedding"] for r in rows]
            except (KeyError, TypeError):
                raise NvidiaError("Unexpected embeddings response.") from None
            if len(embedded) != len(batch):
                raise NvidiaError("Embeddings response had the wrong number of vectors.")
            vectors.extend(embedded)
        return vectors

    # ---- reranking ----
    def rerank(self, query: str, passages: Sequence[str]) -> List[Tuple[int, float]]:
        """Returns (index into passages, score) pairs, best first."""
        if not passages:
            return []
        body = self._post(
            self._settings.nvidia_rerank_url,
            {
                "model": self._settings.rerank_model,
                "query": {"text": query},
                "passages": [{"text": p} for p in passages],
            },
        )
        try:
            ranked = [
                (int(r["index"]), float(r.get("logit", r.get("score", 0.0)))) for r in body["rankings"]
            ]
        except (KeyError, TypeError, ValueError):
            raise NvidiaError("Unexpected rerank response.") from None
        return sorted(ranked, key=lambda pair: pair[1], reverse=True)

    # ---- chat ----
    def _complete(
        self, model: str, messages: List[dict], max_tokens: int, temperature: float, json_mode: bool = False
    ) -> Tuple[str, Optional[str]]:
        payload = {
            "model": model,
            "messages": messages,
            "temperature": temperature,
            "max_tokens": max_tokens,
            "stream": False,
        }
        if self._settings.chat_disable_thinking:
            payload["chat_template_kwargs"] = {"enable_thinking": False}
        if json_mode:
            payload["response_format"] = {"type": "json_object"}  # guarantees syntactically valid JSON
        body = self._post(f"{self._settings.nvidia_base_url}/chat/completions", payload)
        try:
            choice = body["choices"][0]
            content = choice["message"]["content"] or ""
            finish = choice.get("finish_reason")
        except (KeyError, IndexError, TypeError):
            raise NvidiaError("Unexpected chat response.") from None
        # Some models print their reasoning in <think> tags; users should only see the answer.
        return re.sub(r"<think>.*?</think>", "", content, flags=re.DOTALL).strip(), finish

    def chat(
        self, messages: List[dict], max_tokens: Optional[int] = None, temperature: float = 0.2, json_mode: bool = False
    ) -> str:
        answer, finish = self._complete(
            self._settings.chat_model, messages, max_tokens or self._settings.chat_max_tokens, temperature, json_mode
        )
        if not answer:
            # Never pass an empty reply on as if it were an answer.
            reason = "ran out of tokens while thinking" if finish == "length" else "returned an empty reply"
            raise NvidiaError(f"The chat model {reason}.")
        return answer

    # ---- OCR ----
    def ocr(self, image_jpeg: bytes) -> str:
        """Text on one page image. An empty string is a valid result (a page with no text)."""
        uri = "data:image/jpeg;base64," + base64.b64encode(image_jpeg).decode("ascii")
        messages = [
            {
                "role": "user",
                "content": [
                    {"type": "text", "text": OCR_PROMPT},
                    {"type": "image_url", "image_url": {"url": uri}},
                ],
            }
        ]
        text, finish = self._complete(self._settings.ocr_model, messages, self._settings.ocr_max_tokens, 0.0)
        if finish == "length":
            raise NvidiaError("The page was too long for the OCR model to finish transcribing.")
        # Models sometimes wrap the transcription in a code fence; it is not part of the page.
        return re.sub(r"^```[a-z]*\n|\n```$", "", text).strip()


def is_configured(settings: Optional[Settings] = None) -> bool:
    key = (settings or get_settings()).nvidia_api_key
    return key is not None and bool(key.get_secret_value().strip())


def make_client() -> NvidiaClient:
    """Single construction point, so tests can swap in a fake."""
    return NvidiaClient()
