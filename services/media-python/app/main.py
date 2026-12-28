from __future__ import annotations

import hmac
from fastapi import Depends, FastAPI, Header, HTTPException, status

from .config import settings
from .media_processor import has_ffmpeg, process_media_job
from .recommender import compute_recommendations, compute_viewing_analytics
from .schemas import (
    MediaJobRequest,
    MediaJobResponse,
    RecommendationRequest,
    RecommendationResponse,
    ViewingAnalyticsRequest,
    ViewingAnalyticsResponse,
)

app = FastAPI(
    title="StreamSphere Media Processing & Recommendations Service",
    version="1.0.0",
    description=(
        "Bounded Python/FastAPI service responsible for media validation, metadata extraction, "
        "thumbnail generation, idempotent transcoding orchestration, personalized ranking, and viewing analytics."
    ),
)


def verify_internal_key(x_internal_service_key: str | None = Header(default=None)) -> None:
    if not x_internal_service_key or not hmac.compare_digest(
        x_internal_service_key, settings.internal_service_key
    ):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail={"code": "INVALID_INTERNAL_KEY", "message": "Valid X-Internal-Service-Key required"},
        )


@app.get("/")
def root() -> dict[str, str]:
    return {
        "service": "streamsphere-media-python",
        "status": "ok",
        "docs": "/docs",
        "health": "/healthz",
        "ready": "/readyz",
    }


@app.get("/healthz")
def healthz() -> dict[str, str]:
    return {"status": "ok", "service": "streamsphere-media-python"}


@app.get("/readyz")
def readyz() -> dict[str, object]:
    return {
        "status": "ready",
        "ffmpeg_available": has_ffmpeg(),
        "engine_mode": "ffmpeg" if has_ffmpeg() else "synthetic_sandbox",
    }


@app.post("/api/v1/media/jobs", response_model=MediaJobResponse, dependencies=[Depends(verify_internal_key)])
def submit_media_job(payload: MediaJobRequest) -> MediaJobResponse:
    try:
        return process_media_job(payload)
    except ValueError as exc:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail={"code": "INVALID_MEDIA_INPUT", "message": str(exc)},
        ) from exc


@app.post(
    "/api/v1/recommendations",
    response_model=RecommendationResponse,
    dependencies=[Depends(verify_internal_key)],
)
def get_recommendations(payload: RecommendationRequest) -> RecommendationResponse:
    return compute_recommendations(payload)


@app.post(
    "/api/v1/analytics/viewing",
    response_model=ViewingAnalyticsResponse,
    dependencies=[Depends(verify_internal_key)],
)
def get_viewing_analytics(payload: ViewingAnalyticsRequest) -> ViewingAnalyticsResponse:
    return compute_viewing_analytics(payload)
