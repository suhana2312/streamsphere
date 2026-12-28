"""Benchmark script for Assessments 05 & 06: measures thumbnail/job throughput and ranking latency."""
from __future__ import annotations

import json
import sys
import tempfile
import time
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from app.config import settings
from app.media_processor import process_media_job, reset_job_ledger
from app.recommender import compute_recommendations
from app.schemas import CatalogItemIn, MediaJobRequest, RecommendationRequest, WatchHistoryItemIn


def run() -> dict[str, object]:
    with tempfile.TemporaryDirectory() as tmp:
        # Override storage root dynamically for isolated benchmark
        object.__setattr__(settings, "storage_root", tmp)
        reset_job_ledger()

        # 1. Media job + real Pillow thumbnail generation benchmark (10 assets)
        t0 = time.perf_counter()
        for i in range(10):
            process_media_job(
                MediaJobRequest(
                    job_id=f"bench-job-{i}",
                    asset_id=f"bench-asset-{i}",
                    storage_key=f"assets/bench/video_{i}.mp4",
                    mime_type="video/mp4",
                    file_size_bytes=50_000_000 + i * 1000,
                    idempotency_key=f"bench-idem-{i}",
                    title_label=f"Benchmark Title {i}",
                )
            )
        media_ms = (time.perf_counter() - t0) * 1000

        # 2. Recommendation ranking benchmark (500 catalog items, 50 history events, 20 runs)
        categories = ["sci-fi", "thriller", "documentary", "animation", "drama", "tech-talks"]
        catalog = [
            CatalogItemIn(
                id=f"title-{i}",
                slug=f"title-{i}",
                title=f"StreamSphere Title {i}",
                release_year=2020 + (i % 7),
                featured=(i % 15 == 0),
                tags=[f"tag-{i % 12}", categories[i % 6]],
                category_slugs=[categories[i % 6]],
            )
            for i in range(500)
        ]
        history = [
            WatchHistoryItemIn(
                content_id=f"title-{i * 7}",
                position_seconds=2400,
                duration_seconds=3600,
                completed=(i % 2 == 0),
                completion_pct=100.0 if i % 2 == 0 else 66.7,
            )
            for i in range(50)
        ]

        t1 = time.perf_counter()
        for _ in range(20):
            resp = compute_recommendations(
                RecommendationRequest(user_id="bench-user", catalog=catalog, watch_history=history, limit=12)
            )
        rec_total_ms = (time.perf_counter() - t1) * 1000

        report = {
            "media_pipeline_10_jobs_ms": round(media_ms, 2),
            "media_pipeline_avg_job_ms": round(media_ms / 10, 2),
            "recommendations_20_runs_500_items_ms": round(rec_total_ms, 2),
            "recommendations_avg_run_ms": round(rec_total_ms / 20, 2),
            "sample_top_strategy": resp.strategy,
            "sample_top_3": [i.model_dump() for i in resp.items[:3]],
        }
        print(json.dumps(report, indent=2))
        return report


if __name__ == "__main__":
    run()
