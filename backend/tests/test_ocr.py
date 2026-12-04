import json
import sqlite3

import httpx
import pytest
from fakes import make_scanned_pdf, make_text_pdf, merge_pdfs
from pydantic import SecretStr
from sqlalchemy import create_engine, select

from app.core.config import Settings, get_settings
from app.core.database import SessionLocal
from app.core.schema import ensure_schema
from app.models.chunk import Chunk
from app.models.document import Document
from app.services.nvidia_client import NvidiaClient, NvidiaError, RateLimiter
from app.services.pdf_processor import render_pages

RED, GREEN, BLUE = (200, 40, 40), (40, 160, 60), (50, 70, 210)
TEXT_FOR = {
    RED: "Scanned page one explains that MongoDB stores documents in collections.",
    GREEN: "Scanned page two explains that indexes make queries faster.",
    BLUE: "Scanned page three explains that sharding splits data across servers.",
}


def signup(client):
    assert client.post(
        "/api/auth/signup", json={"name": "Ada", "email": "ada@example.com", "password": "analytical1"}
    ).status_code == 201


def upload(client, data, name="Scan.pdf"):
    return client.post("/api/documents", files={"file": (name, data, "application/pdf")}).json()


def doc_row(doc_id):
    with SessionLocal() as db:
        return db.get(Document, doc_id)


def chunk_pages(doc_id):
    with SessionLocal() as db:
        return [(c.page, c.text) for c in db.execute(select(Chunk).where(Chunk.document_id == doc_id).order_by(Chunk.position)).scalars()]


# ---------- the pipeline ----------


def test_a_scanned_document_is_read_with_ocr_and_becomes_searchable(client, fake_nvidia):
    fake_nvidia.ocr_texts = dict(TEXT_FOR)
    signup(client)
    doc = upload(client, make_scanned_pdf([RED, GREEN, BLUE]))

    row = doc_row(doc["id"])
    assert row.status == "ready" and row.status_detail is None
    assert row.progress_done is None and row.progress_total is None  # progress is cleared when done
    assert fake_nvidia.ocr_calls == 3
    assert chunk_pages(doc["id"]) == [(1, TEXT_FOR[RED]), (2, TEXT_FOR[GREEN]), (3, TEXT_FOR[BLUE])]
    embedded_texts, kind = fake_nvidia.embed_calls[0]
    assert kind == "passage" and embedded_texts == [TEXT_FOR[RED], TEXT_FOR[GREEN], TEXT_FOR[BLUE]]


def test_only_pages_without_text_are_sent_to_ocr(client, fake_nvidia):
    fake_nvidia.ocr_texts = {GREEN: TEXT_FOR[GREEN]}
    signup(client)
    mixed = merge_pdfs(
        make_text_pdf(["Page one has a real text layer, so it needs no OCR at all, thank you."]),
        make_scanned_pdf([GREEN]),
    )
    doc = upload(client, mixed)

    assert doc_row(doc["id"]).status == "ready"
    assert fake_nvidia.ocr_calls == 1
    pages = chunk_pages(doc["id"])
    assert [p for p, _ in pages] == [1, 2]
    assert pages[0][1].startswith("Page one has a real text layer")
    assert pages[1][1] == TEXT_FOR[GREEN]


def test_blank_paper_costs_no_api_call(client, fake_nvidia):
    fake_nvidia.ocr_texts = {RED: TEXT_FOR[RED]}
    signup(client)
    doc = upload(client, make_scanned_pdf([RED, None, None]))
    assert doc_row(doc["id"]).status == "ready"
    assert fake_nvidia.ocr_calls == 1  # the two white pages were skipped
    assert [p for p, _ in chunk_pages(doc["id"])] == [1]


def test_progress_is_reported_while_pages_are_being_read(client, fake_nvidia):
    fake_nvidia.ocr_texts = dict(TEXT_FOR)
    seen = []
    fake_nvidia.on_ocr = lambda: seen.append((doc_row(1).status, doc_row(1).progress_total))
    signup(client)
    upload(client, make_scanned_pdf([RED, GREEN, BLUE]))
    assert seen and all(state == ("processing", 3) for state in seen)


def test_a_page_that_cannot_be_read_fails_the_document_with_a_reason_and_can_be_retried(client, fake_nvidia):
    fake_nvidia.ocr_texts = dict(TEXT_FOR)
    fake_nvidia.fail_ocr = True
    signup(client)
    doc = upload(client, make_scanned_pdf([RED, GREEN]))

    row = doc_row(doc["id"])
    assert row.status == "failed" and "busy or unavailable" in row.status_detail
    assert chunk_pages(doc["id"]) == []  # no half-read document is left searchable

    fake_nvidia.fail_ocr = False
    assert client.post(f"/api/documents/{doc['id']}/process").status_code == 202
    assert doc_row(doc["id"]).status == "ready"


def test_documents_over_the_scan_limit_are_refused_before_spending_anything(client, fake_nvidia, monkeypatch):
    monkeypatch.setattr(get_settings(), "ocr_max_pages", 2)
    signup(client)
    doc = upload(client, make_scanned_pdf([RED, GREEN, BLUE]))
    row = doc_row(doc["id"])
    assert row.status == "failed" and "3 scanned pages" in row.status_detail and "limit is 2" in row.status_detail
    assert fake_nvidia.ocr_calls == 0


def test_with_ocr_switched_off_a_scan_says_why(client, fake_nvidia, monkeypatch):
    monkeypatch.setattr(get_settings(), "ocr_enabled", False)
    signup(client)
    doc = upload(client, make_scanned_pdf([RED]))
    row = doc_row(doc["id"])
    assert row.status == "no_text" and "switched off" in row.status_detail
    assert fake_nvidia.ocr_calls == 0


def test_a_document_that_stays_empty_after_ocr_is_no_text(client, fake_nvidia):
    fake_nvidia.ocr_texts = {RED: ""}  # the model sees only a picture and returns nothing
    signup(client)
    doc = upload(client, make_scanned_pdf([RED]))
    row = doc_row(doc["id"])
    assert row.status == "no_text" and row.status_detail == "No readable text was found in this document."


def test_the_api_exposes_status_detail_and_progress_fields(client, fake_nvidia):
    fake_nvidia.ocr_texts = {RED: ""}
    signup(client)
    doc = upload(client, make_scanned_pdf([RED]))
    body = client.get(f"/api/documents/{doc['id']}").json()
    assert body["status"] == "no_text" and body["status_detail"]
    assert body["progress_done"] is None and body["progress_total"] is None


# ---------- page rendering ----------


def test_render_pages_gives_jpegs_and_skips_blank_paper():
    pdf = make_scanned_pdf([RED, None, GREEN])
    results = dict(render_pages(pdf, [0, 1, 2], max_side=800))
    assert results[1] is None
    assert results[0].startswith(b"\xff\xd8") and results[2].startswith(b"\xff\xd8")


def test_render_pages_respects_the_size_limit():
    import io

    from PIL import Image

    (_, jpeg), = render_pages(make_scanned_pdf([RED]), [0], max_side=600)
    assert max(Image.open(io.BytesIO(jpeg)).size) <= 600


# ---------- the OCR request itself ----------

KEY = "nvapi-test-key-that-must-never-leak"


def ocr_client(handler, **overrides):
    s = Settings(_env_file=None, secret_key="s" * 40, nvidia_api_key=SecretStr(KEY), nvidia_requests_per_minute=0, **overrides)
    return NvidiaClient(s, transport=httpx.MockTransport(handler), sleep=lambda _: None)


def completion(content, finish="stop"):
    return httpx.Response(200, json={"choices": [{"finish_reason": finish, "message": {"content": content}}]})


def test_ocr_sends_the_image_to_the_vision_model_with_thinking_off():
    seen = []

    def handler(request):
        seen.append(json.loads(request.content))
        return completion("Hello page")

    assert ocr_client(handler).ocr(b"\xff\xd8fake-jpeg") == "Hello page"
    body = seen[0]
    assert body["model"] == "nvidia/nemotron-3.5-super-vl-120b-a12b"
    assert body["temperature"] == 0.0 and body["chat_template_kwargs"] == {"enable_thinking": False}
    parts = body["messages"][0]["content"]
    assert parts[0]["type"] == "text" and "Transcribe" in parts[0]["text"]
    assert parts[1]["type"] == "image_url" and parts[1]["image_url"]["url"].startswith("data:image/jpeg;base64,")


def test_ocr_tidies_code_fences_and_allows_empty_pages():
    assert ocr_client(lambda r: completion("```text\nLine one\nLine two\n```")).ocr(b"x") == "Line one\nLine two"
    assert ocr_client(lambda r: completion("")).ocr(b"x") == ""  # a picture-only page is not an error


def test_ocr_that_gets_cut_off_is_an_error_not_silent_truncation():
    with pytest.raises(NvidiaError, match="too long"):
        ocr_client(lambda r: completion("partial text", finish="length")).ocr(b"x")


# ---------- rate limit and retries ----------


class Clock:
    def __init__(self):
        self.now = 1000.0
        self.slept = []

    def time(self):
        return self.now

    def sleep(self, seconds):
        self.slept.append(seconds)
        self.now += seconds


def test_the_rate_limiter_holds_calls_back_instead_of_exceeding_the_cap():
    clock = Clock()
    limiter = RateLimiter(3, clock=clock.time, sleep=clock.sleep)
    for _ in range(3):
        limiter.wait()
    assert clock.slept == []  # three calls fit in the window
    limiter.wait()  # the fourth must wait for the first to age out
    assert clock.slept and sum(clock.slept) >= 60
    assert clock.now - 1000.0 < 61


def test_a_limit_of_zero_means_unlimited():
    clock = Clock()
    limiter = RateLimiter(0, clock=clock.time, sleep=clock.sleep)
    for _ in range(500):
        limiter.wait()
    assert clock.slept == []


def test_retry_after_is_honoured_and_capped():
    sleeps = []
    attempts = []

    def handler(request):
        attempts.append(1)
        if len(attempts) == 1:
            return httpx.Response(429, headers={"retry-after": "7"})
        if len(attempts) == 2:
            return httpx.Response(429, headers={"retry-after": "9999"})
        return completion("ok")

    s = Settings(_env_file=None, secret_key="s" * 40, nvidia_api_key=SecretStr(KEY), nvidia_requests_per_minute=0)
    c = NvidiaClient(s, transport=httpx.MockTransport(handler), sleep=sleeps.append)
    assert c.chat([{"role": "user", "content": "hi"}]) == "ok"
    assert sleeps == [7.0, 30.0]


def test_every_request_goes_through_the_limiter():
    waits = []

    class Counting(RateLimiter):
        def wait(self):
            waits.append(1)

    s = Settings(_env_file=None, secret_key="s" * 40, nvidia_api_key=SecretStr(KEY))
    c = NvidiaClient(s, transport=httpx.MockTransport(lambda r: completion("ok")), limiter=Counting(1))
    c.chat([{"role": "user", "content": "hi"}])
    c.ocr(b"x")
    assert len(waits) == 2


# ---------- upgrading an existing database ----------


def test_ensure_schema_adds_new_columns_to_an_old_database(tmp_path):
    path = tmp_path / "old.db"
    old = sqlite3.connect(path)
    old.execute(
        "CREATE TABLE documents (id INTEGER PRIMARY KEY, user_id INTEGER, title VARCHAR(200), "
        "original_filename VARCHAR(255), stored_path VARCHAR(300), size_bytes INTEGER, page_count INTEGER, "
        "status VARCHAR(20), created_at DATETIME)"
    )
    old.execute("INSERT INTO documents (id, user_id, title, status) VALUES (1, 1, 'Old upload', 'ready')")
    old.commit()
    old.close()

    engine = create_engine(f"sqlite:///{path}")
    ensure_schema(engine)
    ensure_schema(engine)  # running it again changes nothing

    columns = {r[1] for r in sqlite3.connect(path).execute("PRAGMA table_info(documents)")}
    assert {"status_detail", "progress_done", "progress_total"} <= columns
    row = sqlite3.connect(path).execute("SELECT title, status, status_detail FROM documents").fetchone()
    assert row == ("Old upload", "ready", None)  # existing data survives
