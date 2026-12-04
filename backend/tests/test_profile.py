import sqlite3
from datetime import date, timedelta

import pytest
from sqlalchemy import create_engine

from app.core import onboarding_options as options
from app.core.database import SessionLocal
from app.core.schema import ensure_schema
from app.models.user import User


def signup(client, email="ada@example.com", name="Ada"):
    r = client.post("/api/auth/signup", json={"name": name, "email": email, "password": "analytical1"})
    assert r.status_code == 201
    return r.json()


def years_ago(years, extra_days=0):
    today = date.today()
    try:
        return (today.replace(year=today.year - years) - timedelta(days=extra_days)).isoformat()
    except ValueError:  # 29 February
        return (today.replace(year=today.year - years, day=28) - timedelta(days=extra_days)).isoformat()


def patch(client, **body):
    return client.patch("/api/profile", json=body)


# ---------------------------------------------------------------- the basics

def test_profile_starts_empty_and_requires_sign_in(client):
    assert client.get("/api/profile").status_code == 401
    signup(client)
    body = client.get("/api/profile").json()
    assert body == {"username": None, "date_of_birth": None, "subjects": None, "goal": None, "study_frequency": None, "onboarded": False}


def test_options_come_from_the_server(client):
    body = client.get("/api/profile/options").json()  # public: the sign-up page may need it
    assert [s["id"] for s in body["subjects"]] == [s["id"] for s in options.SUBJECTS]
    assert {g["id"] for g in body["goals"]} == {g["id"] for g in options.GOALS}
    assert body["max_subjects"] == 5 and len(body["frequencies"]) == 4


def test_date_of_birth_is_not_part_of_the_session_user(client):
    signup(client)
    patch(client, username="ada_l", date_of_birth="2000-05-01")
    me = client.get("/api/auth/me").json()
    assert me["username"] == "ada_l" and "date_of_birth" not in me and "password" not in str(me)


# ---------------------------------------------------------------- username

@pytest.mark.parametrize("name", ["ab", "a" * 21, "has space", "dash-ed", "émile", "semi;colon", "   "])
def test_invalid_usernames_are_rejected(client, name):
    signup(client)
    assert patch(client, username=name).status_code == 422


@pytest.mark.parametrize("name", ["admin", "Lumina", "SUPPORT", "root"])
def test_reserved_usernames_are_rejected(client, name):
    signup(client)
    r = patch(client, username=name)
    assert r.status_code == 422 and "not available" in r.json()["detail"]


def test_usernames_are_case_insensitive_and_unique(client):
    signup(client, "ada@example.com")
    assert patch(client, username="  Ada_L  ").json()["username"] == "ada_l"  # trimmed and lowercased
    client.cookies.clear()
    signup(client, "grace@example.com")
    for taken in ("ada_l", "ADA_L"):
        r = patch(client, username=taken)
        assert r.status_code == 409 and r.json()["detail"] == "That username is taken."
    assert patch(client, username="grace_h").status_code == 200


def test_keeping_your_own_username_is_fine(client):
    signup(client)
    assert patch(client, username="ada_l").status_code == 200
    assert patch(client, username="ADA_L").status_code == 200


def test_availability_check(client):
    signup(client, "ada@example.com")
    patch(client, username="ada_l")
    client.cookies.clear()
    signup(client, "grace@example.com")
    check = lambda name: client.get("/api/profile/username-available", params={"username": name}).json()
    assert check("grace_h") == {"available": True, "reason": None, "message": None}
    assert check("Ada_L")["reason"] == "taken" and check("Ada_L")["available"] is False
    assert check("no")["reason"] == "invalid" and check("admin")["reason"] == "reserved"
    client.cookies.clear()
    assert client.get("/api/profile/username-available", params={"username": "x_y_z"}).status_code == 401


# ---------------------------------------------------------------- date of birth

def test_date_of_birth_age_limit_is_exact(client):
    signup(client)
    assert patch(client, date_of_birth=years_ago(13, extra_days=-1)).status_code == 422  # turns 13 tomorrow
    assert patch(client, date_of_birth=years_ago(13)).status_code == 200                 # turns 13 today
    assert patch(client, date_of_birth=years_ago(30)).status_code == 200


@pytest.mark.parametrize("value", [(date.today() + timedelta(days=1)).isoformat(), "1850-01-01", years_ago(5)])
def test_impossible_or_too_young_birth_dates_are_rejected(client, value):
    signup(client)
    r = patch(client, date_of_birth=value)
    assert r.status_code == 422
    assert client.get("/api/profile").json()["date_of_birth"] is None


def test_the_age_message_names_the_limit(client):
    signup(client)
    assert "at least 13 years old" in patch(client, date_of_birth=years_ago(10)).json()["detail"]


def test_malformed_dates_are_rejected(client):
    signup(client)
    assert patch(client, date_of_birth="not-a-date").status_code == 422
    assert patch(client, date_of_birth="2001-13-45").status_code == 422


# ---------------------------------------------------------------- the questions

def test_subjects_goal_and_frequency_are_saved_separately(client):
    signup(client)
    assert patch(client, subjects=["engineering", "mathematics"]).status_code == 200
    assert patch(client, goal="exam").status_code == 200
    assert patch(client, study_frequency="few-times-a-week").status_code == 200
    p = client.get("/api/profile").json()
    assert (p["subjects"], p["goal"], p["study_frequency"]) == (["engineering", "mathematics"], "exam", "few-times-a-week")


def test_invalid_answers_are_rejected(client):
    signup(client)
    assert patch(client, subjects=["astrology"]).status_code == 422
    assert patch(client, subjects=["engineering", "law", "biology", "physics", "history", "arts"]).status_code == 422  # six
    assert patch(client, goal="world-domination").status_code == 422
    assert patch(client, study_frequency="hourly").status_code == 422
    assert client.get("/api/profile").json()["subjects"] is None  # nothing half-saved


def test_duplicate_subjects_are_collapsed_and_skipping_is_remembered(client):
    signup(client)
    assert patch(client, subjects=["law", "law", "history"]).json() and client.get("/api/profile").json()["subjects"] == ["law", "history"]
    patch(client, subjects=[], goal="skipped", study_frequency="skipped")
    p = client.get("/api/profile").json()
    assert p["subjects"] == [] and p["goal"] == "skipped" and p["study_frequency"] == "skipped"  # skipped, not "not asked"


def test_a_patch_only_changes_the_fields_it_names(client):
    signup(client)
    patch(client, username="ada_l", date_of_birth=years_ago(25), goal="exam")
    patch(client, study_frequency="daily")
    p = client.get("/api/profile").json()
    assert p["username"] == "ada_l" and p["goal"] == "exam" and p["study_frequency"] == "daily"


# ---------------------------------------------------------------- finishing

def test_onboarding_cannot_finish_without_username_and_birth_date(client):
    signup(client)
    r = patch(client, complete=True)
    assert r.status_code == 422 and "username" in r.json()["detail"]
    patch(client, username="ada_l")
    assert patch(client, complete=True).status_code == 422  # still no birth date
    assert client.get("/api/auth/me").json()["onboarded"] is False


def test_finishing_onboarding(client):
    signup(client)
    r = patch(client, username="ada_l", date_of_birth=years_ago(22), subjects=[], goal="skipped", study_frequency="skipped", complete=True)
    assert r.status_code == 200 and r.json()["onboarded"] is True and r.json()["username"] == "ada_l"
    assert client.get("/api/auth/me").json()["onboarded"] is True
    assert patch(client, complete=True).status_code == 200  # finishing twice is harmless


def test_login_reports_whether_onboarding_is_done(client):
    signup(client)
    client.cookies.clear()
    assert client.post("/api/auth/login", json={"email": "ada@example.com", "password": "analytical1"}).json()["onboarded"] is False
    patch(client, username="ada_l", date_of_birth=years_ago(22), complete=True)
    client.cookies.clear()
    assert client.post("/api/auth/login", json={"email": "ada@example.com", "password": "analytical1"}).json()["onboarded"] is True


# ---------------------------------------------------------------- peer counts (privacy)

def make_users(count, subjects):
    with SessionLocal() as db:
        for i in range(count):
            db.add(User(name=f"U{i}", email=f"u{i}-{len(subjects)}@example.com", password_hash="x", subjects=subjects))
        db.commit()


def test_peer_counts_hide_small_numbers(client):
    signup(client)
    patch(client, subjects=["engineering", "law"])
    make_users(options.MIN_PEER_COUNT - 1, ["engineering"])
    assert client.get("/api/profile/peers").json() == {}  # nine others: too few to show


def test_peer_counts_appear_once_there_are_enough_people(client):
    signup(client)
    patch(client, subjects=["engineering", "law"])
    make_users(options.MIN_PEER_COUNT, ["engineering", "mathematics"])
    make_users(3, ["law"])
    peers = client.get("/api/profile/peers").json()
    assert peers == {"engineering": options.MIN_PEER_COUNT}  # law has only three others, so it is not shown


def test_peer_counts_never_include_yourself_or_similar_ids(client):
    signup(client)
    patch(client, subjects=["languages"])
    make_users(options.MIN_PEER_COUNT, ["computer-science"])  # no overlap
    assert client.get("/api/profile/peers").json() == {}


# ---------------------------------------------------------------- existing accounts

def test_an_existing_database_gets_the_new_columns_and_unique_username_index(tmp_path):
    path = tmp_path / "old.db"
    old = sqlite3.connect(path)
    old.execute("CREATE TABLE users (id INTEGER PRIMARY KEY, name VARCHAR(100), email VARCHAR(254), password_hash VARCHAR(255), created_at DATETIME)")
    old.execute("INSERT INTO users (id, name, email, password_hash) VALUES (1, 'Old', 'old@example.com', 'x')")
    old.execute("INSERT INTO users (id, name, email, password_hash) VALUES (2, 'Older', 'older@example.com', 'x')")
    old.commit()
    old.close()

    engine = create_engine(f"sqlite:///{path}")
    ensure_schema(engine)
    ensure_schema(engine)  # running it again changes nothing

    db = sqlite3.connect(path)
    cols = {r[1] for r in db.execute("PRAGMA table_info(users)")}
    assert {"username", "date_of_birth", "subjects", "goal", "study_frequency", "onboarded_at"} <= cols
    # Existing users have no username yet. Several nulls are allowed, so they can all onboard later.
    assert db.execute("SELECT COUNT(*) FROM users WHERE username IS NULL").fetchone()[0] == 2
    db.execute("UPDATE users SET username='taken' WHERE id=1")
    with pytest.raises(sqlite3.IntegrityError):
        db.execute("UPDATE users SET username='taken' WHERE id=2")  # the unique index is in place
