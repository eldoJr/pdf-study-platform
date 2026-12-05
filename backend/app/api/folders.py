import re
from datetime import datetime, timezone
from typing import List

from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel, field_validator
from sqlalchemy import func, select, update
from sqlalchemy.orm import Session

from app.api.deps import get_current_user
from app.core.config import Settings, get_settings
from app.core.database import get_db
from app.models.document import Document
from app.models.folder import Folder
from app.models.user import User

router = APIRouter(prefix="/api/folders", tags=["folders"])


class FolderIn(BaseModel):
    name: str

    @field_validator("name")
    @classmethod
    def _clean(cls, v: str) -> str:
        v = re.sub(r"[\x00-\x1f\x7f]", "", v)
        v = re.sub(r"\s+", " ", v).strip()
        if not v:
            raise ValueError("Enter a folder name.")
        if len(v) > 60:
            raise ValueError("Folder names can be up to 60 characters.")
        return v


class FolderOut(BaseModel):
    id: int
    name: str
    document_count: int
    created_at: datetime


def _out(folder: Folder, count: int) -> FolderOut:
    created = folder.created_at if folder.created_at.tzinfo else folder.created_at.replace(tzinfo=timezone.utc)
    return FolderOut(id=folder.id, name=folder.name, document_count=count, created_at=created)


def owned_folder(db: Session, user: User, folder_id: int) -> Folder:
    folder = db.scalar(select(Folder).where(Folder.id == folder_id, Folder.user_id == user.id))
    if folder is None:  # 404, not 403, so other users' folder ids are not revealed
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Folder not found.")
    return folder


def _ensure_unique(db: Session, user: User, name: str, ignore_id: int = 0) -> None:
    clash = db.scalar(
        select(Folder.id).where(
            Folder.user_id == user.id, func.lower(Folder.name) == name.lower(), Folder.id != ignore_id
        )
    )
    if clash is not None:
        raise HTTPException(status.HTTP_409_CONFLICT, "You already have a folder with that name.")


def _count(db: Session, folder_id: int) -> int:
    return db.scalar(select(func.count()).select_from(Document).where(Document.folder_id == folder_id)) or 0


@router.get("", response_model=List[FolderOut])
def list_folders(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    counts = dict(
        db.execute(
            select(Document.folder_id, func.count())
            .where(Document.user_id == user.id, Document.folder_id.is_not(None))
            .group_by(Document.folder_id)
        ).all()
    )
    folders = db.scalars(select(Folder).where(Folder.user_id == user.id)).all()
    folders.sort(key=lambda f: f.name.lower())
    return [_out(f, counts.get(f.id, 0)) for f in folders]


@router.post("", response_model=FolderOut, status_code=status.HTTP_201_CREATED)
def create_folder(
    body: FolderIn,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
):
    total = db.scalar(select(func.count()).select_from(Folder).where(Folder.user_id == user.id)) or 0
    if total >= settings.max_folders:
        raise HTTPException(status.HTTP_409_CONFLICT, f"You can have up to {settings.max_folders} folders.")
    _ensure_unique(db, user, body.name)
    folder = Folder(user_id=user.id, name=body.name)
    db.add(folder)
    db.commit()
    return _out(folder, 0)


@router.patch("/{folder_id}", response_model=FolderOut)
def rename_folder(
    folder_id: int, body: FolderIn, user: User = Depends(get_current_user), db: Session = Depends(get_db)
):
    folder = owned_folder(db, user, folder_id)
    _ensure_unique(db, user, body.name, ignore_id=folder.id)
    folder.name = body.name
    db.commit()
    return _out(folder, _count(db, folder.id))


@router.delete("/{folder_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_folder(folder_id: int, user: User = Depends(get_current_user), db: Session = Depends(get_db)) -> None:
    """Deletes the folder only. Its documents stay in the library, unfiled."""
    folder = owned_folder(db, user, folder_id)
    db.execute(update(Document).where(Document.folder_id == folder.id).values(folder_id=None))
    db.delete(folder)
    db.commit()
