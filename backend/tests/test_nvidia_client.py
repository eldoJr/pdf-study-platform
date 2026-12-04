import json

import httpx
import pytest
from pydantic import SecretStr

from app.core.config import Settings
from app.services.nvidia_client import NotConfigured, NvidiaClient, NvidiaError

KEY = "nvapi-test-key-that-must-never-leak"


def settings(key=KEY):
    return Settings(
        _env_file=None,
        secret_key="s" * 40,
        nvidia_api_key=SecretStr(key) if key else None,
        nvidia_requests_per_minute=0,  # never wait on the shared limiter in tests
    )


def client_with(handler, **kw):
    sleeps = []
    c = NvidiaClient(settings(**kw), transport=httpx.MockTransport(handler), sleep=sleeps.append)
    return c, sleeps


def test_missing_key_means_not_configured():
    with pytest.raises(NotConfigured):
        NvidiaClient(settings(key=None))
    with pytest.raises(NotConfigured):
        NvidiaClient(settings(key="   "))


def test_embed_sends_input_type_and_bearer_key_and_restores_order():
    seen = []

    def handler(request):
        seen.append(request)
        body = json.loads(request.content)
        # answer out of order to prove the client sorts by index
        data = [{"index": i, "embedding": [float(i), 1.0]} for i in range(len(body["input"]))][::-1]
        return httpx.Response(200, json={"data": data})

    c, _ = client_with(handler)
    vectors = c.embed([f"text {i}" for i in range(70)], input_type="passage")

    assert len(seen) == 3  # 32 + 32 + 6
    first = json.loads(seen[0].content)
    assert first["model"] == "nvidia/nemotron-3.5-embed-1b"
    assert first["input_type"] == "passage" and first["encoding_format"] == "float"
    assert seen[0].url == "https://integrate.api.nvidia.com/v1/embeddings"
    assert seen[0].headers["authorization"] == f"Bearer {KEY}"
    assert [v[0] for v in vectors[:5]] == [0.0, 1.0, 2.0, 3.0, 4.0]
    assert len(vectors) == 70


def test_rerank_uses_the_documented_payload_and_sorts_best_first():
    seen = []

    def handler(request):
        seen.append(request)
        return httpx.Response(200, json={"rankings": [{"index": 0, "logit": -2.0}, {"index": 1, "logit": 4.5}]})

    c, _ = client_with(handler)
    ranked = c.rerank("How do robots learn?", ["passage zero", "passage one"])

    assert ranked == [(1, 4.5), (0, -2.0)]
    assert str(seen[0].url) == "https://ai.api.nvidia.com/v1/retrieval/nvidia/nemotron-3.5-rerank-1b/reranking"
    assert json.loads(seen[0].content) == {
        "model": "nvidia/nemotron-3.5-rerank-1b",
        "query": {"text": "How do robots learn?"},
        "passages": [{"text": "passage zero"}, {"text": "passage one"}],
    }


def test_rerank_of_nothing_makes_no_request():
    def handler(request):
        raise AssertionError("no request expected")

    c, _ = client_with(handler)
    assert c.rerank("q", []) == []


def test_chat_returns_text_without_reasoning_tags():
    def handler(request):
        body = json.loads(request.content)
        assert body["model"] == "nvidia/nemotron-3.5-lightning-30b-a3b" and body["stream"] is False
        content = "<think>working it out\nstep by step</think>\nThe answer is 42 [p. 3]."
        return httpx.Response(200, json={"choices": [{"message": {"content": content}}]})

    c, _ = client_with(handler)
    assert c.chat([{"role": "user", "content": "hi"}]) == "The answer is 42 [p. 3]."


def test_retries_rate_limits_then_succeeds():
    attempts = []

    def handler(request):
        attempts.append(1)
        if len(attempts) < 3:
            return httpx.Response(429)
        return httpx.Response(200, json={"choices": [{"message": {"content": "ok"}}]})

    c, sleeps = client_with(handler)
    assert c.chat([{"role": "user", "content": "hi"}]) == "ok"
    assert len(attempts) == 3 and len(sleeps) == 2


def test_gives_up_after_four_attempts_without_leaking_the_key():
    def handler(request):
        return httpx.Response(500, text=f"boom {KEY}")

    c, sleeps = client_with(handler)
    with pytest.raises(NvidiaError) as err:
        c.chat([{"role": "user", "content": "hi"}])
    assert "500" in str(err.value) and KEY not in str(err.value)
    assert len(sleeps) == 3


def test_client_errors_are_not_retried():
    calls = []

    def handler(request):
        calls.append(1)
        return httpx.Response(401)

    c, _ = client_with(handler)
    with pytest.raises(NvidiaError, match="401"):
        c.embed(["x"], input_type="query")
    assert len(calls) == 1


def test_network_failure_becomes_a_clean_error():
    def handler(request):
        raise httpx.ConnectError("no route", request=request)

    c, _ = client_with(handler)
    with pytest.raises(NvidiaError, match="Could not reach"):
        c.embed(["x"], input_type="query")


def test_malformed_responses_raise_nvidia_error():
    c, _ = client_with(lambda r: httpx.Response(200, json={"unexpected": True}))
    with pytest.raises(NvidiaError):
        c.embed(["x"], input_type="query")
    with pytest.raises(NvidiaError):
        c.rerank("q", ["p"])
    with pytest.raises(NvidiaError):
        c.chat([{"role": "user", "content": "hi"}])
