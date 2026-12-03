from contextlib import asynccontextmanager

from fastapi import FastAPI

from app import models  # noqa: F401  (registers tables on Base.metadata)
from app.api import auth, documents
from app.core.database import Base, engine


@asynccontextmanager
async def lifespan(_: FastAPI):
    # Fine for now; switch to Alembic migrations before the schema starts changing.
    Base.metadata.create_all(engine)
    yield


app = FastAPI(title="Lumina API", lifespan=lifespan)
app.include_router(auth.router)
app.include_router(documents.router)


@app.get("/health")
def health():
    return {"status": "ok"}
