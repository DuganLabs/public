#!/usr/bin/env bash
# One-step revoke for the read-only test owner (svc-test-owner).
#   tools/auth/revoke-test-owner.sh <staging|production>
# Removes TEST_OWNER_EMAILS and TEST_OWNER_CREDENTIALS from Doppler (duganlabs) and deletes the
# TEST_OWNER_EMAILS Worker secret from every owner-login Worker for that stage. requireOwner checks the
# list on every request, so existing test-owner sessions stop working at once; no redeploy needed.
set -uo pipefail
stage="${1:-}"
case "$stage" in staging) cfgs=(stg); env_args=(--env staging) ;; production) cfgs=(repository prd); env_args=() ;; *) echo "usage: $0 <staging|production>" >&2; exit 2 ;; esac
cd "$(git rev-parse --show-toplevel)"
for cfg in "${cfgs[@]}"; do
  doppler secrets delete TEST_OWNER_EMAILS TEST_OWNER_CREDENTIALS -p duganlabs -c "$cfg" -y >/dev/null 2>&1 && echo "doppler duganlabs/$cfg: test-owner keys removed" || echo "doppler duganlabs/$cfg: nothing to remove"
done
for f in apps/*/www/content.json apps/greenput/content.json; do
  [[ -f "$f" ]] || continue
  conf="$(dirname "$f")/wrangler.toml"; [[ -f "$conf" ]] || continue
  if doppler run -p duganlabs -c repository -- npx --yes wrangler@4 secret delete TEST_OWNER_EMAILS -c "$conf" "${env_args[@]}" --force >/dev/null 2>&1; then
    echo "revoked: $conf ($stage)"
  else
    echo "no test-owner secret: $conf ($stage)"
  fi
done
