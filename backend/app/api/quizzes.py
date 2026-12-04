from datetime import datetime, timezone
from typing import Dict, List, Optional

from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel, Field, field_validator
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.api.deps import get_current_user, get_nvidia
from app.api.study_common import PageRange, ready_document, run_generation
from app.core.database import get_db
from app.models.document import Document
from app.models.study import Quiz, QuizAttempt, QuizQuestion
from app.models.user import User
from app.services import quiz_service
from app.services.nvidia_client import NvidiaClient

router = APIRouter(prefix="/api", tags=["quizzes"])


def _utc(v: datetime) -> datetime:
    return v if v.tzinfo else v.replace(tzinfo=timezone.utc)


class QuizIn(PageRange):
    count: int = Field(default=10, ge=5, le=20)


class QuestionOut(BaseModel):
    """A question as shown while taking the quiz: no answer, no explanation."""

    id: int
    kind: str
    prompt: str
    options: List[str]


class AttemptSummary(BaseModel):
    id: int
    score: int
    total: int
    created_at: datetime

    @field_validator("created_at")
    @classmethod
    def _tz(cls, v: datetime) -> datetime:
        return _utc(v)


class QuizOut(BaseModel):
    id: int
    document_id: int
    document_title: str
    title: str
    page_start: Optional[int]
    page_end: Optional[int]
    question_count: int
    attempts: int
    best_percent: Optional[int]
    last_percent: Optional[int]
    created_at: datetime

    @field_validator("created_at")
    @classmethod
    def _tz(cls, v: datetime) -> datetime:
        return _utc(v)


class QuizDetail(QuizOut):
    questions: List[QuestionOut]
    history: List[AttemptSummary]


class AttemptIn(BaseModel):
    # One entry per question: the chosen option index, or null to skip.
    answers: List[Optional[int]] = Field(max_length=50)


class ResultOut(BaseModel):
    question_id: int
    prompt: str
    options: List[str]
    chosen: Optional[int]
    correct: int
    is_correct: bool
    explanation: str
    page: Optional[int]


class AttemptOut(AttemptSummary):
    results: List[ResultOut]


def _percent(attempt: QuizAttempt) -> int:
    return round(100 * attempt.score / attempt.total) if attempt.total else 0


def _out(quiz: Quiz, title: str, question_count: int, attempts: List[QuizAttempt]) -> QuizOut:
    ordered = sorted(attempts, key=lambda a: (a.created_at, a.id))
    return QuizOut(
        id=quiz.id,
        document_id=quiz.document_id,
        document_title=title,
        title=quiz.title,
        page_start=quiz.page_start,
        page_end=quiz.page_end,
        question_count=question_count,
        attempts=len(ordered),
        best_percent=max((_percent(a) for a in ordered), default=None),
        last_percent=_percent(ordered[-1]) if ordered else None,
        created_at=quiz.created_at,
    )


def _owned(db: Session, user: User, quiz_id: int):
    row = db.execute(
        select(Quiz, Document.title)
        .join(Document, Document.id == Quiz.document_id)
        .where(Quiz.id == quiz_id, Quiz.user_id == user.id)
    ).first()
    if row is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Quiz not found.")
    return row[0], row[1]


def _questions(db: Session, quiz_id: int) -> List[QuizQuestion]:
    return list(db.scalars(select(QuizQuestion).where(QuizQuestion.quiz_id == quiz_id).order_by(QuizQuestion.position)))


def _attempts(db: Session, quiz_id: int, user_id: int) -> List[QuizAttempt]:
    return list(db.scalars(select(QuizAttempt).where(QuizAttempt.quiz_id == quiz_id, QuizAttempt.user_id == user_id)))


def _detail(db: Session, user: User, quiz: Quiz, title: str) -> QuizDetail:
    questions, attempts = _questions(db, quiz.id), _attempts(db, quiz.id, user.id)
    base = _out(quiz, title, len(questions), attempts)
    return QuizDetail(
        **base.model_dump(),
        questions=[QuestionOut(id=q.id, kind=q.kind, prompt=q.prompt, options=q.options) for q in questions],
        history=[AttemptSummary(id=a.id, score=a.score, total=a.total, created_at=a.created_at) for a in sorted(attempts, key=lambda a: (a.created_at, a.id), reverse=True)],
    )


@router.post("/documents/{doc_id}/quizzes", response_model=QuizDetail, status_code=status.HTTP_201_CREATED)
def create_quiz(
    doc_id: int,
    body: QuizIn,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
    client: NvidiaClient = Depends(get_nvidia),
) -> QuizDetail:
    doc = ready_document(db, user, doc_id, body)
    quiz = run_generation(
        lambda: quiz_service.generate_quiz(db, user.id, doc, client, body.count, body.page_start, body.page_end)
    )
    return _detail(db, user, quiz, doc.title)


@router.get("/quizzes", response_model=List[QuizOut])
def list_quizzes(user: User = Depends(get_current_user), db: Session = Depends(get_db)) -> List[QuizOut]:
    rows = db.execute(
        select(Quiz, Document.title)
        .join(Document, Document.id == Quiz.document_id)
        .where(Quiz.user_id == user.id)
        .order_by(Quiz.created_at.desc(), Quiz.id.desc())
    ).all()
    ids = [q.id for q, _ in rows]
    counts: Dict[int, int] = {}
    attempts: Dict[int, List[QuizAttempt]] = {i: [] for i in ids}
    if ids:
        for question in db.scalars(select(QuizQuestion.quiz_id).where(QuizQuestion.quiz_id.in_(ids))):
            counts[question] = counts.get(question, 0) + 1
        for attempt in db.scalars(select(QuizAttempt).where(QuizAttempt.quiz_id.in_(ids), QuizAttempt.user_id == user.id)):
            attempts[attempt.quiz_id].append(attempt)
    return [_out(q, title, counts.get(q.id, 0), attempts[q.id]) for q, title in rows]


@router.get("/quizzes/{quiz_id}", response_model=QuizDetail)
def get_quiz(quiz_id: int, user: User = Depends(get_current_user), db: Session = Depends(get_db)) -> QuizDetail:
    quiz, title = _owned(db, user, quiz_id)
    return _detail(db, user, quiz, title)


@router.post("/quizzes/{quiz_id}/attempts", response_model=AttemptOut, status_code=status.HTTP_201_CREATED)
def submit_attempt(
    quiz_id: int, body: AttemptIn, user: User = Depends(get_current_user), db: Session = Depends(get_db)
) -> AttemptOut:
    quiz, _ = _owned(db, user, quiz_id)
    try:
        score, results = quiz_service.grade(_questions(db, quiz.id), body.answers)
    except quiz_service.InvalidAnswers as e:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, str(e))
    attempt = quiz_service.save_attempt(db, user.id, quiz, body.answers, score)
    return AttemptOut(
        id=attempt.id, score=attempt.score, total=attempt.total, created_at=attempt.created_at,
        results=[ResultOut(**r) for r in results],
    )


@router.delete("/quizzes/{quiz_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_quiz(quiz_id: int, user: User = Depends(get_current_user), db: Session = Depends(get_db)) -> None:
    quiz, _ = _owned(db, user, quiz_id)
    db.delete(quiz)
    db.commit()
