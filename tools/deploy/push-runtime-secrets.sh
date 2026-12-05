#!/usr/bin/env bash
# Push one Doppler runtime config to one Worker with `wrangler secret bulk`.
# Values go through a pipe only; never printed or written to a lasting file.
#
#   tools/deploy/push-runtime-secrets.sh <doppler-config> <worker-name> [--dry-run]
#
# Requires: doppler login (or DOPPLER_TOKEN scoped to that one config),
# CLOUDFLARE_API_TOKEN, CLOUDFLARE_ACCOUNT_ID.
#
# Not wired to every CI deploy: Developer-plan service tokens are per-config,
# so one GitHub secret cannot cover every target. Run locally or via
# workflow_dispatch for a single target.
set -euo pipefail
config="${1:?usage: push-runtime-secrets.sh <doppler-config> <worker-name> [--dry-run]}"
worker="${2:?usage: push-runtime-secrets.sh <doppler-config> <worker-name> [--dry-run]}"
dry="${3:-}"

filter='import json,sys
d=json.load(sys.stdin)
out={k:v for k,v in d.items() if not k.startswith("DOPPLER_") and v not in (None, "")}
json.dump(out, sys.stdout, separators=(",", ":"))
'

if [[ "$dry" == "--dry-run" ]]; then
  doppler secrets --only-names -p duganlabs -c "$config" >/dev/null
  echo "[dry-run] would wrangler secret bulk --name ${worker} from duganlabs/${config}"
  exit 0
fi

doppler secrets download --no-file --no-fallback --format json -p duganlabs -c "$config" \
  | python3 -c "$filter" \
  | npx --yes wrangler@4 secret bulk --name "$worker" >/dev/null
echo "pushed duganlabs/${config} -> worker ${worker} (values not logged)"
