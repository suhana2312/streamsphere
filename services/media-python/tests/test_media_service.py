from __future__ import annotations

import os
import tempfile
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from app.config import settings
from app.main import app
from app.media_processor import reset_job_ledger

HEADERS = {"X-Internal-Service-Key": settings.internal_service_key}
client = TestClient(app)


@pytest.fixture(autouse=True)
def clean_state(tmp_path: Path):
    reset_job_ledger()
    prev_root = settings.storage_root
    object.__setattr__(settings, "storage_root", str(tmp_path))
    yield
    object.__setattr__(settings, "storage_root", prev_root)


def test_health_and_ready():
    r1 = client.get("/healthz")
    assert r1.status_code == 200
    assert r1.json()["status"] == "ok"

    r2 = client.get("/readyz")
    assert r2.status_code == 200
    assert "engine_mode" in r2.json()


def test_internal_auth_required():
    r = client.post(
        "/api/v1/media/jobs",
        json={
            "job_id": "job-auth-01",
            "asset_id": "asset-auth-01",
            "storage_key": "assets/demo/master.mp4",
            "mime_type": "video/mp4",
            "file_size_bytes": 1024000,
            "idempotency_key": "idem-auth-001",
        },
    )
    assert r.status_code == 401


def test_media_job_success_and_thumbnail_generated(tmp_path: Path):
    payload = {
        "job_id": "job-001",
        "asset_id": "asset-001",
        "storage_key": "assets/orbital/master.mp4",
        "mime_type": "video/mp4",
        "file_size_bytes": 50_000_000,
        "idempotency_key": "idem-orbital-001",
        "title_label": "Orbital Horizon",
    }
    res = client.post("/api/v1/media/jobs", json=payload, headers=HEADERS)
    assert res.status_code == 200
    body = res.json()
    assert body["status"] == "succeeded"
    assert body["idempotentReplay"] is False
    assert len(body["renditions"]) == 4
    assert len(body["thumbnails"]) == 1
    thumb_path = tmp_path / body["thumbnails"][0]["storage_key"]
    assert thumb_path.exists()
    assert thumb_path.stat().st_size > 1000


def test_media_job_idempotent_duplicate_request():
    payload = {
        "job_id": "job-dup-01",
        "asset_id": "asset-dup-01",
        "storage_key": "assets/dup/master.mp4",
        "mime_type": "video/mp4",
        "file_size_bytes": 25_000_000,
        "idempotency_key": "idem-dup-key-999",
    }
    r1 = client.post("/api/v1/media/jobs", json=payload, headers=HEADERS)
    r2 = client.post("/api/v1/media/jobs", json=payload, headers=HEADERS)
    assert r1.status_code == 200
    assert r2.status_code == 200
    assert r1.json()["idempotentReplay"] is False
    assert r2.json()["idempotentReplay"] is True


def test_media_job_invalid_mime_and_path_traversal():
    bad_mime = {
        "job_id": "job-bad-01",
        "asset_id": "asset-bad-01",
        "storage_key": "assets/bad/script.exe",
        "mime_type": "application/x-msdownload",
        "file_size_bytes": 1000,
        "idempotency_key": "idem-bad-mime-01",
    }
    r1 = client.post("/api/v1/media/jobs", json=bad_mime, headers=HEADERS)
    assert r1.status_code == 400

    traversal = {
        "job_id": "job-bad-02",
        "asset_id": "asset-bad-02",
        "storage_key": "../../etc/passwd",
        "mime_type": "video/mp4",
        "file_size_bytes": 1000,
        "idempotency_key": "idem-bad-path-02",
    }
    r2 = client.post("/api/v1/media/jobs", json=traversal, headers=HEADERS)
    assert r2.status_code == 422


def test_media_job_failure_path():
    payload = {
        "job_id": "job-fail-01",
        "asset_id": "asset-fail-01",
        "storage_key": "assets/fail/master.mp4",
        "mime_type": "video/mp4",
        "file_size_bytes": 12_000_000,
        "idempotency_key": "idem-fail-001",
        "simulate_failure": True,
    }
    res = client.post("/api/v1/media/jobs", json=payload, headers=HEADERS)
    assert res.status_code == 200
    assert res.json()["status"] == "failed"
    assert res.json()["error_code"] == "TRANSCODE_WORKER_ERROR"


def test_recommendations_cold_start_and_personalized():
    catalog = [
        {"id": "c1", "slug": "orbital", "title": "Orbital Horizon", "release_year": 2026, "featured": True, "tags": ["space", "sci-fi"], "category_slugs": ["sci-fi"]},
        {"id": "c2", "slug": "mars", "title": "Red Dust Express", "release_year": 2025, "featured": False, "tags": ["space", "mars"], "category_slugs": ["sci-fi"]},
        {"id": "c3", "slug": "harbor", "title": "Silent Harbor", "release_year": 2024, "featured": False, "tags": ["coastal", "indie"], "category_slugs": ["drama"]},
        {"id": "c4", "slug": "lantern", "title": "Clockwork Lantern", "release_year": 2026, "featured": False, "tags": ["fantasy"], "category_slugs": ["animation"]},
    ]

    cold = client.post(
        "/api/v1/recommendations",
        json={"user_id": "new-user", "catalog": catalog, "watch_history": [], "limit": 3},
        headers=HEADERS,
    )
    assert cold.status_code == 200
    assert cold.json()["strategy"] == "cold_start_popular"
    assert len(cold.json()["items"]) == 3
    assert cold.json()["items"][0]["content_id"] == "c1"

    warm = client.post(
        "/api/v1/recommendations",
        json={
            "user_id": "scifi-fan",
            "catalog": catalog,
            "watch_history": [{"content_id": "c1", "position_seconds": 3600, "duration_seconds": 3600, "completed": True, "completion_pct": 100.0}],
            "limit": 3,
        },
        headers=HEADERS,
    )
    assert warm.status_code == 200
    assert warm.json()["strategy"] == "personalized_hybrid"
    assert warm.json()["items"][0]["content_id"] == "c2"
    assert warm.json()["items"][0]["reason"] == "category_affinity"


def test_viewing_analytics():
    res = client.post(
        "/api/v1/analytics/viewing",
        json={
            "catalog": [
                {"id": "c1", "slug": "orbital", "title": "Orbital", "category_slugs": ["sci-fi"]},
                {"id": "c2", "slug": "arctic", "title": "Arctic", "category_slugs": ["documentary"]},
            ],
            "events": [
                {"content_id": "c1", "position_seconds": 1800, "duration_seconds": 1800, "completed": True, "completion_pct": 100.0},
                {"content_id": "c2", "position_seconds": 600, "duration_seconds": 1200, "completed": False, "completion_pct": 50.0},
            ],
        },
        headers=HEADERS,
    )
    assert res.status_code == 200
    data = res.json()
    assert data["total_sessions"] == 2
    assert data["completion_rate_pct"] == 50.0
    assert data["average_completion_pct"] == 75.0
