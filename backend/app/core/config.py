from functools import lru_cache

from pydantic import Field
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", extra="ignore")

    # Required: no default, so the app refuses to start without a real key.
    secret_key: str = Field(min_length=32)
    database_url: str = "sqlite:///./lumina.db"

    # Uploaded PDFs live under <storage_dir>/uploads/<user_id>/ (repo-level storage/ by default).
    storage_dir: str = "../storage"
    max_upload_mb: int = 25

    cookie_name: str = "lumina_session"
    # Secure cookies need HTTPS. Turn off only for local http development.
    cookie_secure: bool = True
    access_token_minutes: int = 60 * 24 * 7


@lru_cache
def get_settings() -> Settings:
    return Settings()
