from __future__ import annotations

import os
from dataclasses import dataclass


@dataclass(frozen=True)
class Settings:
    internal_service_key: str = os.getenv(
        "INTERNAL_SERVICE_KEY", "dev-internal-service-key-change-me"
    )
    webhook_signing_secret: str = os.getenv(
        "WEBHOOK_SIGNING_SECRET", "dev-only-webhook-secret-change-in-prod-32b"
    )
    storage_root: str = os.getenv(
        "STORAGE_LOCAL_ROOT", "/tmp/storage" if os.getenv("VERCEL") else "./storage"
    )
    max_file_size_bytes: int = int(os.getenv("MAX_UPLOAD_BYTES", str(524_288_000)))
    ffmpeg_mode: str = os.getenv("MEDIA_FFMPEG_ENABLED", "auto")
    allowed_mime_types: tuple[str, ...] = (
        "video/mp4",
        "video/webm",
        "video/quicktime",
        "application/x-mpegurl",
    )


settings = Settings()
