#!/usr/bin/env bash
set -euo pipefail

# StreamSphere PostgreSQL restore & verification drill script (Assessment 14)
BACKUP_FILE="${1:?Usage: restore.sh <backup.dump>}"
if [[ -f "${BACKUP_FILE}.sha256" ]]; then
  echo "[restore] Verifying backup integrity..."
  sha256sum -c "${BACKUP_FILE}.sha256"
fi

echo "[restore] Restoring ${BACKUP_FILE} into ${TARGET_DATABASE_URL:?TARGET_DATABASE_URL is required}..."
pg_restore --clean --if-exists --no-owner --no-privileges -d "${TARGET_DATABASE_URL}" "${BACKUP_FILE}"
echo "[restore] Verifying table counts..."
psql "${TARGET_DATABASE_URL}" -c "SELECT 'users' AS tbl, COUNT(*) FROM users UNION ALL SELECT 'content_titles', COUNT(*) FROM content_titles UNION ALL SELECT 'subscriptions', COUNT(*) FROM subscriptions;"
echo "[restore] Drill completed successfully."
