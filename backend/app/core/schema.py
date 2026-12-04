"""Create tables and add columns introduced after a database was first created.

This is a stop-gap so existing databases keep working as the model grows. When schema changes
get more involved than "add a nullable column", move to Alembic migrations.
"""
from sqlalchemy import Engine, inspect, text

from app.core.database import Base

# table -> {column: SQL type}. Only nullable columns can be added this way.
ADDED_COLUMNS = {
    "documents": {
        "status_detail": "VARCHAR(300)",
        "progress_done": "INTEGER",
        "progress_total": "INTEGER",
    },
}


def ensure_schema(engine: Engine) -> None:
    Base.metadata.create_all(engine)
    inspector = inspect(engine)
    with engine.begin() as connection:
        for table, columns in ADDED_COLUMNS.items():
            existing = {c["name"] for c in inspector.get_columns(table)}
            for name, sql_type in columns.items():
                if name not in existing:  # names and types above are constants, never user input
                    connection.execute(text(f"ALTER TABLE {table} ADD COLUMN {name} {sql_type}"))
