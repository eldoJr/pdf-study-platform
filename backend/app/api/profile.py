import re
from datetime import date, datetime, timezone
from typing import Dict, List, Optional

from fastapi import APIRouter, Depends, HTTPException, Query, status
from pydantic import BaseModel, Field, field_validator
from sqlalchemy import String, func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.api.deps import get_current_user
from app.api.schemas import UserOut
from app.core import onboarding_options as options
from app.core.config import Settings, get_settings
from app.core.database import get_db
from app.models.user import User

router = APIRouter(prefix="/api/profile", tags=["profile"])

_USERNAME = re.compile(r"^[a-z0-9_]{3,20}$")
_EARLIEST_BIRTH_YEAR = 1900


def _clean_username(value: str) -> str:
    return value.strip().lower()


def username_problem(db: Session, value: str, user_id: Optional[int]) -> Optional[str]:
    """Why this username cannot be used, or None when it is free. Comparison ignores case."""
    username = _clean_username(value)
    if not _USERNAME.match(username):
        return "invalid"
    if username in options.RESERVED_USERNAMES:
        return "reserved"
    taken = db.scalar(select(User.id).where(User.username == username, User.id != (user_id or 0)))
    return "taken" if taken is not None else None


USERNAME_MESSAGES = {
    "invalid": "Use 3 to 20 letters, numbers or underscores.",
    "reserved": "That username is not available.",
    "taken": "That username is taken.",
}


def _years_between(born: date, today: date) -> int:
    return today.year - born.year - ((today.month, today.day) < (born.month, born.day))


class ProfileOut(BaseModel):
    username: Optional[str]
    date_of_birth: Optional[date]
    subjects: Optional[List[str]]
    goal: Optional[str]
    study_frequency: Optional[str]
    onboarded: bool


class ProfilePatch(BaseModel):
    """Any subset of the profile. Each onboarding step saves its own fields."""

    username: Optional[str] = Field(default=None, max_length=30)
    date_of_birth: Optional[date] = None
    subjects: Optional[List[str]] = Field(default=None, max_length=options.MAX_SUBJECTS)
    goal: Optional[str] = None
    study_frequency: Optional[str] = None
    complete: bool = False

    @field_validator("subjects")
    @classmethod
    def _known_subjects(cls, v: Optional[List[str]]) -> Optional[List[str]]:
        if v is None:
            return v
        unknown = [s for s in v if s not in options.SUBJECT_IDS]
        if unknown:
            raise ValueError("Unknown subject.")
        return list(dict.fromkeys(v))  # drop duplicates, keep order

    @field_validator("goal")
    @classmethod
    def _known_goal(cls, v: Optional[str]) -> Optional[str]:
        if v is not None and v not in options.GOAL_IDS:
            raise ValueError("Unknown goal.")
        return v

    @field_validator("study_frequency")
    @classmethod
    def _known_frequency(cls, v: Optional[str]) -> Optional[str]:
        if v is not None and v not in options.FREQUENCY_IDS:
            raise ValueError("Unknown study frequency.")
        return v


def _out(user: User) -> ProfileOut:
    return ProfileOut(
        username=user.username,
        date_of_birth=user.date_of_birth,
        subjects=user.subjects,
        goal=user.goal,
        study_frequency=user.study_frequency,
        onboarded=user.onboarded,
    )


@router.get("/options")
def get_options() -> Dict[str, object]:
    """The choices for each onboarding question, so the app never hard-codes them."""
    return {
        "subjects": options.SUBJECTS,
        "goals": options.GOALS,
        "frequencies": options.FREQUENCIES,
        "max_subjects": options.MAX_SUBJECTS,
    }


@router.get("", response_model=ProfileOut)
def get_profile(user: User = Depends(get_current_user)) -> ProfileOut:
    return _out(user)


@router.get("/username-available")
def username_available(
    username: str = Query(max_length=40),
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> Dict[str, object]:
    problem = username_problem(db, username, user.id)
    return {"available": problem is None, "reason": problem, "message": USERNAME_MESSAGES.get(problem or "")}


@router.get("/peers")
def peers(user: User = Depends(get_current_user), db: Session = Depends(get_db)) -> Dict[str, int]:
    """For each of the user's subjects, how many other people picked it. Counts below the privacy
    threshold are left out entirely, so a small number can never identify anyone."""
    result: Dict[str, int] = {}
    for subject in user.subjects or []:
        # Subjects are stored as a JSON list; a text match on the quoted id is portable across databases.
        count = db.scalar(
            select(func.count())
            .select_from(User)
            .where(User.id != user.id, User.subjects.cast(String).like(f'%"{subject}"%'))
        )
        if count and count >= options.MIN_PEER_COUNT:
            result[subject] = count
    return result


@router.patch("", response_model=UserOut)
def update_profile(
    body: ProfilePatch,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
) -> User:
    fields = body.model_fields_set

    if "username" in fields and body.username is not None:
        problem = username_problem(db, body.username, user.id)
        if problem:
            code = status.HTTP_409_CONFLICT if problem == "taken" else 422
            raise HTTPException(code, USERNAME_MESSAGES[problem])
        user.username = _clean_username(body.username)

    if "date_of_birth" in fields and body.date_of_birth is not None:
        born, today = body.date_of_birth, datetime.now(timezone.utc).date()
        if born.year < _EARLIEST_BIRTH_YEAR or born > today:
            raise HTTPException(422, "Enter a valid date of birth.")
        if _years_between(born, today) < settings.min_age_years:
            raise HTTPException(
                422,
                f"You must be at least {settings.min_age_years} years old to use Lumina.",
            )
        user.date_of_birth = born

    if "subjects" in fields and body.subjects is not None:
        user.subjects = body.subjects
    if "goal" in fields and body.goal is not None:
        user.goal = body.goal
    if "study_frequency" in fields and body.study_frequency is not None:
        user.study_frequency = body.study_frequency

    if body.complete:
        if not user.username or not user.date_of_birth:
            raise HTTPException(422, "Add a username and your date of birth first.")
        if user.onboarded_at is None:
            user.onboarded_at = datetime.now(timezone.utc)

    try:
        db.commit()
    except IntegrityError:  # two people claimed the same username at the same moment
        db.rollback()
        raise HTTPException(status.HTTP_409_CONFLICT, USERNAME_MESSAGES["taken"])
    return user

