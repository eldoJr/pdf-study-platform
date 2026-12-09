import os
from typing import Iterator

from sqlalchemy import create_engine, event
from sqlalchemy.orm import DeclarativeBase, Session, sessionmaker

from app.core.config import get_settings

def _normalise(url: str) -> str:
    """Hosted Postgres gives out postgres:// or postgresql:// URLs. Use the installed psycopg 3 driver."""
    for prefix in ("postgres://", "postgresql://"):
        if url.startswith(prefix):
            return "postgresql+psycopg://" + url[len(prefix):]
    return url


_url = _normalise(get_settings().database_url)
_serverless = bool(os.environ.get("VERCEL"))
engine = create_engine(
    _url,
    # SQLite connections are shared across FastAPI's worker threads.
    connect_args={"check_same_thread": False} if _url.startswith("sqlite") else {},
    pool_pre_ping=True,
    # Each serverless instance holds few connections; keep that small so the database is not exhausted.
    **({"pool_size": 2, "max_overflow": 2, "pool_recycle": 300} if _serverless and not _url.startswith("sqlite") else {}),
)
if _url.startswith("sqlite"):

    @event.listens_for(engine, "connect")
    def _enable_foreign_keys(dbapi_connection, _record):
        dbapi_connection.execute("PRAGMA foreign_keys=ON")


SessionLocal = sessionmaker(bind=engine, autoflush=False, expire_on_commit=False)


class Base(DeclarativeBase):
    pass


def get_db() -> Iterator[Session]:
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()
