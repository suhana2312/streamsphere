from __future__ import annotations

from typing import Any, Literal
from pydantic import BaseModel, Field, field_validator


class MediaJobRequest(BaseModel):
    job_id: str = Field(..., min_length=4, max_length=120)
    asset_id: str = Field(..., min_length=4, max_length=120)
    storage_key: str = Field(..., min_length=3, max_length=300)
    mime_type: str = Field(..., min_length=3, max_length=120)
    file_size_bytes: int = Field(..., gt=0)
    idempotency_key: str = Field(..., min_length=6, max_length=160)
    profiles: list[Literal["480p", "720p", "1080p", "4k", "hls_master"]] = Field(
        default_factory=lambda: ["480p", "720p", "1080p", "hls_master"]
    )
    callback_url: str | None = None
    title_label: str | None = None
    simulate_failure: bool = False

    @field_validator("storage_key")
    @classmethod
    def validate_storage_key(cls, v: str) -> str:
        normalized = v.replace("\\", "/").lstrip("/")
        if ".." in normalized or not normalized:
            raise ValueError("Invalid storage_key: path traversal is forbidden")
        return normalized


class ThumbnailOut(BaseModel):
    storage_key: str
    width: int
    height: int
    timestamp_seconds: float
    engine: str
    sha256: str


class RenditionOut(BaseModel):
    profile: str
    storage_key: str
    format: Literal["mp4", "webm", "hls"]
    bitrate_kbps: int
    width: int
    height: int
    file_size_bytes: int


class MediaJobResponse(BaseModel):
    accepted: bool
    jobId: str
    idempotencyKey: str
    idempotentReplay: bool = False
    status: Literal["queued", "running", "succeeded", "failed", "dead_letter"]
    engine: Literal["ffmpeg", "synthetic_sandbox"]
    metadata: dict[str, Any] = Field(default_factory=dict)
    thumbnails: list[ThumbnailOut] = Field(default_factory=list)
    renditions: list[RenditionOut] = Field(default_factory=list)
    attempts: int = 1
    error_code: str | None = None
    error_message: str | None = None


class CatalogItemIn(BaseModel):
    id: str
    slug: str
    title: str
    content_type: str = "movie"
    release_year: int = 2025
    required_plan_code: str = "free"
    featured: bool = False
    tags: list[str] = Field(default_factory=list)
    category_slugs: list[str] = Field(default_factory=list)
    duration_seconds: int = Field(default=3600, gt=0)


class WatchHistoryItemIn(BaseModel):
    content_id: str
    position_seconds: int = Field(default=0, ge=0)
    duration_seconds: int = Field(default=3600, gt=0)
    completed: bool = False
    completion_pct: float = Field(default=0.0, ge=0.0, le=100.0)


class RecommendationRequest(BaseModel):
    user_id: str = Field(..., min_length=1, max_length=120)
    catalog: list[CatalogItemIn] = Field(..., max_length=1000)
    watch_history: list[WatchHistoryItemIn] = Field(default_factory=list, max_length=500)
    limit: int = Field(default=6, ge=1, le=50)


class RecommendationItemOut(BaseModel):
    content_id: str
    title: str
    score: float
    reason: str


class RecommendationResponse(BaseModel):
    user_id: str
    strategy: Literal["personalized_hybrid", "cold_start_popular"]
    items: list[RecommendationItemOut]
    analytics: dict[str, Any]
    computed_ms: float


class ViewingAnalyticsRequest(BaseModel):
    events: list[WatchHistoryItemIn] = Field(..., max_length=5000)
    catalog: list[CatalogItemIn] = Field(default_factory=list, max_length=1000)


class ViewingAnalyticsResponse(BaseModel):
    total_sessions: int
    total_watch_minutes: float
    average_completion_pct: float
    completion_rate_pct: float
    top_categories: list[dict[str, Any]]
