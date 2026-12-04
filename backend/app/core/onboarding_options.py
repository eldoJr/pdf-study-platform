"""The choices offered during onboarding. The server owns this list, and the app renders it,
so the two can never disagree about which values are valid."""
from typing import Dict, List

MAX_SUBJECTS = 5

# A subject must be shared by at least this many other people before its count is shown anywhere,
# so a small number can never point at an individual.
MIN_PEER_COUNT = 10

SUBJECTS: List[Dict[str, str]] = [
    {"id": "engineering", "label": "Engineering"},
    {"id": "computer-science", "label": "Computer science"},
    {"id": "mathematics", "label": "Mathematics"},
    {"id": "physics", "label": "Physics"},
    {"id": "chemistry", "label": "Chemistry"},
    {"id": "biology", "label": "Biology"},
    {"id": "medicine", "label": "Medicine and health"},
    {"id": "business", "label": "Business"},
    {"id": "economics", "label": "Economics"},
    {"id": "law", "label": "Law"},
    {"id": "psychology", "label": "Psychology"},
    {"id": "history", "label": "History"},
    {"id": "languages", "label": "Languages"},
    {"id": "literature", "label": "Literature"},
    {"id": "arts", "label": "Arts and design"},
    {"id": "education", "label": "Education"},
    {"id": "other", "label": "Something else"},
]

GOALS: List[Dict[str, str]] = [
    {"id": "exam", "label": "Prepare for an exam", "hint": "Revise faster before a test"},
    {"id": "classes", "label": "Keep up with my classes", "hint": "Stay on top of slides and readings"},
    {"id": "skill", "label": "Learn a new skill", "hint": "Work through books and guides"},
    {"id": "research", "label": "Read research and papers", "hint": "Get through dense material"},
    {"id": "certification", "label": "Earn a certification", "hint": "Study for a professional exam"},
    {"id": "exploring", "label": "Just exploring", "hint": "See what Lumina can do"},
]

FREQUENCIES: List[Dict[str, str]] = [
    {"id": "daily", "label": "Every day", "hint": "A little each day helps most"},
    {"id": "few-times-a-week", "label": "A few times a week", "hint": "A steady, realistic rhythm"},
    {"id": "weekly", "label": "Once a week", "hint": "One focused session"},
    {"id": "as-needed", "label": "Only when I need it", "hint": "Before tests or deadlines"},
]

# Recorded when someone skips a question, so the app can tell "skipped" from "not asked yet".
SKIPPED = "skipped"

SUBJECT_IDS = {s["id"] for s in SUBJECTS}
SUBJECT_LABELS = {s["id"]: s["label"] for s in SUBJECTS}
GOAL_IDS = {g["id"] for g in GOALS} | {SKIPPED}
FREQUENCY_IDS = {f["id"] for f in FREQUENCIES} | {SKIPPED}

RESERVED_USERNAMES = {
    "admin", "administrator", "root", "support", "help", "staff", "moderator", "mod", "system",
    "lumina", "team", "official", "security", "billing", "api", "www", "null", "undefined",
}
