#!/usr/bin/env bash
set -euo pipefail

# StreamSphere PostgreSQL backup script with SHA-256 integrity manifest (Assessment 14)
BACKUP_DIR="${BACKUP_DIR:-./backups}"
TIMESTAMP="$(date -u +%Y%m%dT%H%M%SZ)"
OUT_FILE="${BACKUP_DIR}/streamsphere_${TIMESTAMP}.dump"

mkdir -p "${BACKUP_DIR}"
echo "[backup] Dumping database to ${OUT_FILE}..."
pg_dump --format=custom --no-owner --no-privileges "${DATABASE_URL:?DATABASE_URL is required}" -f "${OUT_FILE}"
sha256sum "${OUT_FILE}" > "${OUT_FILE}.sha256"
echo "[backup] Complete. Checksum written to ${OUT_FILE}.sha256"
