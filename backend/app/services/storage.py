"""Storage for uploaded PDFs: local disk by default, or the database (STORAGE_BACKEND=database)."""
import uuid
from pathlib import Path

from app.core.config import get_settings


def _use_database() -> bool:
    return get_settings().storage_backend == "database"


def storage_root() -> Path:
    return Path(get_settings().storage_dir).resolve()


def new_relative_path(user_id: int) -> str:
    # The name is generated here, so user-supplied filenames never touch the filesystem.
    return f"uploads/{user_id}/{uuid.uuid4().hex}.pdf"


def absolute_path(relative: str) -> Path:
    path = (storage_root() / relative).resolve()
    if storage_root() not in path.parents:  # defence in depth against path traversal
        raise ValueError("Path escapes the storage directory.")
    return path


def save(relative: str, data: bytes) -> None:
    if _use_database():
        from app.core.database import SessionLocal
        from app.models.stored_file import StoredFile

        with SessionLocal() as db:
            db.merge(StoredFile(path=relative, data=data))
            db.commit()
        return
    path = absolute_path(relative)
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(data)


def read(relative: str) -> bytes:
    """Raises FileNotFoundError if the file is gone."""
    if _use_database():
        from app.core.database import SessionLocal
        from app.models.stored_file import StoredFile

        with SessionLocal() as db:
            row = db.get(StoredFile, relative)
            if row is None:
                raise FileNotFoundError(relative)
            return row.data
    return absolute_path(relative).read_bytes()


def delete(relative: str) -> None:
    if _use_database():
        from sqlalchemy import delete as sql_delete

        from app.core.database import SessionLocal
        from app.models.stored_file import StoredFile

        with SessionLocal() as db:
            db.execute(sql_delete(StoredFile).where(StoredFile.path == relative))
            db.commit()
        return
    absolute_path(relative).unlink(missing_ok=True)
