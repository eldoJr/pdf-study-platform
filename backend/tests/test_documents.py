from io import BytesIO
from pathlib import Path

from pypdf import PdfWriter

from app.core.config import get_settings


def make_pdf(pages=2, pad=0):
    w = PdfWriter()
    for _ in range(pages):
        w.add_blank_page(width=200, height=200)
    buf = BytesIO()
    w.write(buf)
    return buf.getvalue() + b"\n%" + b"x" * pad


def signup(client, email="ada@example.com"):
    r = client.post("/api/auth/signup", json={"name": "Ada", "email": email, "password": "analytical1"})
    assert r.status_code == 201


def upload(client, data=None, name="Cell Biology Ch4.pdf", ctype="application/pdf"):
    return client.post("/api/documents", files={"file": (name, data if data is not None else make_pdf(), ctype)})


def test_upload_requires_login(client):
    assert upload(client).status_code == 401
    assert client.get("/api/documents").status_code == 401


def test_upload_list_and_download(client):
    signup(client)
    r = upload(client, make_pdf(pages=3))
    assert r.status_code == 201
    doc = r.json()
    assert doc["title"] == "Cell Biology Ch4"
    assert doc["page_count"] == 3 and doc["status"] == "uploaded"
    assert "stored_path" not in doc

    listing = client.get("/api/documents").json()
    assert [d["id"] for d in listing] == [doc["id"]]

    f = client.get(f"/api/documents/{doc['id']}/file")
    assert f.status_code == 200
    assert f.headers["content-type"] == "application/pdf"
    assert f.headers["content-disposition"].startswith("inline")
    assert f.content.startswith(b"%PDF-")


def test_rejects_non_pdf_even_with_pdf_content_type(client):
    signup(client)
    r = upload(client, b"<html><script>alert(1)</script></html>", name="evil.pdf")
    assert r.status_code == 422 and "not a PDF" in r.json()["detail"]


def test_rejects_damaged_pdf(client):
    signup(client)
    r = upload(client, b"%PDF-1.7\nthis is not really a pdf")
    assert r.status_code == 422


def test_rejects_oversized_file(client):
    signup(client)
    r = upload(client, make_pdf(pad=get_settings().max_upload_mb * 1024 * 1024))
    assert r.status_code == 413


def test_rejects_password_protected_pdf(client):
    signup(client)
    w = PdfWriter()
    w.add_blank_page(width=100, height=100)
    w.encrypt("secret")
    buf = BytesIO()
    w.write(buf)
    r = upload(client, buf.getvalue())
    assert r.status_code == 422 and "password" in r.json()["detail"].lower()


def test_malicious_filename_cannot_escape_storage(client):
    signup(client)
    r = upload(client, name="../../etc/passwd.pdf")
    assert r.status_code == 201
    assert r.json()["title"] == "passwd"
    root = Path(get_settings().storage_dir).resolve()
    files = [p for p in root.rglob("*") if p.is_file()]
    assert files and all(root in p.parents and p.suffix == ".pdf" for p in files)


def test_users_cannot_see_or_touch_each_others_documents(client):
    signup(client, "ada@example.com")
    doc_id = upload(client).json()["id"]

    client.cookies.clear()
    signup(client, "grace@example.com")
    assert client.get("/api/documents").json() == []
    assert client.get(f"/api/documents/{doc_id}").status_code == 404
    assert client.get(f"/api/documents/{doc_id}/file").status_code == 404
    assert client.delete(f"/api/documents/{doc_id}").status_code == 404


def test_delete_removes_row_and_file(client):
    signup(client)
    doc_id = upload(client).json()["id"]
    root = Path(get_settings().storage_dir).resolve()
    assert any(root.rglob("*.pdf"))
    assert client.delete(f"/api/documents/{doc_id}").status_code == 204
    assert client.get("/api/documents").json() == []
    assert not any(root.rglob("*.pdf"))
    assert client.delete(f"/api/documents/{doc_id}").status_code == 404
