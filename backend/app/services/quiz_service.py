import random
import re
from typing import Any, Dict, List, Optional, Sequence, Tuple

from sqlalchemy.orm import Session

from app.models.document import Document
from app.models.study import Quiz, QuizAttempt, QuizQuestion
from app.services.generation import ask_json, clean_text, gather_context, valid_page
from app.services.nvidia_client import NvidiaClient
from app.services.summary_service import page_label

TRUE_FALSE = ["True", "False"]

# Models like to write "a) Paris" or "B. Paris". The app labels options itself, and shuffling would scramble the letters.
_OPTION_LABEL = re.compile(r"^\(?[A-Da-d1-4][\).:]\s+")

SHAPE = (
    ' Reply as JSON in exactly this shape: {"questions":[{"type":"mcq","prompt":"...","options":["a","b","c","d"],'
    '"answer":0,"explanation":"...","page":1},{"type":"tf","prompt":"a statement","options":["True","False"],'
    '"answer":1,"explanation":"...","page":2}]}. mcq has exactly 4 distinct options and one correct one; '
    "tf is a statement that is either true or false. answer is the zero-based index of the correct option. "
    "explanation says why in one or two sentences. page is the page number from the [p. N] marker."
)


def _instruction(count: int) -> str:
    tf = max(1, count // 4)
    return (
        f"Write {count} quiz questions that test understanding of the excerpts: {count - tf} multiple choice and "
        f"{tf} true/false, spread across the pages. Make wrong options plausible, and vary which option is correct." + SHAPE
    )


def _unlabel(option: Optional[str]) -> Optional[str]:
    return _OPTION_LABEL.sub("", option).strip() if option else option


def _answer_index(raw: Any, size: int) -> Optional[int]:
    if isinstance(raw, bool):  # a true/false question answered with true or false
        return 0 if raw else 1
    if isinstance(raw, str) and raw.strip().lower() in ("true", "false"):
        return 0 if raw.strip().lower() == "true" else 1
    if isinstance(raw, int) and 0 <= raw < size:
        return raw
    return None


def _validate(data: Any, count: int, page_count: Optional[int], rng: random.Random) -> List[Dict[str, Any]]:
    if not isinstance(data, dict):
        raise ValueError("not an object")
    questions: List[Dict[str, Any]] = []
    seen = set()
    for raw in data.get("questions") or []:
        if not isinstance(raw, dict):
            continue
        prompt = clean_text(raw.get("prompt"), 500)
        if not prompt or prompt.lower() in seen:
            continue
        kind = str(raw.get("type", "")).lower()

        if kind == "tf":
            options = list(TRUE_FALSE)
            answer = _answer_index(raw.get("answer"), 2)
        elif kind == "mcq":
            options = [o for o in (_unlabel(clean_text(x, 250)) for x in raw.get("options") or []) if o]
            if len(options) != 4 or len({o.lower() for o in options}) != 4:
                continue
            answer = _answer_index(raw.get("answer"), 4)
            if answer is not None:
                # Models favour the first option; shuffle so the position gives nothing away.
                correct = options[answer]
                rng.shuffle(options)
                answer = options.index(correct)
        else:
            continue
        if answer is None:
            continue

        seen.add(prompt.lower())
        questions.append(
            {
                "kind": kind,
                "prompt": prompt,
                "options": options,
                "answer": answer,
                "explanation": clean_text(raw.get("explanation"), 600) or "",
                "page": valid_page(raw.get("page"), page_count),
            }
        )
    if len(questions) < max(3, count // 2):
        raise ValueError(f"only {len(questions)} usable questions")
    return questions[:count]


def generate_quiz(
    db: Session,
    user_id: int,
    doc: Document,
    client: NvidiaClient,
    count: int = 10,
    page_start: Optional[int] = None,
    page_end: Optional[int] = None,
    rng: Optional[random.Random] = None,
) -> Quiz:
    rng = rng or random.Random()
    context, _ = gather_context(db, doc.id, page_start, page_end)
    questions = ask_json(client, _instruction(count), context, lambda d: _validate(d, count, doc.page_count, rng))

    quiz = Quiz(
        user_id=user_id,
        document_id=doc.id,
        title=f"Quiz: {doc.title}{page_label(page_start, page_end)}"[:250],
        page_start=page_start,
        page_end=page_end,
    )
    db.add(quiz)
    db.flush()
    for position, q in enumerate(questions):
        db.add(QuizQuestion(quiz_id=quiz.id, position=position, **q))
    db.commit()
    db.refresh(quiz)
    return quiz


class InvalidAnswers(ValueError):
    pass


def grade(questions: Sequence[QuizQuestion], answers: Sequence[Optional[int]]) -> Tuple[int, List[Dict[str, Any]]]:
    """Score an attempt. `answers[i]` is the chosen option index for question i, or None if skipped."""
    if len(answers) != len(questions):
        raise InvalidAnswers(f"Expected {len(questions)} answers, got {len(answers)}.")
    results: List[Dict[str, Any]] = []
    score = 0
    for question, chosen in zip(questions, answers):
        if chosen is not None and not 0 <= chosen < len(question.options):
            raise InvalidAnswers("An answer is not one of the options.")
        correct = chosen == question.answer
        score += correct
        results.append(
            {
                "question_id": question.id,
                "prompt": question.prompt,
                "options": question.options,
                "chosen": chosen,
                "correct": question.answer,
                "is_correct": correct,
                "explanation": question.explanation,
                "page": question.page,
            }
        )
    return score, results


def save_attempt(db: Session, user_id: int, quiz: Quiz, answers: Sequence[Optional[int]], score: int) -> QuizAttempt:
    attempt = QuizAttempt(quiz_id=quiz.id, user_id=user_id, score=score, total=len(answers), answers=list(answers))
    db.add(attempt)
    db.commit()
    db.refresh(attempt)
    return attempt
