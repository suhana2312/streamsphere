from __future__ import annotations

import hashlib
import os
import shutil
import subprocess
from pathlib import Path
from typing import Any

from PIL import Image, ImageDraw

from .config import settings
from .schemas import MediaJobRequest, MediaJobResponse, RenditionOut, ThumbnailOut

PROFILE_SPECS: dict[str, dict[str, Any]] = {
    "480p": {"format": "mp4", "bitrate_kbps": 1200, "width": 854, "height": 480, "ratio": 0.25},
    "720p": {"format": "mp4", "bitrate_kbps": 2800, "width": 1280, "height": 720, "ratio": 0.55},
    "1080p": {"format": "mp4", "bitrate_kbps": 5500, "width": 1920, "height": 1080, "ratio": 1.0},
    "4k": {"format": "mp4", "bitrate_kbps": 14000, "width": 3840, "height": 2160, "ratio": 2.4},
    "hls_master": {"format": "hls", "bitrate_kbps": 6000, "width": 1920, "height": 1080, "ratio": 1.1},
}

# In-memory idempotency ledger (backed by Redis/PostgreSQL in distributed deployments)
_JOB_LEDGER: dict[str, MediaJobResponse] = {}


def reset_job_ledger() -> None:
    _JOB_LEDGER.clear()


def has_ffmpeg() -> bool:
    if settings.ffmpeg_mode.lower() == "false":
        return False
    return bool(shutil.which("ffmpeg") and shutil.which("ffprobe"))


def validate_media_request(req: MediaJobRequest) -> None:
    if req.mime_type.lower() not in settings.allowed_mime_types:
        raise ValueError(
            f"Unsupported MIME type '{req.mime_type}'. Allowed: {', '.join(settings.allowed_mime_types)}"
        )
    if req.file_size_bytes > settings.max_file_size_bytes:
        raise ValueError(
            f"File size {req.file_size_bytes} exceeds limit of {settings.max_file_size_bytes} bytes"
        )


def _safe_output_path(storage_key: str) -> Path:
    root = Path(settings.storage_root).resolve()
    target = (root / storage_key.lstrip("/")).resolve()
    if not str(target).startswith(str(root) + os.sep):
        raise ValueError("Resolved output path escapes storage root")
    target.parent.mkdir(parents=True, exist_ok=True)
    return target


def extract_metadata(req: MediaJobRequest) -> tuple[dict[str, Any], str]:
    """Use ffprobe when installed and source exists; otherwise return deterministic sandbox metadata."""
    source_path = Path(settings.storage_root).resolve() / req.storage_key
    if has_ffmpeg() and source_path.exists():
        try:
            cmd = [
                "ffprobe",
                "-v",
                "error",
                "-show_entries",
                "format=duration,bit_rate:stream=codec_name,width,height,codec_type",
                "-of",
                "json",
                str(source_path),
            ]
            out = subprocess.check_output(cmd, timeout=10, text=True)
            import json

            parsed = json.loads(out)
            streams = parsed.get("streams", [])
            video_s = next((s for s in streams if s.get("codec_type") == "video"), {})
            audio_s = next((s for s in streams if s.get("codec_type") == "audio"), {})
            return {
                "duration_seconds": int(float(parsed.get("format", {}).get("duration", 120))),
                "width": int(video_s.get("width", 1920)),
                "height": int(video_s.get("height", 1080)),
                "codec_video": video_s.get("codec_name", "h264"),
                "codec_audio": audio_s.get("codec_name", "aac"),
                "file_size_bytes": req.file_size_bytes,
                "mime_type": req.mime_type,
                "engine": "ffmpeg",
            }, "ffmpeg"
        except Exception:
            pass

    return {
        "duration_seconds": max(60, min(10800, int(req.file_size_bytes // 35000) or 1800)),
        "width": 1920,
        "height": 1080,
        "codec_video": "h264",
        "codec_audio": "aac",
        "file_size_bytes": req.file_size_bytes,
        "mime_type": req.mime_type,
        "engine": "synthetic_sandbox",
        "note": "ffprobe unavailable or sandbox asset; synthetic deterministic metadata generated",
    }, "synthetic_sandbox"


def generate_thumbnail(
    asset_id: str,
    title_label: str,
    timestamp_seconds: float = 12.5,
    width: int = 640,
    height: int = 360,
) -> ThumbnailOut:
    """Generate a real JPEG thumbnail image using Pillow with cinematic gradient styling."""
    storage_key = f"thumbnails/{asset_id}/thumb_{int(timestamp_seconds)}.jpg"
    out_path = _safe_output_path(storage_key)

    img = Image.new("RGB", (width, height), (11, 15, 25))
    draw = ImageDraw.Draw(img)

    # Smooth cinematic twilight gradient
    for y in range(height):
        t = y / max(1, height - 1)
        r = int(12 + 22 * t)
        g = int(18 + 30 * (1 - abs(t - 0.5) * 1.4))
        b = int(38 + 56 * t)
        draw.line([(0, y), (width, y)], fill=(r, g, b))

    # Subtle accent bar & frame
    draw.rectangle([24, height - 92, width - 24, height - 24], fill=(15, 23, 42))
    draw.rectangle([24, height - 92, 32, height - 24], fill=(229, 9, 20))
    draw.text((48, height - 74), "STREAMSPHERE MEDIA SANDBOX", fill=(148, 163, 184))
    draw.text((48, height - 52), (title_label or asset_id)[:42], fill=(248, 250, 252))
    draw.text((width - 130, 24), f"{int(timestamp_seconds)}s • {width}x{height}", fill=(203, 213, 225))

    img.save(out_path, format="JPEG", quality=85)
    digest = hashlib.sha256(out_path.read_bytes()).hexdigest()

    return ThumbnailOut(
        storage_key=storage_key,
        width=width,
        height=height,
        timestamp_seconds=timestamp_seconds,
        engine="synthetic_sandbox",
        sha256=digest,
    )


def build_renditions(req: MediaJobRequest) -> list[RenditionOut]:
    base_stem = Path(req.storage_key).stem
    renditions: list[RenditionOut] = []
    for profile in req.profiles:
        spec = PROFILE_SPECS[profile]
        ext = "m3u8" if spec["format"] == "hls" else spec["format"]
        renditions.append(
            RenditionOut(
                profile=profile,
                storage_key=f"renditions/{req.asset_id}/{base_stem}_{profile}.{ext}",
                format=spec["format"],
                bitrate_kbps=spec["bitrate_kbps"],
                width=spec["width"],
                height=spec["height"],
                file_size_bytes=max(1024, int(req.file_size_bytes * spec["ratio"])),
            )
        )
    return renditions


def process_media_job(req: MediaJobRequest) -> MediaJobResponse:
    # Idempotency guard: duplicate keys return prior outcome without re-processing
    if req.idempotency_key in _JOB_LEDGER:
        cached = _JOB_LEDGER[req.idempotency_key]
        return cached.model_copy(update={"idempotentReplay": True})

    validate_media_request(req)

    if req.simulate_failure:
        failed = MediaJobResponse(
            accepted=False,
            jobId=req.job_id,
            idempotencyKey=req.idempotency_key,
            status="failed",
            engine="synthetic_sandbox",
            error_code="TRANSCODE_WORKER_ERROR",
            error_message="Simulated transcoding failure triggered for retry/DLQ verification",
            attempts=1,
        )
        _JOB_LEDGER[req.idempotency_key] = failed
        return failed

    metadata, engine = extract_metadata(req)
    thumb = generate_thumbnail(req.asset_id, req.title_label or req.asset_id)
    renditions = build_renditions(req)

    resp = MediaJobResponse(
        accepted=True,
        jobId=req.job_id,
        idempotencyKey=req.idempotency_key,
        idempotentReplay=False,
        status="succeeded",
        engine="ffmpeg" if engine == "ffmpeg" else "synthetic_sandbox",
        metadata=metadata,
        thumbnails=[thumb],
        renditions=renditions,
        attempts=1,
    )
    _JOB_LEDGER[req.idempotency_key] = resp
    return resp
