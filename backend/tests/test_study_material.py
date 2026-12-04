import json
import random

import pytest
from fakes import make_text_pdf
from sqlalchemy import func, select

from app.core.config import get_settings
from app.core.database import SessionLocal
from app.models.study import Flashcard, FlashcardSet, Quiz, QuizQuestion, Summary
from app.services.generation import gather_context
from app.services.quiz_service import _validate as validate_quiz

PAGES = [f"Page {k} explains topic{k}: subject{k} is defined as detail{k} and is used for purpose{k} in practice." for k in range(1, 7)]


def signup(client, email="ada@example.com"):
    assert client.post("/api/auth/signup", json={"name": "Ada", "email": email, "password": "analytical1"}).status_code == 201


def ready_document(client, pages=None, name="Notes.pdf"):
    r = client.post("/api/documents", files={"file": (name, make_text_pdf(pages or PAGES), "application/pdf")})
    doc = client.get(f"/api/documents/{r.json()['id']}").json()
    assert doc["status"] == "ready"
    return doc["id"]


@pytest.fixture()
def doc(client, fake_nvidia):
    signup(client)
    return ready_document(client)


def reply(fake, payload):
    fake.chat_replies = [json.dumps(payload)]


# ---------------------------------------------------------------- summaries

SUMMARY = {
    "overview": "These notes define six topics and what each is used for.",
    "sections": [
        {"heading": "Early topics", "points": ["Topic 1 is defined.", "Topic 2 is used in practice."], "pages": [1, 2, 99]},
        {"heading": "Later topics", "points": ["Topic 5 and 6 build on the earlier ones."], "pages": [5, 6]},
    ],
    "key_terms": [{"term": "subject1", "definition": "defined as detail1"}, {"term": "", "definition": "dropped"}],
}


def test_create_summary(client, fake_nvidia, doc):
    reply(fake_nvidia, SUMMARY)
    r = client.post(f"/api/documents/{doc}/summaries", json={"length": "detailed"})
    assert r.status_code == 201
    body = r.json()
    assert body["title"] == "Summary of Notes" and body["length"] == "detailed" and body["document_title"] == "Notes"
    assert body["content"]["sections"][0]["pages"] == [1, 2]  # the invented page 99 is dropped
    assert body["content"]["key_terms"] == [{"term": "subject1", "definition": "defined as detail1"}]
    assert fake_nvidia.json_modes[-1] is True
    prompt = fake_nvidia.chat_messages[-1][-1]["content"]
    assert "<excerpts>" in prompt and "[p. 1]" in prompt and "[p. 6]" in prompt


def test_summary_of_a_page_range_only_reads_those_pages(client, fake_nvidia, doc):
    reply(fake_nvidia, SUMMARY)
    r = client.post(f"/api/documents/{doc}/summaries", json={"length": "short", "page_start": 2, "page_end": 3})
    assert r.status_code == 201 and r.json()["title"] == "Summary of Notes (pages 2-3)"
    prompt = fake_nvidia.chat_messages[-1][-1]["content"]
    assert "[p. 2]" in prompt and "[p. 3]" in prompt and "[p. 1]" not in prompt and "[p. 4]" not in prompt


@pytest.mark.parametrize(
    "body",
    [{"length": "huge"}, {"page_start": 4, "page_end": 2}, {"page_start": 0}, {"page_start": 99}, {"page_end": 99}],
)
def test_summary_rejects_bad_options(client, fake_nvidia, doc, body):
    reply(fake_nvidia, SUMMARY)
    assert client.post(f"/api/documents/{doc}/summaries", json=body).status_code == 422
    assert fake_nvidia.chat_messages == []  # nothing was spent


def test_summary_list_get_delete_and_privacy(client, fake_nvidia, doc):
    reply(fake_nvidia, SUMMARY)
    sid = client.post(f"/api/documents/{doc}/summaries", json={}).json()["id"]
    listing = client.get("/api/summaries").json()
    assert [s["id"] for s in listing] == [sid] and listing[0]["overview"].startswith("These notes")
    assert client.get(f"/api/summaries/{sid}").json()["content"]["overview"]

    client.cookies.clear()
    assert client.get("/api/summaries").status_code == 401
    signup(client, "grace@example.com")
    assert client.get("/api/summaries").json() == []
    assert client.get(f"/api/summaries/{sid}").status_code == 404
    assert client.delete(f"/api/summaries/{sid}").status_code == 404

    client.cookies.clear()
    client.post("/api/auth/login", json={"email": "ada@example.com", "password": "analytical1"})
    assert client.delete(f"/api/summaries/{sid}").status_code == 204
    assert client.get("/api/summaries").json() == []


def test_a_bad_first_reply_is_retried_once(client, fake_nvidia, doc):
    fake_nvidia.chat_replies = ["Sure! Here is your summary:", json.dumps(SUMMARY)]
    assert client.post(f"/api/documents/{doc}/summaries", json={}).status_code == 201
    assert len(fake_nvidia.chat_messages) == 2


def test_two_bad_replies_give_a_friendly_502(client, fake_nvidia, doc):
    fake_nvidia.chat_replies = ['{"overview": "", "sections": []}']
    r = client.post(f"/api/documents/{doc}/summaries", json={})
    assert r.status_code == 502 and "try again" in r.json()["detail"].lower()
    assert client.get("/api/summaries").json() == []  # nothing half-saved


def test_ai_outage_is_a_502_and_documents_not_ready_a_409(client, fake_nvidia, doc):
    fake_nvidia.fail_chat = True
    r = client.post(f"/api/documents/{doc}/summaries", json={})
    assert r.status_code == 502 and "unavailable" in r.json()["detail"]

    fake_nvidia.fail_chat = False
    fake_nvidia.fail_embed = True
    r = client.post("/api/documents", files={"file": ("Other.pdf", make_text_pdf(PAGES), "application/pdf")})
    assert client.post(f"/api/documents/{r.json()['id']}/summaries", json={}).status_code == 409


def test_study_endpoints_say_503_without_an_api_key(client):
    signup(client)
    r = client.post("/api/documents", files={"file": ("Notes.pdf", make_text_pdf(PAGES), "application/pdf")})
    for path in ("summaries", "flashcard-sets", "quizzes"):
        assert client.post(f"/api/documents/{r.json()['id']}/{path}", json={}).status_code == 503


def test_large_documents_are_sampled_evenly_within_the_budget(client, fake_nvidia, monkeypatch):
    monkeypatch.setattr(get_settings(), "generation_context_chars", 600)
    signup(client)
    pages = [f"Section {k} describes idea{k} thoroughly, with several supporting sentences to fill space." for k in range(1, 31)]
    doc_id = ready_document(client, pages)
    with SessionLocal() as db:
        context, used = gather_context(db, doc_id)
    assert len(context) < 1500 and used[0] == 1 and used[-1] == 30 and 3 <= len(used) < 30


# ---------------------------------------------------------------- flashcards

def cards(n, extra=()):
    return {"cards": [{"front": f"Term {i}", "back": f"Definition {i}", "page": (i % 6) + 1} for i in range(n)] + list(extra)}


def test_create_flashcards_cleans_what_the_model_returns(client, fake_nvidia, doc):
    messy = cards(
        10,
        extra=[
            {"front": "term 1", "back": "duplicate of Term 1 ignoring case", "page": 1},
            {"front": "No answer", "back": "", "page": 1},
            {"front": "Wild page", "back": "page does not exist", "page": 250},
            "not even an object",
        ],
    )
    reply(fake_nvidia, messy)
    r = client.post(f"/api/documents/{doc}/flashcard-sets", json={"count": 8})
    assert r.status_code == 201
    body = r.json()
    assert body["total"] == 8 and body["known"] == 0 and len(body["cards"]) == 8
    assert body["title"] == "Flashcards: Notes"
    assert {c["front"] for c in body["cards"]} <= {f"Term {i}" for i in range(10)}


def test_invalid_pages_are_cleared_not_kept(client, fake_nvidia, doc):
    payload = cards(5, extra=[{"front": "Wild", "back": "x", "page": 250}])
    reply(fake_nvidia, payload)
    body = client.post(f"/api/documents/{doc}/flashcard-sets", json={"count": 6}).json()
    wild = [c for c in body["cards"] if c["front"] == "Wild"]
    assert wild and wild[0]["page"] is None


def test_too_few_usable_cards_fails_after_a_retry(client, fake_nvidia, doc):
    reply(fake_nvidia, cards(2))
    r = client.post(f"/api/documents/{doc}/flashcard-sets", json={"count": 10})
    assert r.status_code == 502 and len(fake_nvidia.chat_messages) == 2
    assert client.get("/api/flashcard-sets").json() == []


def test_card_count_is_bounded(client, fake_nvidia, doc):
    assert client.post(f"/api/documents/{doc}/flashcard-sets", json={"count": 4}).status_code == 422
    assert client.post(f"/api/documents/{doc}/flashcard-sets", json={"count": 31}).status_code == 422


def test_progress_is_saved_and_can_be_reset(client, fake_nvidia, doc):
    reply(fake_nvidia, cards(6))
    created = client.post(f"/api/documents/{doc}/flashcard-sets", json={"count": 6}).json()
    sid, first, second = created["id"], created["cards"][0]["id"], created["cards"][1]["id"]

    assert client.patch(f"/api/flashcards/{first}", json={"known": True}).json()["known"] is True
    client.patch(f"/api/flashcards/{second}", json={"known": True})
    listing = client.get("/api/flashcard-sets").json()
    assert listing[0]["total"] == 6 and listing[0]["known"] == 2
    assert [c["known"] for c in client.get(f"/api/flashcard-sets/{sid}").json()["cards"]][:3] == [True, True, False]

    client.patch(f"/api/flashcards/{first}", json={"known": False})
    assert client.get("/api/flashcard-sets").json()[0]["known"] == 1

    assert client.post(f"/api/flashcard-sets/{sid}/reset").json()["known"] == 0


def test_flashcards_are_private_and_deletable(client, fake_nvidia, doc):
    reply(fake_nvidia, cards(6))
    created = client.post(f"/api/documents/{doc}/flashcard-sets", json={"count": 6}).json()
    sid, card = created["id"], created["cards"][0]["id"]

    client.cookies.clear()
    signup(client, "grace@example.com")
    assert client.get("/api/flashcard-sets").json() == []
    assert client.get(f"/api/flashcard-sets/{sid}").status_code == 404
    assert client.patch(f"/api/flashcards/{card}", json={"known": True}).status_code == 404
    assert client.post(f"/api/flashcard-sets/{sid}/reset").status_code == 404
    assert client.delete(f"/api/flashcard-sets/{sid}").status_code == 404

    client.cookies.clear()
    client.post("/api/auth/login", json={"email": "ada@example.com", "password": "analytical1"})
    assert client.delete(f"/api/flashcard-sets/{sid}").status_code == 204
    with SessionLocal() as db:
        assert db.scalar(select(func.count()).select_from(Flashcard)) == 0


# ---------------------------------------------------------------- quizzes

def mcq(i, answer=0):
    return {
        "type": "mcq", "prompt": f"Question {i}?",
        "options": [f"right{i}" if k == answer else f"wrong{i}-{k}" for k in range(4)],
        "answer": answer, "explanation": f"Because of topic{i}.", "page": (i % 6) + 1,
    }


def tf(i, answer=1):
    return {"type": "tf", "prompt": f"Statement {i} is true.", "options": ["True", "False"], "answer": answer, "explanation": "See notes.", "page": 1}


def quiz_payload(n_mcq=8, n_tf=2):
    return {"questions": [mcq(i) for i in range(n_mcq)] + [tf(100 + i) for i in range(n_tf)]}


def make_quiz(client, fake, doc, payload=None, count=10):
    reply(fake, payload or quiz_payload())
    r = client.post(f"/api/documents/{doc}/quizzes", json={"count": count})
    assert r.status_code == 201, r.text
    return r.json()


def test_a_quiz_never_reveals_its_answers_before_it_is_taken(client, fake_nvidia, doc):
    quiz = make_quiz(client, fake_nvidia, doc)
    assert quiz["question_count"] == 10 and quiz["attempts"] == 0 and quiz["best_percent"] is None
    assert all(set(q) == {"id", "kind", "prompt", "options"} for q in quiz["questions"])
    assert "answer" not in json.dumps(client.get(f"/api/quizzes/{quiz['id']}").json()["questions"])


def test_correct_answers_follow_their_option_when_options_are_shuffled(client, fake_nvidia, doc):
    quiz = make_quiz(client, fake_nvidia, doc)
    attempt = client.post(f"/api/quizzes/{quiz['id']}/attempts", json={"answers": [None] * 10}).json()
    for result in attempt["results"]:
        text = result["options"][result["correct"]]
        if result["prompt"].startswith("Question"):
            assert text == f"right{result['prompt'][9:-1]}"  # still the option that was right in the model's reply
        else:
            assert text == "False"


def test_letter_labels_on_options_are_removed():
    labelled = {**mcq(1), "options": ["a) Alpha", "B. Beta", "(c) Gamma", "4) Delta"]}
    questions = validate_quiz({"questions": [labelled] * 1 + [mcq(i) for i in range(2, 8)]}, 7, 6, random.Random(1))
    assert sorted(questions[0]["options"]) == ["Alpha", "Beta", "Delta", "Gamma"]


def test_shuffling_spreads_the_correct_option_around():
    rng = random.Random(7)
    questions = validate_quiz({"questions": [mcq(i, answer=0) for i in range(40)]}, 40, 6, rng)
    positions = [q["answer"] for q in questions]
    assert set(positions) == {0, 1, 2, 3}  # the model put every answer first; the quiz does not


def test_bad_questions_are_dropped(client, fake_nvidia, doc):
    bad = [
        {**mcq(50), "options": ["only", "three", "options"]},
        {**mcq(51), "answer": 9},
        {**mcq(52), "options": ["same", "same", "x", "y"]},
        {**mcq(53), "type": "essay"},
        {**mcq(54), "prompt": ""},
        {**tf(55), "answer": "maybe"},
    ]
    quiz = make_quiz(client, fake_nvidia, doc, {"questions": [mcq(i) for i in range(8)] + bad}, count=8)
    assert quiz["question_count"] == 8


def test_true_false_answers_given_as_booleans_are_understood(client, fake_nvidia, doc):
    payload = {"questions": [mcq(i) for i in range(6)] + [{**tf(70), "answer": True}, {**tf(71), "answer": "false"}]}
    quiz = make_quiz(client, fake_nvidia, doc, payload, count=8)
    attempt = client.post(f"/api/quizzes/{quiz['id']}/attempts", json={"answers": [None] * 8}).json()
    assert [r["correct"] for r in attempt["results"][-2:]] == [0, 1]


def test_grading_scores_history_and_summary(client, fake_nvidia, doc):
    quiz = make_quiz(client, fake_nvidia, doc, quiz_payload(8, 2))
    qid = quiz["id"]
    probe = client.post(f"/api/quizzes/{qid}/attempts", json={"answers": [None] * 10}).json()
    assert probe["score"] == 0 and probe["total"] == 10 and all(not r["is_correct"] for r in probe["results"])

    perfect = [r["correct"] for r in probe["results"]]
    r = client.post(f"/api/quizzes/{qid}/attempts", json={"answers": perfect})
    assert r.status_code == 201 and r.json()["score"] == 10 and all(x["is_correct"] for x in r.json()["results"])
    assert r.json()["results"][0]["explanation"].startswith("Because of")

    mostly = perfect[:7] + [None, None, None]
    assert client.post(f"/api/quizzes/{qid}/attempts", json={"answers": mostly}).json()["score"] == 7

    detail = client.get(f"/api/quizzes/{qid}").json()
    assert detail["attempts"] == 3 and detail["best_percent"] == 100 and detail["last_percent"] == 70
    assert [h["score"] for h in detail["history"]] == [7, 10, 0]  # newest first
    listing = client.get("/api/quizzes").json()
    assert listing[0]["attempts"] == 3 and listing[0]["question_count"] == 10


def test_attempts_are_validated(client, fake_nvidia, doc):
    quiz = make_quiz(client, fake_nvidia, doc)
    qid = quiz["id"]
    assert client.post(f"/api/quizzes/{qid}/attempts", json={"answers": [0, 1]}).status_code == 422  # wrong length
    assert client.post(f"/api/quizzes/{qid}/attempts", json={"answers": [7] * 10}).status_code == 422  # no such option
    assert client.post(f"/api/quizzes/{qid}/attempts", json={"answers": [-1] * 10}).status_code == 422
    assert client.get(f"/api/quizzes/{qid}").json()["attempts"] == 0  # failed attempts are not recorded


def test_quizzes_are_private(client, fake_nvidia, doc):
    quiz = make_quiz(client, fake_nvidia, doc)
    qid = quiz["id"]
    client.post(f"/api/quizzes/{qid}/attempts", json={"answers": [None] * 10})
    client.cookies.clear()
    signup(client, "grace@example.com")
    assert client.get("/api/quizzes").json() == []
    for call in (
        lambda: client.get(f"/api/quizzes/{qid}"),
        lambda: client.post(f"/api/quizzes/{qid}/attempts", json={"answers": [None] * 10}),
        lambda: client.delete(f"/api/quizzes/{qid}"),
    ):
        assert call().status_code == 404


def test_deleting_a_quiz_deletes_its_questions_and_attempts(client, fake_nvidia, doc):
    quiz = make_quiz(client, fake_nvidia, doc)
    client.post(f"/api/quizzes/{quiz['id']}/attempts", json={"answers": [None] * 10})
    assert client.delete(f"/api/quizzes/{quiz['id']}").status_code == 204
    with SessionLocal() as db:
        assert db.scalar(select(func.count()).select_from(QuizQuestion)) == 0
        assert client.get("/api/overview").json()["quiz_attempts"] == 0


# ---------------------------------------------------------------- everything goes with the document

def test_deleting_a_document_removes_all_study_material(client, fake_nvidia, doc):
    reply(fake_nvidia, SUMMARY)
    client.post(f"/api/documents/{doc}/summaries", json={})
    reply(fake_nvidia, cards(6))
    client.post(f"/api/documents/{doc}/flashcard-sets", json={"count": 6})
    make_quiz(client, fake_nvidia, doc)

    assert client.delete(f"/api/documents/{doc}").status_code == 204
    with SessionLocal() as db:
        for model in (Summary, FlashcardSet, Flashcard, Quiz, QuizQuestion):
            assert db.scalar(select(func.count()).select_from(model)) == 0, model.__name__


# ---------------------------------------------------------------- dashboard totals

def test_overview_totals(client, fake_nvidia, doc):
    empty = client.get("/api/overview").json()
    assert empty["summaries"] == empty["quizzes"] == empty["flashcard_sets"] == 0 and empty["average_quiz_percent"] is None
    assert empty["documents"] == 1 and empty["pages"] == 6

    reply(fake_nvidia, SUMMARY)
    client.post(f"/api/documents/{doc}/summaries", json={})
    reply(fake_nvidia, cards(6))
    created = client.post(f"/api/documents/{doc}/flashcard-sets", json={"count": 6}).json()
    client.patch(f"/api/flashcards/{created['cards'][0]['id']}", json={"known": True})
    quiz = make_quiz(client, fake_nvidia, doc, quiz_payload(8, 2))
    probe = client.post(f"/api/quizzes/{quiz['id']}/attempts", json={"answers": [None] * 10}).json()
    client.post(f"/api/quizzes/{quiz['id']}/attempts", json={"answers": [r["correct"] for r in probe["results"]]})

    o = client.get("/api/overview").json()
    assert (o["summaries"], o["flashcard_sets"], o["flashcards_total"], o["flashcards_known"]) == (1, 1, 6, 1)
    assert (o["quizzes"], o["quiz_attempts"], o["average_quiz_percent"]) == (1, 2, 50)  # 0/10 and 10/10


# ---------------------------------------------------------------- account

def login(client, password):
    client.cookies.clear()
    return client.post("/api/auth/login", json={"email": "ada@example.com", "password": password})


def test_update_profile_name(client):
    signup(client)
    r = client.patch("/api/auth/me", json={"name": "  Ada King  "})
    assert r.status_code == 200 and r.json()["name"] == "Ada King"
    assert client.get("/api/auth/me").json()["name"] == "Ada King"
    assert client.patch("/api/auth/me", json={"name": "   "}).status_code == 422
    assert client.patch("/api/auth/me", json={"name": "x" * 101}).status_code == 422


def test_change_password(client):
    signup(client)
    body = {"current_password": "analytical1", "new_password": "engines2024"}
    assert client.post("/api/auth/password", json={**body, "current_password": "wrongpass1"}).status_code == 400
    assert client.post("/api/auth/password", json={**body, "new_password": "short1"}).status_code == 422
    assert client.post("/api/auth/password", json={**body, "new_password": "onlyletters"}).status_code == 422
    assert client.post("/api/auth/password", json=body).status_code == 204
    assert client.get("/api/auth/me").status_code == 200  # still signed in
    assert login(client, "analytical1").status_code == 401
    assert login(client, "engines2024").status_code == 200


def test_account_endpoints_need_a_session(client):
    assert client.patch("/api/auth/me", json={"name": "x"}).status_code == 401
    assert client.post("/api/auth/password", json={"current_password": "a", "new_password": "bbbbbbb1"}).status_code == 401
    assert client.post("/api/auth/delete-account", json={"password": "a"}).status_code == 401


def test_delete_account_removes_everything(client, fake_nvidia, doc):
    from pathlib import Path

    reply(fake_nvidia, SUMMARY)
    client.post(f"/api/documents/{doc}/summaries", json={})
    make_quiz(client, fake_nvidia, doc)
    root = Path(get_settings().storage_dir).resolve()
    assert any(root.rglob("*.pdf"))

    assert client.post("/api/auth/delete-account", json={"password": "wrongpass1"}).status_code == 400
    assert client.get("/api/auth/me").status_code == 200  # a wrong password changes nothing

    r = client.post("/api/auth/delete-account", json={"password": "analytical1"})
    assert r.status_code == 204 and "lumina_session=" in r.headers["set-cookie"].lower()
    assert client.get("/api/auth/me").status_code == 401
    assert login(client, "analytical1").status_code == 401
    assert not any(root.rglob("*.pdf"))
    with SessionLocal() as db:
        for model in (Summary, Quiz, QuizQuestion):
            assert db.scalar(select(func.count()).select_from(model)) == 0


def test_deleting_one_account_leaves_other_users_alone(client, fake_nvidia):
    signup(client, "ada@example.com")
    ready_document(client)
    client.cookies.clear()
    signup(client, "grace@example.com")
    grace_doc = ready_document(client, name="Graces.pdf")

    client.cookies.clear()
    client.post("/api/auth/login", json={"email": "ada@example.com", "password": "analytical1"})
    assert client.post("/api/auth/delete-account", json={"password": "analytical1"}).status_code == 204

    client.cookies.clear()
    client.post("/api/auth/login", json={"email": "grace@example.com", "password": "analytical1"})
    assert client.get(f"/api/documents/{grace_doc}/file").status_code == 200
