from __future__ import annotations

import time
from collections import Counter
from typing import Any

from .schemas import (
    RecommendationItemOut,
    RecommendationRequest,
    RecommendationResponse,
    ViewingAnalyticsRequest,
    ViewingAnalyticsResponse,
)


def compute_recommendations(req: RecommendationRequest) -> RecommendationResponse:
    """
    Hybrid content-based + completion-weighted recommendation ranker.
    Falls back safely to deterministic popularity ranking for cold-start users.
    """
    start = time.perf_counter()

    if not req.catalog:
        return RecommendationResponse(
            user_id=req.user_id,
            strategy="cold_start_popular",
            items=[],
            analytics={"catalog_size": 0, "history_size": len(req.watch_history)},
            computed_ms=round((time.perf_counter() - start) * 1000, 3),
        )

    catalog_map = {item.id: item for item in req.catalog}
    completed_ids = {h.content_id for h in req.watch_history if h.completed or h.completion_pct >= 90}

    # Build user affinity vectors from watched history
    tag_weights: Counter[str] = Counter()
    category_weights: Counter[str] = Counter()
    for h in req.watch_history:
        item = catalog_map.get(h.content_id)
        if not item:
            continue
        engagement = max(0.25, min(1.5, (h.completion_pct / 100.0) * (1.25 if h.completed else 1.0)))
        for tag in item.tags:
            tag_weights[tag.lower()] += engagement
        for cat in item.category_slugs:
            category_weights[cat.lower()] += engagement * 1.4

    is_cold_start = len(tag_weights) == 0 and len(category_weights) == 0
    strategy = "cold_start_popular" if is_cold_start else "personalized_hybrid"

    scored: list[RecommendationItemOut] = []
    for item in req.catalog:
        if item.id in completed_ids and len(req.catalog) > req.limit:
            # Strongly demote already-completed titles so users discover fresh content
            already_completed = True
        else:
            already_completed = False

        recency_boost = max(0.0, min(0.25, (item.release_year - 2020) * 0.04))
        featured_boost = 0.2 if item.featured else 0.0

        if is_cold_start:
            raw_score = 0.55 + featured_boost + recency_boost
            reason = "featured_pick" if item.featured else "popular_cold_start"
        else:
            cat_match = sum(category_weights.get(c.lower(), 0.0) for c in item.category_slugs)
            tag_match = sum(tag_weights.get(t.lower(), 0.0) for t in item.tags)
            affinity = (cat_match * 0.5) + (tag_match * 0.3)
            raw_score = affinity + featured_boost + recency_boost
            if already_completed:
                raw_score *= 0.15
                reason = "rewatch_candidate"
            elif cat_match > 0:
                reason = "category_affinity"
            elif tag_match > 0:
                reason = "tag_similarity"
            else:
                reason = "trending_discovery"

        scored.append(
            RecommendationItemOut(
                content_id=item.id,
                title=item.title,
                score=round(max(0.01, raw_score), 4),
                reason=reason,
            )
        )

    scored.sort(key=lambda x: (-x.score, x.title.lower()))
    top_items = scored[: req.limit]

    elapsed_ms = round((time.perf_counter() - start) * 1000, 3)
    return RecommendationResponse(
        user_id=req.user_id,
        strategy=strategy,
        items=top_items,
        analytics={
            "catalog_size": len(req.catalog),
            "history_size": len(req.watch_history),
            "top_categories": [k for k, _ in category_weights.most_common(3)],
            "top_tags": [k for k, _ in tag_weights.most_common(5)],
        },
        computed_ms=elapsed_ms,
    )


def compute_viewing_analytics(req: ViewingAnalyticsRequest) -> ViewingAnalyticsResponse:
    if not req.events:
        return ViewingAnalyticsResponse(
            total_sessions=0,
            total_watch_minutes=0.0,
            average_completion_pct=0.0,
            completion_rate_pct=0.0,
            top_categories=[],
        )

    catalog_map = {item.id: item for item in req.catalog}
    total_minutes = sum(e.position_seconds for e in req.events) / 60.0
    avg_completion = sum(e.completion_pct for e in req.events) / len(req.events)
    completed_count = sum(1 for e in req.events if e.completed or e.completion_pct >= 90.0)
    completion_rate = (completed_count / len(req.events)) * 100.0

    cat_counter: Counter[str] = Counter()
    for e in req.events:
        item = catalog_map.get(e.content_id)
        if item:
            for c in item.category_slugs:
                cat_counter[c] += 1

    top_cats: list[dict[str, Any]] = [
        {"category": k, "views": v} for k, v in cat_counter.most_common(5)
    ]

    return ViewingAnalyticsResponse(
        total_sessions=len(req.events),
        total_watch_minutes=round(total_minutes, 2),
        average_completion_pct=round(avg_completion, 2),
        completion_rate_pct=round(completion_rate, 2),
        top_categories=top_cats,
    )
