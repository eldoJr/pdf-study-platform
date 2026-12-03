import os
import tempfile

# Settings must be in place before the app is imported.
_db = tempfile.NamedTemporaryFile(suffix=".db", delete=False)
os.environ["SECRET_KEY"] = "test-secret-key-that-is-at-least-32-characters-long"
os.environ["DATABASE_URL"] = f"sqlite:///{_db.name}"
os.environ["COOKIE_SECURE"] = "false"
_storage = tempfile.mkdtemp()
os.environ["STORAGE_DIR"] = _storage
os.environ["MAX_UPLOAD_MB"] = "1"

import pytest  # noqa: E402
from fastapi.testclient import TestClient  # noqa: E402

from app.core.database import Base, engine  # noqa: E402
from app.main import app  # noqa: E402


@pytest.fixture()
def client():
    import shutil

    shutil.rmtree(_storage, ignore_errors=True)  # fresh storage for every test
    os.makedirs(_storage, exist_ok=True)
    Base.metadata.drop_all(engine)
    Base.metadata.create_all(engine)
    with TestClient(app) as c:
        yield c


def pytest_sessionfinish(session, exitstatus):
    import shutil

    os.unlink(_db.name)
    shutil.rmtree(_storage, ignore_errors=True)
