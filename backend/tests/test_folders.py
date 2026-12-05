from tests.test_documents import make_pdf, signup, upload


def mk(client, name="Biology"):
    return client.post("/api/folders", json={"name": name})


def test_requires_login(client):
    assert client.get("/api/folders").status_code == 401
    assert mk(client).status_code == 401


def test_create_list_rename_delete(client):
    signup(client)
    r = mk(client, "  Biology   101 ")
    assert r.status_code == 201
    f = r.json()
    assert f["name"] == "Biology 101" and f["document_count"] == 0
    mk(client, "Algebra")
    assert [x["name"] for x in client.get("/api/folders").json()] == ["Algebra", "Biology 101"]
    r = client.patch(f"/api/folders/{f['id']}", json={"name": "Cells"})
    assert r.status_code == 200 and r.json()["name"] == "Cells"
    assert client.delete(f"/api/folders/{f['id']}").status_code == 204
    assert [x["name"] for x in client.get("/api/folders").json()] == ["Algebra"]


def test_name_rules(client):
    signup(client)
    assert mk(client, "   ").status_code == 422
    assert mk(client, "x" * 61).status_code == 422
    assert mk(client, "Law").status_code == 201
    assert mk(client, "law").status_code == 409  # case-insensitive
    other = mk(client, "Other").json()
    assert client.patch(f"/api/folders/{other['id']}", json={"name": "LAW"}).status_code == 409
    # renaming to its own name with different case is fine
    assert client.patch(f"/api/folders/{other['id']}", json={"name": "OTHER"}).status_code == 200


def test_folder_limit(client, monkeypatch):
    from app.core.config import get_settings

    monkeypatch.setattr(get_settings(), "max_folders", 2)
    signup(client)
    assert mk(client, "a").status_code == 201
    assert mk(client, "b").status_code == 201
    assert mk(client, "c").status_code == 409


def test_move_documents_and_counts(client):
    signup(client)
    folder = mk(client).json()
    doc = upload(client).json()
    assert doc["folder_id"] is None
    r = client.patch(f"/api/documents/{doc['id']}", json={"folder_id": folder["id"]})
    assert r.status_code == 200 and r.json()["folder_id"] == folder["id"]
    assert client.get("/api/folders").json()[0]["document_count"] == 1
    assert client.get(f"/api/documents/{doc['id']}").json()["folder_id"] == folder["id"]
    r = client.patch(f"/api/documents/{doc['id']}", json={"folder_id": None})
    assert r.json()["folder_id"] is None
    assert client.patch(f"/api/documents/{doc['id']}", json={}).status_code == 422
    assert client.patch(f"/api/documents/{doc['id']}", json={"folder_id": 999}).status_code == 404


def test_upload_into_folder(client):
    signup(client)
    folder = mk(client).json()
    r = client.post(
        f"/api/documents?folder_id={folder['id']}", files={"file": ("a.pdf", make_pdf(), "application/pdf")}
    )
    assert r.status_code == 201 and r.json()["folder_id"] == folder["id"]
    r = client.post("/api/documents?folder_id=999", files={"file": ("a.pdf", make_pdf(), "application/pdf")})
    assert r.status_code == 404
    assert len(client.get("/api/documents").json()) == 1


def test_deleting_folder_keeps_documents(client):
    signup(client)
    folder = mk(client).json()
    doc = upload(client).json()
    client.patch(f"/api/documents/{doc['id']}", json={"folder_id": folder["id"]})
    assert client.delete(f"/api/folders/{folder['id']}").status_code == 204
    got = client.get(f"/api/documents/{doc['id']}")
    assert got.status_code == 200 and got.json()["folder_id"] is None


def test_other_users_cannot_touch_folders(client):
    signup(client, "a@example.com")
    folder = mk(client).json()
    doc = upload(client).json()
    client.post("/api/auth/logout")
    signup(client, "b@example.com")
    assert client.get("/api/folders").json() == []
    assert client.patch(f"/api/folders/{folder['id']}", json={"name": "x"}).status_code == 404
    assert client.delete(f"/api/folders/{folder['id']}").status_code == 404
    mine = upload(client).json()
    assert client.patch(f"/api/documents/{mine['id']}", json={"folder_id": folder["id"]}).status_code == 404
    assert client.patch(f"/api/documents/{doc['id']}", json={"folder_id": None}).status_code == 404
    assert client.post(
        f"/api/documents?folder_id={folder['id']}", files={"file": ("a.pdf", make_pdf(), "application/pdf")}
    ).status_code == 404
