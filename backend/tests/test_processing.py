from io import BytesIO

from fakes import BIOLOGY_PAGES, make_text_pdf
from fastapi.testclient import TestClient
from pypdf import PdfWriter
from sqlalchemy import func, select

from app.core.database import SessionLocal
from app.main import app
from app.models.chunk import Chunk
from app.models.document import Document


def signup(client, email="ada@example.com"):
    r = client.post("/api/auth/signup", json={"name": "Ada", "email": email, "password": "analytical1"})
    assert r.status_code == 201


def upload(client, data, name="Cells.pdf"):
    return client.post("/api/documents", files={"file": (name, data, "application/pdf")})


def status_of(client, doc_id):
    return client.get(f"/api/documents/{doc_id}").json()["status"]


def chunk_count(doc_id):
    with SessionLocal() as db:
        return db.scalar(select(func.count()).select_from(Chunk).where(Chunk.document_id == doc_id))


def blank_pdf():
    w = PdfWriter()
    w.add_blank_page(width=200, height=200)
    buf = BytesIO()
    w.write(buf)
    return buf.getvalue()


def test_upload_is_indexed_in_the_background(client, fake_nvidia):
    signup(client)
    doc = upload(client, make_text_pdf(BIOLOGY_PAGES)).json()
    assert doc["status"] == "processing"  # what the upload response reports
    assert status_of(client, doc["id"]) == "ready"  # background task has finished

    with SessionLocal() as db:
        rows = db.execute(select(Chunk.page, Chunk.text).order_by(Chunk.position)).all()
    assert [r.page for r in rows] == [1, 2, 3]
    assert "mitochondrion" in rows[1].text
    texts, input_type = fake_nvidia.embed_calls[0]
    assert input_type == "passage" and len(texts) == 3


def test_pdf_without_text_is_flagged_not_failed(client, fake_nvidia):
    signup(client)
    doc = upload(client, blank_pdf()).json()
    assert status_of(client, doc["id"]) == "no_text"
    assert chunk_count(doc["id"]) == 0
    assert fake_nvidia.embed_calls == []  # nothing to embed, so no API call


def test_embedding_failure_marks_failed_and_can_be_retried(client, fake_nvidia):
    signup(client)
    fake_nvidia.fail_embed = True
    doc = upload(client, make_text_pdf(BIOLOGY_PAGES)).json()
    assert status_of(client, doc["id"]) == "failed"
    assert chunk_count(doc["id"]) == 0

    fake_nvidia.fail_embed = False
    r = client.post(f"/api/documents/{doc['id']}/process")
    assert r.status_code == 202
    assert status_of(client, doc["id"]) == "ready"
    assert chunk_count(doc["id"]) == 3


def test_reprocessing_replaces_chunks_instead_of_duplicating(client, fake_nvidia):
    signup(client)
    doc = upload(client, make_text_pdf(BIOLOGY_PAGES)).json()
    client.post(f"/api/documents/{doc['id']}/process")
    assert chunk_count(doc["id"]) == 3


def test_without_an_api_key_documents_stay_uploaded(client):
    signup(client)
    doc = upload(client, make_text_pdf(BIOLOGY_PAGES)).json()
    assert doc["status"] == "uploaded"
    assert client.post(f"/api/documents/{doc['id']}/process").status_code == 503


def test_only_the_owner_can_reprocess(client, fake_nvidia):
    signup(client, "ada@example.com")
    doc_id = upload(client, make_text_pdf(BIOLOGY_PAGES)).json()["id"]
    client.cookies.clear()
    signup(client, "grace@example.com")
    assert client.post(f"/api/documents/{doc_id}/process").status_code == 404


def test_deleting_a_document_deletes_its_chunks(client, fake_nvidia):
    signup(client)
    doc_id = upload(client, make_text_pdf(BIOLOGY_PAGES)).json()["id"]
    assert chunk_count(doc_id) == 3
    assert client.delete(f"/api/documents/{doc_id}").status_code == 204
    assert chunk_count(doc_id) == 0


def test_documents_stuck_processing_after_a_restart_become_failed(client):
    signup(client)
    doc_id = upload(client, make_text_pdf(BIOLOGY_PAGES)).json()["id"]
    with SessionLocal() as db:
        db.get(Document, doc_id).status = "processing"
        db.commit()

    with TestClient(app) as restarted:  # startup runs again
        restarted.cookies.update(client.cookies)
        assert restarted.get(f"/api/documents/{doc_id}").json()["status"] == "failed"
