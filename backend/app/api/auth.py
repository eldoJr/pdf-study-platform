from fastapi import APIRouter, Depends, HTTPException, Response, status
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.api.deps import get_current_user
from app.api.schemas import LoginIn, PasswordChangeIn, PasswordConfirmIn, ProfileIn, SignUpIn, UserOut
from app.core.config import Settings, get_settings
from app.core.database import get_db
from app.core.security import (
    burn_verify,
    create_access_token,
    hash_password,
    needs_rehash,
    verify_password,
)
from app.models.document import Document
from app.models.user import User
from app.services import storage

router = APIRouter(prefix="/api/auth", tags=["auth"])


def _set_session_cookie(response: Response, user: User, settings: Settings) -> None:
    response.set_cookie(
        key=settings.cookie_name,
        value=create_access_token(user.id),
        max_age=settings.access_token_minutes * 60,
        httponly=True,  # not readable from JavaScript
        secure=settings.cookie_secure,
        samesite="lax",  # not sent on cross-site POSTs
        path="/",
    )


@router.post("/signup", response_model=UserOut, status_code=status.HTTP_201_CREATED)
def signup(
    body: SignUpIn,
    response: Response,
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
) -> User:
    user = User(name=body.name, email=body.email, password_hash=hash_password(body.password))
    db.add(user)
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        raise HTTPException(status.HTTP_409_CONFLICT, "An account with this email already exists.")
    _set_session_cookie(response, user, settings)
    return user


@router.post("/login", response_model=UserOut)
def login(
    body: LoginIn,
    response: Response,
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
) -> User:
    invalid = HTTPException(status.HTTP_401_UNAUTHORIZED, "The email or password is incorrect.")
    user = db.scalar(select(User).where(User.email == body.email))
    if user is None:
        burn_verify(body.password)
        raise invalid
    if not verify_password(user.password_hash, body.password):
        raise invalid
    if needs_rehash(user.password_hash):
        user.password_hash = hash_password(body.password)
        db.commit()
    _set_session_cookie(response, user, settings)
    return user


@router.get("/me", response_model=UserOut)
def me(user: User = Depends(get_current_user)) -> User:
    return user


@router.post("/logout", status_code=status.HTTP_204_NO_CONTENT)
def logout(response: Response, settings: Settings = Depends(get_settings)) -> None:
    response.delete_cookie(settings.cookie_name, path="/")


@router.patch("/me", response_model=UserOut)
def update_profile(
    body: ProfileIn, user: User = Depends(get_current_user), db: Session = Depends(get_db)
) -> User:
    user.name = body.name
    db.commit()
    return user


@router.post("/password", status_code=status.HTTP_204_NO_CONTENT)
def change_password(
    body: PasswordChangeIn, user: User = Depends(get_current_user), db: Session = Depends(get_db)
) -> None:
    if not verify_password(user.password_hash, body.current_password):
        # 400, not 401: the session is fine, the typed password is wrong.
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "Your current password is incorrect.")
    user.password_hash = hash_password(body.new_password)
    db.commit()


@router.post("/delete-account", status_code=status.HTTP_204_NO_CONTENT)
def delete_account(
    body: PasswordConfirmIn,
    response: Response,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
) -> None:
    """Permanently remove the account, its documents and everything generated from them."""
    if not verify_password(user.password_hash, body.password):
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "Your password is incorrect.")
    files = list(db.scalars(select(Document.stored_path).where(Document.user_id == user.id)))
    db.delete(user)  # documents, chunks and study material go with it (ON DELETE CASCADE)
    db.commit()
    for relative in files:
        storage.delete(relative)
    response.delete_cookie(settings.cookie_name, path="/")
