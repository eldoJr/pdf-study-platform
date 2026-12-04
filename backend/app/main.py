from contextlib import asynccontextmanager

from fastapi import FastAPI

from app import models  # noqa: F401  (registers tables on Base.metadata)
from app.api import auth, chat, documents
from sqlalchemy import update

from app.core.database import Base, SessionLocal, engine
from app.models.document import Document
from app.services.embedding_service import FAILED, PROCESSING


@asynccontextmanager
async def lifespan(_: FastAPI):
    # Fine for now; switch to Alembic migrations before the schema starts changing.
    Base.metadata.create_all(engine)
    # Background tasks do not survive a restart, so anything still "processing" is stuck: let users retry it.
    with SessionLocal() as db:
        db.execute(update(Document).where(Document.status == PROCESSING).values(status=FAILED))
        db.commit()
    yield


app = FastAPI(title="Lumina API", lifespan=lifespan)
app.include_router(auth.router)
app.include_router(documents.router)
app.include_router(chat.router)


@app.get("/health")
def health():
    return {"status": "ok"}
