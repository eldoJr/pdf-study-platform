import json

import httpx
import pytest
from fakes import make_text_pdf
from pydantic import SecretStr

from app.core.config import Settings
from app.services.nvidia_client import NvidiaClient, NvidiaError
from app.services.rag_service import is_overview, requested_pages

# ---------- question parsing ----------


@pytest.mark.parametrize(
    "question, expected",
    [
        ("What are the main ideas on page 1?", [1]),
        ("Explain page 5", [5]),
        ("compare pages 3-4", [3, 4]),
        ("what does p. 7 say", [7]),
        ("summarise pages 2 to 4", [2, 3, 4]),
        ("explain page 99", []),            # outside the document
        ("pages 1-80", [1]),                # absurd ranges are not expanded
        ("What does the mitochondrion do?", []),
    ],
)
def test_requested_pages(question, expected):
    assert requested_pages(question, page_count=12) == expected


@pytest.mark.parametrize(
    "question",
    [
        "Summarize this document in a few paragraphs",
        "What are the key terms I should know?",
        "give me an overview",
        "What is this document about?",
        "list the main topics",
        "make a study guide",
    ],
)
def test_overview_questions_are_recognised(question):
    assert is_overview(question)


@pytest.mark.parametrize(
    "question",
    ["What does the mitochondrion do?", "Define ATP", "Why is the nucleus important?", "Who wrote this?"],
)
def test_specific_questions_are_not_overviews(question):
    assert not is_overview(question)


# ---------- retrieval modes through the API ----------

TWELVE_PAGES = [f"Page {k} covers distinct topic number {k}: subject{k} material{k} detail{k} explained here." for k in range(1, 13)]


def ready_document(client, pages=None):
    assert client.post(
        "/api/auth/signup", json={"name": "Ada", "email": "ada@example.com", "password": "analytical1"}
    ).status_code == 201
    r = client.post(
        "/api/documents", files={"file": ("Notes.pdf", make_text_pdf(pages or TWELVE_PAGES), "application/pdf")}
    )
    assert client.get(f"/api/documents/{r.json()['id']}").json()["status"] == "ready"
    return r.json()["id"]


def ask(client, doc_id, message):
    return client.post(f"/api/documents/{doc_id}/chat", json={"message": message, "history": []})


def test_summary_reads_the_whole_document_not_the_closest_chunks(client, fake_nvidia):
    doc_id = ready_document(client)
    body = ask(client, doc_id, "Summarize this document in a few paragraphs").json()
    pages = [s["page"] for s in body["sources"]]

    assert body["scope"] == "overview"
    assert pages == sorted(pages) and pages[0] == 1 and pages[-1] == 12  # spans start to end, in order
    assert len(pages) == 12                                              # small document: everything fits
    assert fake_nvidia.embed_calls[-1][1] == "passage"                   # the question was never embedded
    prompt = fake_nvidia.chat_messages[-1][-1]["content"]
    assert "sample taken evenly from throughout the whole document" in prompt


def test_long_documents_are_sampled_evenly(client, fake_nvidia):
    pages = [f"Section {k} discusses topic{k} and its supporting evidence in a fair amount of detail." for k in range(1, 41)]
    doc_id = ready_document(client, pages)
    body = ask(client, doc_id, "What are the key terms I should know?").json()
    got = [s["page"] for s in body["sources"]]
    assert body["scope"] == "overview" and len(got) == 14
    assert got[0] == 1 and got[-1] == 40
    gaps = [b - a for a, b in zip(got, got[1:])]
    assert max(gaps) - min(gaps) <= 1  # evenly spaced


def test_asking_about_a_page_uses_that_page(client, fake_nvidia):
    doc_id = ready_document(client)
    body = ask(client, doc_id, "What are the main ideas on page 3?").json()  # also sounds like an overview
    assert body["scope"] == "pages"
    assert [s["page"] for s in body["sources"]] == [3]
    assert "subject3" in body["sources"][0]["text"]
    assert "full text of the pages the student asked about" in fake_nvidia.chat_messages[-1][-1]["content"]


def test_a_page_that_does_not_exist_falls_back_to_search(client, fake_nvidia):
    doc_id = ready_document(client)
    body = ask(client, doc_id, "explain page 99 about subject5").json()
    assert body["scope"] == "excerpts"


def test_ordinary_questions_still_search_and_rerank(client, fake_nvidia):
    doc_id = ready_document(client)
    body = ask(client, doc_id, "Tell me about subject7 material7").json()
    assert body["scope"] == "excerpts"
    assert body["sources"][0]["page"] == 7
    assert fake_nvidia.embed_calls[-1][1] == "query"


# ---------- chat client: thinking and empty replies ----------

KEY = "nvapi-test-key-that-must-never-leak"


def chat_client(handler, **overrides):
    s = Settings(_env_file=None, secret_key="s" * 40, nvidia_api_key=SecretStr(KEY), nvidia_requests_per_minute=0, **overrides)
    return NvidiaClient(s, transport=httpx.MockTransport(handler), sleep=lambda _: None)


def reply(content, finish="stop"):
    return httpx.Response(200, json={"choices": [{"finish_reason": finish, "message": {"content": content}}]})


def test_thinking_is_switched_off_and_the_token_budget_is_generous():
    seen = []

    def handler(request):
        seen.append(json.loads(request.content))
        return reply("ok")

    chat_client(handler).chat([{"role": "user", "content": "hi"}])
    assert seen[0]["chat_template_kwargs"] == {"enable_thinking": False}
    assert seen[0]["max_tokens"] == 2048


def test_thinking_can_be_left_on_for_models_that_need_it():
    seen = []

    def handler(request):
        seen.append(json.loads(request.content))
        return reply("ok")

    chat_client(handler, chat_disable_thinking=False).chat([{"role": "user", "content": "hi"}])
    assert "chat_template_kwargs" not in seen[0]


def test_a_reply_cut_off_before_the_answer_is_an_error_not_an_empty_answer():
    with pytest.raises(NvidiaError, match="ran out of tokens"):
        chat_client(lambda r: reply(None, finish="length")).chat([{"role": "user", "content": "hi"}])


def test_an_empty_reply_is_an_error():
    with pytest.raises(NvidiaError, match="empty reply"):
        chat_client(lambda r: reply("")).chat([{"role": "user", "content": "hi"}])
    with pytest.raises(NvidiaError):
        chat_client(lambda r: reply("<think>only thoughts</think>")).chat([{"role": "user", "content": "hi"}])


def test_empty_model_reply_surfaces_as_502_not_a_fake_not_found(client, fake_nvidia):
    doc_id = ready_document(client)
    fake_nvidia.fail_chat = True  # FakeNvidia raises NvidiaError exactly like the real client now does
    r = ask(client, doc_id, "Tell me about subject7")
    assert r.status_code == 502
