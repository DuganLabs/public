#!/usr/bin/env bash
# Public-repo guards. Runs in CI (verify job) and locally: `bash tools/ci/guard.sh`.
# Fails on anything that must never be in this PUBLIC repo or its CI:
#   1. Plaid credentials in CI/deploy paths. PLAID_* secrets reach the
#      PendingBusiness Worker only as Cloudflare runtime secrets set outside CI
#      (standards/secrets-doppler.md). CI must never reference them.
#   2. Tracked local secret files (.dev.vars, .env, keys, wrangler state).
#   3. Real email addresses in app config (consent and Access use none; the
#      owner email lives only in Cloudflare Access policy + Worker secrets).
#   4. Personal mailbox addresses anywhere in tracked files.
#  16. Local machine paths (developer home directories) in tracked files.
set -euo pipefail
fail=0
err() { echo "::error::$*"; fail=1; }

# 1. No Plaid secret names in workflows, deploy tooling, or app deploy config.
#    Allowed: comment lines, and the non-secret KEK selector var PLAID_CREDENTIALS_KEK_CURRENT
#    (an index into the runtime-only PLAID_CREDENTIALS_KEKS secret) in the app's wrangler.toml.
if hits=$(git grep -nI -E 'PLAID_[A-Z_]+' -- .github tools/deploy tools/audit 'apps/*/deploy.json' 'services/*/deploy.json' 'apps/*/wrangler.toml' 'services/*/wrangler.toml' 2>/dev/null \
    | grep -v -E '^[^:]+:[0-9]+:[[:space:]]*#|^[^:]+wrangler\.toml:[0-9]+:PLAID_CREDENTIALS_KEK_CURRENT = "[0-9]+"$'); then
  err "PLAID_* referenced in CI/deploy paths (must stay runtime-only, see standards/secrets-doppler.md):"; echo "$hits"
fi

# 2. No tracked secret/state files.
if bad=$(git ls-files | grep -E '(^|/)(\.dev\.vars|\.env(\..*)?|.*\.pem|.*\.key|id_rsa.*|\.npmrc\.local)$|(^|/)\.wrangler/' | grep -v -E '\.env\.example$'); then
  err "secret/state files are tracked:"; echo "$bad"
fi

# 3. No real email addresses in app config.
# Any address @notify.greenput.com is an Email Sending from-address on a send-only subdomain (no mailbox).
allow='you@(example|company)\.com|@example\.(com|org|net)|(hello|no-reply|noreply|leads)@notify\.greenput\.com'
if em=$(git grep -nI -E '[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[a-z]{2,}' -- 'apps/*/content.json' 'apps/*/wrangler.toml' 'services/*/wrangler.toml' 'services/tenant-site/tenants/*/content.json' 'apps/*/deploy.json' 'services/*/deploy.json' 'apps/*/*/wrangler.toml' | grep -v -E "$allow"); then
  err "email address in app config (public repo: use secrets / Access policy):"; echo "$em"
fi

# 4. No personal mailbox addresses anywhere in tracked files (any provider that is a
#    personal inbox). Placeholders on example domains are fine.
personal='@(gmail|googlemail|outlook|hotmail|icloud|yahoo|proton|protonmail|pm\.me)\.(com|me)|warren@gr''eenput\.com'
if pe=$(git grep -nI -i -E "[A-Za-z0-9._%+-]+($personal)" -- . ':!pnpm-lock.yaml' ':!tools/ci/guard.sh'); then
  err "personal email address in tracked files:"; echo "$pe"
fi

# 5. The head commit must be authored and committed under a GitHub noreply identity
#    (no personal address in public commit metadata; also keeps Nx Cloud at one contributor).
#    On pull_request runs the checkout is GitHub's synthetic merge commit, whose author is
#    GitHub's choice, so CI passes the real PR head in GUARD_COMMIT_SHA.
sha="${GUARD_COMMIT_SHA:-HEAD}"
if git rev-parse --verify -q "${sha}^{commit}" >/dev/null; then
  for e in $(git log -1 --format='%ae %ce' "$sha"); do
    [[ "$e" == *noreply* ]] || err "commit identity '$e' ($sha) is not a GitHub noreply address (git config user.email 23459839+warrendugan@users.noreply.github.com; GitHub Settings -> Emails -> Keep my email addresses private)"
  done
fi

# 6. The kit test that forbids real addresses in app config (libs/greenput). CI also runs it in lint-test-build; running it here
#    makes it fail locally before a PR (Tower and Mac pre-PR) instead of on main. Needs installed dependencies (pnpm install);
#    the CI guard step runs before they exist, so it only warns there and the test job covers it.
if [[ -d libs/greenput/node_modules/@duganlabs ]]; then
  if ! out=$(node --test libs/greenput/test/site.test.mjs 2>&1); then
    err "libs/greenput site.test.mjs failed (app config must hold no personal or owner email):"; echo "$out" | grep -E "not ok|Error|AssertionError|wrangler.toml|content.json|deploy.json" | cut -c1-200 | head -8
  fi
else
  echo "guard: warning: dependencies not installed, skipped libs/greenput site.test.mjs (run pnpm install; CI runs it in lint-test-build)"
fi

# 7. PM sources are valid, no generated PM file is tracked, and the generated views are rebuilt. Run this before every PR:
#    BOARD.md, apps/*/pm/BOARD.md, apps/*/pm/pm.generated.js and pm/epics.generated.mjs are generated and never committed
#    (they conflicted on every merge); cards are one file each (apps/<app>/pm/cards/<ID>.md). Pure node: no install needed.
if ! out=$(node tools/pm/sync.mjs 2>&1); then
  err "PM sources invalid, or a generated PM file is tracked (node tools/pm/sync.mjs):"; echo "$out" | head -12
else
  echo "guard: $out"
fi
# 8. The repository index is derived, like the PM boards. Reject tracked output
#    even before dependencies are installed. Local preflight regenerates; hosted
#    CI independently compares generated output after install.
if ! tracked=$(git ls-files -- repo-index/INDEX.md repo-index/apps.md repo-index/routes.md repo-index/secrets.md repo-index/basenative.md repo-index/index.json repo-index/symbols.tsv); then
  err "could not verify derived repo-index tracking policy"
elif [[ -n "$tracked" ]]; then
  err "derived repo-index files must not be tracked:"; echo "$tracked"
fi
if [[ -d node_modules/nx ]]; then
  if ! out=$(node tools/repo-index/build.mjs 2>&1); then
    err "repo-index generation or validation failed:"; echo "$out" | head -8
  fi
else
  echo "guard: warning: Nx not installed; run pnpm install to generate repo-index (CI checks after install)"
fi

# 9. A rebased or force-pushed branch must not have lost test edits (tools/ci/rebase-guard.mjs, F27 T46 slip).
#    Finds the pre-rebase head itself (GUARD_REBASE_FROM, the remote tip a force-push would replace, or ORIG_HEAD
#    right after a rebase); a fast-forward push or a CI checkout is a cheap no-op. Pure node and git.
if ! out=$(node tools/ci/rebase-guard.mjs --auto 2>&1); then
  err "rebase lost test edits (tools/ci/rebase-guard.mjs; fix the rebase before pushing):"; echo "$out" | head -20
else
  echo "guard: $(echo "$out" | tail -1)"
fi

# 10. Compliance ROPA and subprocessor registry artifacts match the code register (greenput/T19, F17). Pure node.
if ! out=$(node tools/compliance/generate-ropa.mjs --check 2>&1); then
  err "compliance ROPA/subprocessor artifacts drifted (run pnpm compliance:ropa and commit docs/compliance/):"; echo "$out" | head -8
else
  echo "guard: $out"
fi
# 11. Privacy data inventory, policy/notice drafts and version history are fresh, and no form collects a field the
#     inventory does not declare (greenput/T14, F12). Pure node.
if ! out=$(node tools/compliance/generate-privacy-inventory.mjs --check 2>&1); then
  err "privacy inventory/policy drafts drifted, or a form collects an undeclared field (run pnpm compliance:privacy and commit docs/compliance/privacy/):"; echo "$out" | head -8
else
  echo "guard: $out"
fi
# 12. No raw Google Tag Manager snippet outside the single shared loader and its tests (duganlabs T23, F21). Pure node.
if ! out=$(node tools/ci/gtm-snippet-guard.mjs 2>&1); then
  err "raw GTM snippet outside libs/greenput/src/loader.js (load GTM only through the shared loader):"; echo "$out" | head -12
else
  echo "guard: $out"
fi
# 13. Canonical generated brand CSS/JSON tokens match content.json (basenative/T419204, ADR 0011). Needs pnpm install (@basenative/theme); CI covers it in basenative-kit:test.
if [[ -d libs/basenative/node_modules/@basenative/theme ]]; then
  if ! out=$(node tools/brand/build.mjs --check 2>&1); then
    err "brand tokens drifted (run pnpm brand:build and commit apps/*/brand/brand.*.css and .json):"; echo "$out" | head -12
  else
    echo "guard: $out"
  fi
else
  echo "guard: warning: dependencies not installed, skipped brand:build --check (run pnpm install; CI runs it in basenative-kit:test)"
fi
# 14. Ratcheting zero-custom-UI / brand-compliance guard (duganlabs/T904318, ADR 0011). Pure node.
if ! out=$(node tools/ci/brand-ui-guard.mjs 2>&1); then
  err "brand-ui-guard failed (eliminate new raw colors, --bn-* tokens, inline styles, or :root brand overrides):"; echo "$out" | head -20
else
  echo "guard: $out"
fi
# 15. Block new apps/<business> directories (ADR 0012, E17). Pure node.
if ! out=$(node tools/ci/no-new-business-apps.mjs 2>&1); then
  err "no-new-business-apps failed (new business apps must use GreenPut tenant config + BaseNative Builder, ADR 0012):"; echo "$out" | head -12
else
  echo "guard: $out"
fi
# 16. Validate all 11 domain SiteManifests against BaseNative builder & GreenPut schema (E19, E20). Needs pnpm install; CI covers it in test job.
if [[ -d libs/greenput/node_modules/@duganlabs ]]; then
  if ! out=$(node tools/greenput/seed-all-domains.mjs --check 2>&1); then
    err "seed-all-domains --check failed (fix content.json or brand config):"; echo "$out" | head -12
  else
    echo "guard: $out"
  fi
else
  echo "guard: warning: dependencies not installed, skipped seed-all-domains --check (run pnpm install; CI runs it in lint-test-build)"
fi
# 16. No local machine paths (developer home directories) in tracked files. Use repo-relative paths,
#     a path derived from the script location, or an env var instead.
if lp=$(git grep -nI -E '/Users/dugan|/home/dugan|[A-Za-z]:[\\/]+Users[\\/]+warre' -- . ':!pnpm-lock.yaml' ':!tools/ci/guard.sh'); then
  err "local machine path in tracked files (use a repo-relative path or an env var):"; echo "$lp"
fi

[[ $fail -eq 0 ]] && echo "guard: ok"
exit $fail
