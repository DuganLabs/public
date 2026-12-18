#!/usr/bin/env bash
# Scheduled TPM + SEM PM loop wrapper for local Ollama (Mac mini / Tower / Hermes).
# Unsets OPENROUTER_API_KEY so the default pass never touches OpenRouter.
#
# Env overrides:
#   OLLAMA_HOST    (default: http://127.0.0.1:11434)
#   PM_LOOP_MODEL  (default: ollama:qwen3:14b; on Tower e.g. ollama:gemma4:26b-a4b)
#   PM_LOOP_REPO   (default: repo root containing this script)
set -euo pipefail

unset OPENROUTER_API_KEY
export OLLAMA_HOST="${OLLAMA_HOST:-http://127.0.0.1:11434}"
export PM_LOOP_MODEL="${PM_LOOP_MODEL:-ollama:qwen3:14b}"

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_DIR="${PM_LOOP_REPO:-$(cd "${SCRIPT_DIR}/../.." && pwd)}"

# Skip cleanly if local Ollama is not running (avoids noisy cron/launchd errors).
if ! curl -fsS --max-time 3 "${OLLAMA_HOST%/}/api/tags" >/dev/null 2>&1; then
  echo "run-loop.sh: Ollama not reachable at ${OLLAMA_HOST}; skipping scheduled pass" >&2
  exit 0
fi

cd "${REPO_DIR}"

dry_run=false
for arg in "$@"; do
  if [[ "$arg" == "--dry-run" ]]; then dry_run=true; fi
done

if [[ "$dry_run" != "true" ]]; then
  git fetch origin main --quiet
  git checkout main --quiet
  git reset --hard origin/main --quiet
fi

exec node tools/pm/loop.mjs --model "${PM_LOOP_MODEL}" "$@"
