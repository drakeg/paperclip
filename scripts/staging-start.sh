#!/usr/bin/env bash
set -euo pipefail
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
DATA_DIR="${PAPERCLIP_STAGING_DATA_DIR:-$ROOT/../paperclip-fork-staging-data}"
mkdir -p "$DATA_DIR"
cd "$ROOT"
export PORT="${PAPERCLIP_STAGING_PORT:-3101}"
export HOST="127.0.0.1"
export PAPERCLIP_HOME="$DATA_DIR"
export PAPERCLIP_DEPLOYMENT_MODE="local_trusted"
export PAPERCLIP_DEPLOYMENT_EXPOSURE="private"
export PAPERCLIP_PUBLIC_URL="http://127.0.0.1:${PORT}"
export PAPERCLIP_RUNNER_API_TOOLS_ENABLED="false"
unset OPENAI_API_KEY ANTHROPIC_API_KEY
exec pnpm dev:once -- --data-dir "$DATA_DIR"

