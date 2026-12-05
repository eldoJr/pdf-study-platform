"""Practice test history, Match results, worked answers and the document file endpoint."""

import pytest
from test_study_material import cards, make_quiz, ready_document, reply, signup

from app.core.database import SessionLocal
from app.models.worked_answers import WorkedBook
from app.services import storage


def flashcard_set(client, fake, doc, n=6):
    reply(fake, cards(n))
    r = client.post(f"/api/documents/{doc}/flashcard-sets", json={"count": 10})
    assert r.status_code == 201, r.text
    return r.json()["id"]


def record(source_ids, source="docs", **extra):
    body = {
        "source": source,
        "ids": source_ids,
        "title": "Notes Practice Test",
        "titles": ["Notes"],
        "settings": {"questions": 4, "minutes": 10, "formats": ["mcq", "written"]},
        "questions": 4,
        "score": 3,
        "seconds": 120,
    }
    body.update(extra)
    return body


def as_other_user(client):
    client.post("/api/auth/logout")
    signup(client, email="eve@example.com")


# ---------------------------------------------------------------- practice tests


def test_practice_test_is_saved_listed_corrected_and_deleted(client, fake_nvidia):
    signup(client)
    quiz = make_quiz(client, fake_nvidia, ready_document(client))
    r = client.post("/api/practice-tests", json=record([quiz["id"]], percent=1, taken_at="2099-01-01T00:00:00Z"))
    assert r.status_code == 201, r.text
    saved = r.json()
    assert saved["percent"] == 75  # worked out by the server, not taken from the client
    assert saved["taken_at"].startswith("20") and not saved["taken_at"].startswith("2099")  # server time
    assert saved["taken_at"].endswith(("Z", "+00:00"))

    listed = client.get("/api/practice-tests").json()
    assert [t["id"] for t in listed] == [saved["id"]]

    r = client.patch(f"/api/practice-tests/{saved['id']}", json={"score": 4})
    assert r.status_code == 200 and r.json()["percent"] == 100
    assert client.patch(f"/api/practice-tests/{saved['id']}", json={"score": 5}).status_code == 422

    assert client.delete(f"/api/practice-tests/{saved['id']}").status_code == 204
    assert client.get("/api/practice-tests").json() == []


@pytest.mark.parametrize(
    "change",
    [
        {"source": "files"},
        {"ids": []},
        {"ids": [0]},
        {"title": ""},
        {"title": "x" * 301},
        {"questions": 0},
        {"score": 5},
        {"seconds": -1},
        {"settings": {"questions": 4, "minutes": 10, "formats": ["essay"]}},
        {"settings": {"questions": 4, "minutes": 10, "formats": []}},
        {"settings": {"questions": 4, "minutes": -1, "formats": ["mcq"]}},
    ],
)
def test_practice_test_input_is_validated(client, fake_nvidia, change):
    signup(client)
    quiz = make_quiz(client, fake_nvidia, ready_document(client))
    assert client.post("/api/practice-tests", json=record([quiz["id"]], **change)).status_code == 422


def test_practice_tests_only_point_at_your_own_material_and_stay_private(client, fake_nvidia):
    signup(client)
    doc = ready_document(client)
    quiz = make_quiz(client, fake_nvidia, doc)
    set_id = flashcard_set(client, fake_nvidia, doc)
    assert client.post("/api/practice-tests", json=record([set_id], source="sets")).status_code == 201
    mine = client.post("/api/practice-tests", json=record([quiz["id"]])).json()

    as_other_user(client)
    assert client.post("/api/practice-tests", json=record([quiz["id"]])).status_code == 404
    assert client.post("/api/practice-tests", json=record([set_id], source="sets")).status_code == 404
    assert client.get("/api/practice-tests").json() == []
    assert client.patch(f"/api/practice-tests/{mine['id']}", json={"score": 0}).status_code == 404
    assert client.delete(f"/api/practice-tests/{mine['id']}").status_code == 404


def test_practice_test_list_limit_is_bounded(client):
    signup(client)
    assert client.get("/api/practice-tests?limit=-1").status_code == 422
    assert client.get("/api/practice-tests?limit=31").status_code == 422
    assert client.get("/api/practice-tests?limit=1").status_code == 200


def test_practice_tests_need_a_session(client):
    assert client.get("/api/practice-tests").status_code == 401


# ---------------------------------------------------------------- match results


def test_match_best_time_is_the_fastest_round(client, fake_nvidia):
    signup(client)
    set_id = flashcard_set(client, fake_nvidia, ready_document(client))
    assert client.get(f"/api/flashcard-sets/{set_id}/match-results/best").json() == {"best_ms": None}
    for ms in (9000, 4200, 7000):
        assert client.post(f"/api/flashcard-sets/{set_id}/match-results", json={"elapsed_ms": ms, "misses": 1}).status_code == 201
    assert client.get(f"/api/flashcard-sets/{set_id}/match-results/best").json() == {"best_ms": 4200}

    for bad in ({"elapsed_ms": 0, "misses": 0}, {"elapsed_ms": -5, "misses": 0}, {"elapsed_ms": 10**12, "misses": 0}, {"elapsed_ms": 100, "misses": -1}):
        assert client.post(f"/api/flashcard-sets/{set_id}/match-results", json=bad).status_code == 422

    as_other_user(client)
    assert client.get(f"/api/flashcard-sets/{set_id}/match-results/best").status_code == 404
    assert client.post(f"/api/flashcard-sets/{set_id}/match-results", json={"elapsed_ms": 1, "misses": 0}).status_code == 404


def test_speed_run_and_blitz_keep_the_highest_score_and_streak(client, fake_nvidia):
    signup(client)
    set_id = flashcard_set(client, fake_nvidia, ready_document(client))
    base = f"/api/flashcard-sets/{set_id}/challenges"
    assert client.get(f"{base}/speed/best").json() == {"rounds": 0, "best_score": None, "best_streak": None, "best_ms": None, "best_moves": None}
    for score, streak in ((7, 3), (12, 5), (9, 9)):
        assert client.post(f"{base}/speed/results", json={"score": score, "streak": streak, "moves": 15, "elapsed_ms": 60000}).status_code == 201
    best = client.get(f"{base}/speed/best").json()
    assert (best["rounds"], best["best_score"], best["best_streak"]) == (3, 12, 9)
    # A streak can never be longer than the score.
    assert client.post(f"{base}/blitz/results", json={"score": 2, "streak": 50, "elapsed_ms": 45000}).json()["streak"] == 2
    assert client.get(f"{base}/blitz/best").json()["best_score"] == 2
    assert client.get(f"{base}/speed/best").json()["rounds"] == 3  # games are kept apart


def test_memory_best_is_the_fastest_board_then_fewest_flips(client, fake_nvidia):
    signup(client)
    set_id = flashcard_set(client, fake_nvidia, ready_document(client))
    base = f"/api/flashcard-sets/{set_id}/challenges/memory"
    for ms, moves in ((40000, 20), (30000, 26), (30000, 18)):
        client.post(f"{base}/results", json={"score": 6, "moves": moves, "elapsed_ms": ms})
    best = client.get(f"{base}/best").json()
    assert (best["best_ms"], best["best_moves"], best["best_streak"]) == (30000, 18, None)


def test_challenge_results_are_validated_and_private(client, fake_nvidia):
    signup(client)
    set_id = flashcard_set(client, fake_nvidia, ready_document(client))
    base = f"/api/flashcard-sets/{set_id}/challenges"
    assert client.post(f"{base}/chess/results", json={"score": 1, "elapsed_ms": 10}).status_code == 422
    for bad in ({"score": -1, "elapsed_ms": 10}, {"score": 1, "elapsed_ms": 0}, {"score": 1, "elapsed_ms": 10**12}):
        assert client.post(f"{base}/speed/results", json=bad).status_code == 422
    as_other_user(client)
    assert client.post(f"{base}/speed/results", json={"score": 1, "elapsed_ms": 10}).status_code == 404
    assert client.get(f"{base}/speed/best").status_code == 404


# ---------------------------------------------------------------- worked answers


def chapter(exercise_id="1.3-1"):
    return [{"number": 1, "title": "ODEs", "sections": [{"number": "1.3", "title": "Separable", "exercises": [
        {"id": exercise_id, "number": 1, "problem": "Solve y' = y.", "steps": [{"title": "Separate", "text": "Divide by y."}], "result": "y = Ce^x", "verified": False},
    ]}]}]


def add_book(slug, subject="Engineering"):
    with SessionLocal() as db:
        db.add(WorkedBook(slug=slug, subject=subject, title=slug.title(), edition="1st Edition", authors="A. Author", isbn=None, more_isbns=0, solutions_count=1, chapters=chapter()))
        db.commit()


def test_worked_answers_catalog_book_and_exercise(client):
    assert client.get("/api/worked-answers/catalog").json() == []
    add_book("book-a")
    catalog = client.get("/api/worked-answers/catalog").json()
    assert [b["slug"] for b in catalog] == ["book-a"] and "chapters" not in catalog[0]
    assert client.get("/api/worked-answers/books/book-a").json()["chapters"][0]["title"] == "ODEs"
    assert client.get("/api/worked-answers/books/book-a/exercises/1.3-1").json()["result"] == "y = Ce^x"
    assert client.get("/api/worked-answers/books/nope").status_code == 404
    assert client.get("/api/worked-answers/books/book-a/exercises/9.9-9").status_code == 404
    assert "Chemistry" in client.get("/api/worked-answers/subjects").json()


def test_votes_are_per_book_and_can_be_changed(client):
    add_book("book-a")
    add_book("book-b")
    url = "/api/worked-answers/books/{}/exercises/1.3-1/feedback"
    assert client.post(url.format("book-a"), json={"helpful": True}).status_code == 401
    signup(client)
    assert client.post(url.format("book-a"), json={"helpful": True}).status_code == 200
    assert client.post(url.format("book-b"), json={"helpful": False}).status_code == 200  # same exercise id, other book
    assert client.get("/api/worked-answers/books/book-a/feedback").json() == {"1.3-1": True}
    assert client.get("/api/worked-answers/books/book-b/feedback").json() == {"1.3-1": False}
    assert client.post(url.format("book-a"), json={"helpful": False}).status_code == 200
    assert client.get("/api/worked-answers/books/book-a/feedback").json() == {"1.3-1": False}
    assert client.post("/api/worked-answers/books/book-a/exercises/9.9-9/feedback", json={"helpful": True}).status_code == 404


# ---------------------------------------------------------------- document file


def test_document_file_is_private_and_a_missing_file_is_a_404(client, fake_nvidia):
    signup(client)
    doc = ready_document(client)
    r = client.get(f"/api/documents/{doc}/file")
    assert r.status_code == 200 and r.headers["content-type"] == "application/pdf"

    with SessionLocal() as db:
        from app.models.document import Document

        stored = db.get(Document, doc).stored_path
    storage.absolute_path(stored).unlink()
    assert client.get(f"/api/documents/{doc}/file").status_code == 404

    as_other_user(client)
    assert client.get(f"/api/documents/{doc}/file").status_code == 404


def test_deleting_the_account_removes_practice_tests_and_match_results(client, fake_nvidia):
    from sqlalchemy import func, select

    from app.models.study import MatchResult, PracticeTestRecord

    signup(client)
    doc = ready_document(client)
    quiz = make_quiz(client, fake_nvidia, doc)
    set_id = flashcard_set(client, fake_nvidia, doc)
    client.post("/api/practice-tests", json=record([quiz["id"]]))
    client.post(f"/api/flashcard-sets/{set_id}/match-results", json={"elapsed_ms": 3000, "misses": 0})
    r = client.post("/api/auth/delete-account", json={"password": "analytical1"})
    assert r.status_code in (200, 204), r.text
    with SessionLocal() as db:
        assert db.scalar(select(func.count()).select_from(PracticeTestRecord)) == 0
        assert db.scalar(select(func.count()).select_from(MatchResult)) == 0
