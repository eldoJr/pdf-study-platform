from typing import Iterator

from fastapi import Depends, HTTPException, Request, status
from sqlalchemy.orm import Session

from app.core.config import Settings, get_settings
from app.core.database import get_db
from app.core.security import decode_access_token
from app.models.user import User
from app.services import nvidia_client
from app.services.nvidia_client import NotConfigured, NvidiaClient


def get_current_user(
    request: Request,
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
) -> User:
    unauthorized = HTTPException(status.HTTP_401_UNAUTHORIZED, "Not authenticated.")
    token = request.cookies.get(settings.cookie_name)
    if not token:
        raise unauthorized
    user_id = decode_access_token(token)
    user = db.get(User, user_id) if user_id is not None else None
    if user is None:
        raise unauthorized
    return user


def get_nvidia() -> Iterator[NvidiaClient]:
    try:
        client = nvidia_client.make_client()
    except NotConfigured:
        raise HTTPException(status.HTTP_503_SERVICE_UNAVAILABLE, "AI features are not set up on this server yet.")
    try:
        yield client
    finally:
        client.close()
