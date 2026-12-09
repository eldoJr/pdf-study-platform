import os
from contextlib import asynccontextmanager

from fastapi import FastAPI

from app import models  # noqa: F401  (registers tables on Base.metadata)
from app.api import auth, chat, challenges, documents, flashcards, folders, overview, practice_tests, profile, quizzes, summaries, worked_answers
from sqlalchemy import update

from app.core.database import SessionLocal, engine
from app.core.schema import ensure_schema
from app.models.document import Document
from app.services.embedding_service import FAILED, PROCESSING


@asynccontextmanager
async def lifespan(_: FastAPI):
    # Fine for now; switch to Alembic migrations before the schema starts changing.
    ensure_schema(engine)
    # Background tasks do not survive a restart, so anything still "processing" is stuck: let users retry it.
    # Skipped on Vercel: instances start and stop all the time, and another one may be mid-task.
    if not os.environ.get("VERCEL"):
        with SessionLocal() as db:
            db.execute(update(Document).where(Document.status == PROCESSING).values(status=FAILED))
            db.commit()
    yield


app = FastAPI(title="Lumina API", lifespan=lifespan)
app.include_router(auth.router)
app.include_router(documents.router)
app.include_router(folders.router)
app.include_router(chat.router)
app.include_router(summaries.router)
app.include_router(challenges.router)
app.include_router(flashcards.router)
app.include_router(quizzes.router)
app.include_router(practice_tests.router)
app.include_router(worked_answers.router)
app.include_router(overview.router)
app.include_router(profile.router)


@app.get("/health")
def health():
    return {"status": "ok"}
