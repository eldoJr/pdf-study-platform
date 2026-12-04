import jwt

ADA = {"name": "Ada Lovelace", "email": "ada@example.com", "password": "analytical1"}


def signup(client, **overrides):
    return client.post("/api/auth/signup", json={**ADA, **overrides})


def test_signup_creates_user_and_sets_httponly_cookie(client):
    r = signup(client)
    assert r.status_code == 201
    assert r.json() == {"id": 1, "name": "Ada Lovelace", "email": "ada@example.com", "username": None, "onboarded": False}
    assert "password" not in r.text
    cookie = r.headers["set-cookie"].lower()
    assert "lumina_session=" in cookie and "httponly" in cookie and "samesite=lax" in cookie


def test_password_is_stored_hashed(client):
    from app.core.database import SessionLocal
    from app.models.user import User

    signup(client)
    with SessionLocal() as db:
        stored = db.query(User).one().password_hash
    assert stored.startswith("$argon2id$") and ADA["password"] not in stored


def test_duplicate_email_is_409_case_insensitive(client):
    assert signup(client).status_code == 201
    assert signup(client, email="ADA@Example.com").status_code == 409


def test_email_is_normalised_to_lowercase(client):
    r = signup(client, email="  Ada@EXAMPLE.com ")
    assert r.json()["email"] == "ada@example.com"


def test_signup_validation_returns_422(client):
    assert signup(client, password="short1").status_code == 422        # too short
    assert signup(client, password="alllettersonly").status_code == 422  # no number
    assert signup(client, password="12345678").status_code == 422       # no letter
    assert signup(client, email="not-an-email").status_code == 422
    assert signup(client, name="   ").status_code == 422
    assert signup(client, name="x" * 101).status_code == 422


def test_login_success_and_me(client):
    signup(client)
    client.cookies.clear()
    r = client.post("/api/auth/login", json={"email": "ADA@example.com", "password": ADA["password"]})
    assert r.status_code == 200
    me = client.get("/api/auth/me")
    assert me.status_code == 200 and me.json()["email"] == "ada@example.com"


def test_login_failures_are_indistinguishable_401(client):
    signup(client)
    wrong_pw = client.post("/api/auth/login", json={"email": ADA["email"], "password": "wrongpass1"})
    unknown = client.post("/api/auth/login", json={"email": "nobody@example.com", "password": "wrongpass1"})
    assert wrong_pw.status_code == unknown.status_code == 401
    assert wrong_pw.json() == unknown.json()
    assert "set-cookie" not in wrong_pw.headers


def test_me_requires_a_valid_session(client):
    assert client.get("/api/auth/me").status_code == 401
    client.cookies.set("lumina_session", "garbage")
    assert client.get("/api/auth/me").status_code == 401


def test_expired_and_forged_tokens_are_rejected(client):
    signup(client)
    secret = "test-secret-key-that-is-at-least-32-characters-long"
    expired = jwt.encode({"sub": "1", "exp": 1}, secret, algorithm="HS256")
    forged = jwt.encode({"sub": "1", "exp": 9999999999}, "x" * 40, algorithm="HS256")
    unsigned = jwt.encode({"sub": "1", "exp": 9999999999}, "", algorithm="none")
    for token in (expired, forged, unsigned):
        client.cookies.clear()
        client.cookies.set("lumina_session", token)
        assert client.get("/api/auth/me").status_code == 401


def test_logout_clears_the_session(client):
    signup(client)
    assert client.get("/api/auth/me").status_code == 200
    r = client.post("/api/auth/logout")
    assert r.status_code == 204
    assert client.get("/api/auth/me").status_code == 401
