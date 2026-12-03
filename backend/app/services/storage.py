"""Local file storage for uploaded PDFs. Swap this module for S3 or similar later."""
import uuid
from pathlib import Path

from app.core.config import get_settings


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
    path = absolute_path(relative)
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(data)


def delete(relative: str) -> None:
    absolute_path(relative).unlink(missing_ok=True)
