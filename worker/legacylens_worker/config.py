import os
from dataclasses import dataclass


@dataclass(frozen=True)
class WorkerConfig:
    database_url: str = os.getenv(
        "DATABASE_URL", "postgresql://legacylens:legacylens@localhost:5432/legacylens"
    )
    redis_url: str = os.getenv("REDIS_URL", "redis://localhost:6379/0")
    redis_queue_key: str = os.getenv("REDIS_QUEUE_KEY", "legacylens:jobs")
    embedding_model: str = os.getenv(
        "EMBEDDING_MODEL", "sentence-transformers/all-MiniLM-L6-v2"
    )
    embedding_server_port: int = int(os.getenv("EMBEDDING_SERVER_PORT", "8001"))
    clone_root: str = os.getenv("CLONE_ROOT", "/tmp/legacylens-repos")
    max_coupling_files: int = int(os.getenv("MAX_COUPLING_FILES", "30"))
    recency_half_life_days: float = float(os.getenv("RECENCY_HALF_LIFE_DAYS", "90.0"))
