"""Thin client for the NVIDIA API: embeddings, reranking and chat, all with one key.

Every request/response shape lives in this file so a change in the API only touches one place.
"""
import re
import time
from typing import Callable, List, Optional, Sequence, Tuple

import httpx

from app.core.config import Settings, get_settings

_RETRY_STATUS = {429, 500, 502, 503, 504}
_MAX_ATTEMPTS = 3
_EMBED_BATCH = 32


class NotConfigured(Exception):
    """No NVIDIA_API_KEY is set, so AI features are switched off."""


class NvidiaError(Exception):
    """The NVIDIA API failed. The message is safe to log: it never contains the key."""


class NvidiaClient:
    def __init__(
        self,
        settings: Optional[Settings] = None,
        transport: Optional[httpx.BaseTransport] = None,
        sleep: Callable[[float], None] = time.sleep,
    ) -> None:
        self._settings = settings or get_settings()
        key = self._settings.nvidia_api_key
        if key is None or not key.get_secret_value().strip():
            raise NotConfigured("NVIDIA_API_KEY is not set.")
        self._sleep = sleep
        self._http = httpx.Client(
            timeout=httpx.Timeout(90.0, connect=10.0),
            transport=transport,
            headers={
                "Authorization": f"Bearer {key.get_secret_value().strip()}",
                "Accept": "application/json",
            },
        )

    def close(self) -> None:
        self._http.close()

    # ---- transport with retries ----
    def _post(self, url: str, payload: dict) -> dict:
        for attempt in range(_MAX_ATTEMPTS):
            last = attempt == _MAX_ATTEMPTS - 1
            try:
                response = self._http.post(url, json=payload)
            except httpx.HTTPError:
                if last:
                    raise NvidiaError("Could not reach the NVIDIA API.") from None
                self._sleep(min(2**attempt, 8))
                continue
            if response.status_code in _RETRY_STATUS and not last:
                self._sleep(min(2**attempt, 8))
                continue
            if response.status_code >= 400:
                raise NvidiaError(f"NVIDIA API returned HTTP {response.status_code}.")
            try:
                return response.json()
            except ValueError:
                raise NvidiaError("NVIDIA API returned an unreadable response.") from None
        raise NvidiaError("NVIDIA API request failed.")  # pragma: no cover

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
    def chat(self, messages: List[dict], max_tokens: Optional[int] = None, temperature: float = 0.2) -> str:
        payload = {
            "model": self._settings.chat_model,
            "messages": messages,
            "temperature": temperature,
            "max_tokens": max_tokens or self._settings.chat_max_tokens,
            "stream": False,
        }
        if self._settings.chat_disable_thinking:
            payload["chat_template_kwargs"] = {"enable_thinking": False}
        body = self._post(f"{self._settings.nvidia_base_url}/chat/completions", payload)
        try:
            choice = body["choices"][0]
            content = choice["message"]["content"] or ""
            finish = choice.get("finish_reason")
        except (KeyError, IndexError, TypeError):
            raise NvidiaError("Unexpected chat response.") from None
        # Some models print their reasoning in <think> tags; users should only see the answer.
        answer = re.sub(r"<think>.*?</think>", "", content, flags=re.DOTALL).strip()
        if not answer:
            # Never pass an empty reply on as if it were an answer.
            reason = "ran out of tokens while thinking" if finish == "length" else "returned an empty reply"
            raise NvidiaError(f"The chat model {reason}.")
        return answer


def is_configured(settings: Optional[Settings] = None) -> bool:
    key = (settings or get_settings()).nvidia_api_key
    return key is not None and bool(key.get_secret_value().strip())


def make_client() -> NvidiaClient:
    """Single construction point, so tests can swap in a fake."""
    return NvidiaClient()
