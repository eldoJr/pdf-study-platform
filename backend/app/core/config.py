from functools import lru_cache
from typing import Optional

from pydantic import Field, SecretStr
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", extra="ignore")

    # Required: no default, so the app refuses to start without a real key.
    secret_key: str = Field(min_length=32)
    database_url: str = "sqlite:///./lumina.db"

    # Uploaded PDFs live under <storage_dir>/uploads/<user_id>/ (repo-level storage/ by default).
    storage_dir: str = "../storage"
    max_upload_mb: int = 25

    # One NVIDIA key serves embeddings, reranking and chat. Unset = AI features are off.
    nvidia_api_key: Optional[SecretStr] = None
    nvidia_base_url: str = "https://integrate.api.nvidia.com/v1"
    nvidia_rerank_url: str = (
        "https://ai.api.nvidia.com/v1/retrieval/nvidia/nemotron-3.5-rerank-1b/reranking"
    )
    embed_model: str = "nvidia/nemotron-3.5-embed-1b"
    rerank_model: str = "nvidia/nemotron-3.5-rerank-1b"
    chat_model: str = "nvidia/nemotron-3.5-lightning-30b-a3b"

    # Retrieval: embed-search the top `retrieve_k` chunks, rerank, keep `context_k` for the prompt.
    chunk_chars: int = 1200
    chunk_overlap: int = 150
    retrieve_k: int = 20
    context_k: int = 5

    cookie_name: str = "lumina_session"
    # Secure cookies need HTTPS. Turn off only for local http development.
    cookie_secure: bool = True
    access_token_minutes: int = 60 * 24 * 7


@lru_cache
def get_settings() -> Settings:
    return Settings()
