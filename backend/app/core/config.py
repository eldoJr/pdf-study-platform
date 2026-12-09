from functools import lru_cache
from typing import Literal, Optional

from pydantic import Field, SecretStr
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", extra="ignore")

    # Required: no default, so the app refuses to start without a real key.
    secret_key: str = Field(min_length=32)
    database_url: str = "sqlite:///./lumina.db"

    # Uploaded PDFs live under <storage_dir>/uploads/<user_id>/ (repo-level storage/ by default).
    storage_dir: str = "../storage"
    # "local" keeps PDFs on disk. "database" keeps them in the database, for hosts without a
    # persistent disk (Vercel). Existing local files are not migrated.
    storage_backend: Literal["local", "database"] = "local"
    max_upload_mb: int = 25

    # One NVIDIA key serves embeddings, reranking, chat and OCR. Unset = AI features are off.
    nvidia_api_key: Optional[SecretStr] = None
    nvidia_base_url: str = "https://integrate.api.nvidia.com/v1"
    nvidia_rerank_url: str = (
        "https://ai.api.nvidia.com/v1/retrieval/nvidia/nemotron-3.5-rerank-1b/reranking"
    )
    embed_model: str = "nvidia/nemotron-3.5-embed-1b"
    rerank_model: str = "nvidia/nemotron-3.5-rerank-1b"
    chat_model: str = "nvidia/nemotron-3.5-lightning-30b-a3b"
    # The chat model "thinks" before answering unless told not to. Thinking tokens count toward
    # the limit, so a long think can leave no room for the answer. Off is faster and cheaper.
    chat_disable_thinking: bool = True
    chat_max_tokens: int = 2048

    # Reading scanned pages (OCR) with a vision-language model. It uses the same endpoint and key
    # as chat, so pointing NVIDIA_BASE_URL at a paid or self-hosted NIM moves everything at once.
    ocr_enabled: bool = True
    ocr_model: str = "nvidia/nemotron-3.5-super-vl-120b-a12b"
    ocr_max_pages: int = 200  # scanned pages per document; protects cost and quota
    ocr_concurrency: int = 3
    ocr_image_max_side: int = 1800  # pixels; about 150 DPI for an A4 page
    ocr_max_tokens: int = 4096

    # Study material (summaries, flashcards, quizzes): how much of the document the model reads at once.
    generation_context_chars: int = 24000
    generation_max_tokens: int = 4096

    # Calls per minute this server process may make to NVIDIA. The free tier caps at 40, so stay
    # under it. Set 0 on a paid or self-hosted endpoint that has no such cap.
    nvidia_requests_per_minute: int = 35

    # Retrieval: embed-search the top `retrieve_k` chunks, rerank, keep `context_k` for the prompt.
    chunk_chars: int = 1200
    chunk_overlap: int = 150
    retrieve_k: int = 20
    context_k: int = 5
    # Overview questions ("summarize", "key terms") read a spread of chunks from the whole document.
    overview_k: int = 14

    # Youngest age allowed to register. Asked for once, during onboarding.
    max_folders: int = 50
    min_age_years: int = 13

    cookie_name: str = "lumina_session"
    # Secure cookies need HTTPS. Turn off only for local http development.
    cookie_secure: bool = True
    access_token_minutes: int = 60 * 24 * 7


@lru_cache
def get_settings() -> Settings:
    return Settings()
