"""Create tables and add columns introduced after a database was first created.

This is a stop-gap so existing databases keep working as the model grows. When schema changes
get more involved than "add a nullable column or index", move to Alembic migrations.
"""
from typing import Dict, List

from sqlalchemy import JSON, Column, Date, DateTime, Engine, Integer, String, inspect, text

from app.core.database import Base

# table -> nullable columns that were added after the table first existed. Types are compiled for
# whichever database is in use, so the same list works on SQLite and Postgres.
ADDED_COLUMNS: Dict[str, List[Column]] = {
    "documents": [
        Column("status_detail", String(300)),
        Column("progress_done", Integer),
        Column("progress_total", Integer),
        Column("folder_id", Integer),
    ],
    "users": [
        Column("username", String(30)),
        Column("date_of_birth", Date),
        Column("subjects", JSON),
        Column("goal", String(40)),
        Column("study_frequency", String(40)),
        Column("onboarded_at", DateTime(timezone=True)),
    ],
}

# Same names SQLAlchemy gives indexes on a fresh database, so both paths end up identical.
ADDED_UNIQUE_INDEXES = [("ix_users_username", "users", "username")]


def ensure_schema(engine: Engine) -> None:
    Base.metadata.create_all(engine)
    inspector = inspect(engine)
    with engine.begin() as connection:
        for table, columns in ADDED_COLUMNS.items():
            existing = {c["name"] for c in inspector.get_columns(table)}
            for column in columns:
                if column.name not in existing:  # names and types above are constants, never user input
                    sql_type = column.type.compile(dialect=engine.dialect)
                    connection.execute(text(f"ALTER TABLE {table} ADD COLUMN {column.name} {sql_type}"))
        for name, table, column_name in ADDED_UNIQUE_INDEXES:
            connection.execute(text(f"CREATE UNIQUE INDEX IF NOT EXISTS {name} ON {table} ({column_name})"))
