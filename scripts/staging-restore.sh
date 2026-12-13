#!/usr/bin/env bash
set -euo pipefail
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
DATA_DIR="${PAPERCLIP_STAGING_DATA_DIR:-$ROOT/../paperclip-fork-staging-data}"
archive="${1:?usage: staging-restore.sh /absolute/path/to/staging-*.tar.gz}"
test -f "$archive" || { echo "backup not found: $archive" >&2; exit 1; }
case "$archive" in /*) ;; *) echo "backup path must be absolute" >&2; exit 1;; esac
parent="$(dirname "$DATA_DIR")"
mkdir -p "$parent"
tar -tzf "$archive" >/dev/null
rm -rf -- "$DATA_DIR"
tar -xzf "$archive" -C "$parent"
test -d "$DATA_DIR" || { echo "restore did not create $DATA_DIR" >&2; exit 1; }
printf 'restored %s\n' "$DATA_DIR"

