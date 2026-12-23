#!/usr/bin/env bash
set -euo pipefail
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
DATA_DIR="${PAPERCLIP_STAGING_DATA_DIR:-$ROOT/../paperclip-fork-staging-data}"
BACKUP_DIR="${PAPERCLIP_STAGING_BACKUP_DIR:-$ROOT/../paperclip-fork-staging-backups}"
mkdir -p "$BACKUP_DIR"
test -d "$DATA_DIR" || { echo "missing staging data: $DATA_DIR" >&2; exit 1; }
archive="$BACKUP_DIR/staging-$(date -u +%Y%m%dT%H%M%SZ).tar.gz"
tar -czf "$archive" -C "$(dirname "$DATA_DIR")" "$(basename "$DATA_DIR")"
sha256sum "$archive" > "$archive.sha256"
printf '%s\n' "$archive"

