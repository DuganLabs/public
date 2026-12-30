#!/usr/bin/env bash
# Deploy one app's PREBUILT artifact to one stage. Never builds.
#   tools/deploy/deploy.sh <app> <staging|production> [--dry-run]
# Reads apps/<app>/deploy.json. Needs CLOUDFLARE_API_TOKEN + CLOUDFLARE_ACCOUNT_ID
# (Doppler duganlabs/repository -> GitHub sync; locally: `doppler run --`).
set -euo pipefail
app="${1:?usage: deploy.sh <app> <stage> [--dry-run]}"
stage="${2:?usage: deploy.sh <app> <stage> [--dry-run]}"
dry="${3:-}"
case "$stage" in staging|production) ;; *) echo "stage must be staging|production" >&2; exit 2 ;; esac
appdir="$(node tools/deploy/app-dir.mjs "$app")" || { echo "no directory for $app" >&2; exit 2; }
cfg="$appdir/deploy.json"
[[ -f "$cfg" ]] || { echo "no $cfg" >&2; exit 2; }

j() { node -e 'const c=require(process.argv[1]);const v=process.argv[2].split(".").reduce((o,k)=>o==null?o:o[k],c);process.stdout.write(v==null?"":String(v))' "./$cfg" "$1"; }
j_list() { node -e 'const c=require(process.argv[1]);const v=process.argv[2].split(".").reduce((o,k)=>o==null?o:o[k],c);if(Array.isArray(v))process.stdout.write(v.join("\n"))' "./$cfg" "$1"; }

kind=$(j kind)
config=$(j config)
artifact=$(j artifact)
env_name=$(j "stages.${stage}.env")
blocked=$(j "stages.${stage}.blocked")
url=$(j "stages.${stage}.url")

if [[ -n "$blocked" ]]; then
  echo "::notice::skip ${app} ${stage}: ${blocked}"
  exit 0
fi
[[ -e "$artifact" ]] || { echo "artifact $artifact missing: run 'nx run ${app}:build' (CI downloads it)" >&2; exit 1; }

# Public projection has its own explicit version upload. Never run the generic
# secret, D1, route or TLS paths for this staging target.
if [[ "$app" == "tenant-site-worker" && "$stage" == "staging" ]]; then
  [[ "$kind" == "worker" && "$env_name" == "staging" && "$url" == "https://gp-tenant-site-staging.greenput.workers.dev" && "$artifact" == "dist/apps/tenant-site-worker/index.js" ]] || { echo "unexpected public staging manifest" >&2; exit 1; }
  if [[ "$dry" == "--dry-run" ]]; then
    echo "[dry-run] isolated public staging version (no inherited bindings or runtime secrets, no D1 writes)"
    exit 0
  fi
  node tools/deploy/stage-public-preview.mjs
  exit 0
fi

WR=(npx --yes wrangler@4)
if [[ "$dry" == "--dry-run" ]]; then WR=(echo "[dry-run] wrangler"); fi

if [[ "$kind" == "worker" ]]; then
  transfer_from=$(j_list transferRoutesFrom)
  if [[ -z "$env_name" && "$dry" != "--dry-run" && -n "$transfer_from" ]]; then
    node tools/deploy/transfer-routes.mjs "$cfg"
  fi
  args=(deploy --no-bundle -c "$config")
  # Preserve the owner's live receipt choice on full production deploys.
  # Never set a value here. New environments and staging stay opt-in.
  if [[ "$app" == "leads" && "$stage" == "production" && "$config" == "services/leads/wrangler.toml" && -z "$env_name" ]]; then
    args+=(--keep-vars)
  fi
  [[ -n "$env_name" ]] && args+=(--env "$env_name")
  "${WR[@]}" "${args[@]}" "$artifact"

  # Sync optional Worker secrets when present in the environment (never writes empty values).
  # Coming-soon sites default to OWNER_EMAILS, OWNER_AUTH_SECRET, OWNER_SETUP_TOKEN, TEST_OWNER_EMAILS if not listed.
  secret_names=$(j_list secrets)
  if [[ -z "$secret_names" && -f "$appdir/content.json" ]]; then
    secret_names=$'OWNER_EMAILS\nOWNER_AUTH_SECRET\nOWNER_SETUP_TOKEN\nTEST_OWNER_EMAILS'
  fi
  if [[ -n "$secret_names" ]]; then
    while IFS= read -r sname; do
      [[ -n "$sname" ]] || continue
      sval="${!sname:-}"
      if [[ -n "$sval" ]]; then
        sargs=(secret put "$sname" -c "$config")
        [[ -n "$env_name" ]] && sargs+=(--env "$env_name")
        if [[ "$dry" == "--dry-run" ]]; then
          echo "[dry-run] wrangler ${sargs[*]}"
        else
          printf '%s' "$sval" | "${WR[@]}" "${sargs[@]}" >/dev/null
          echo "synced secret ${sname} -> ${app} (${stage})"
        fi
      fi
    done <<< "$secret_names"
  fi
  # Owner passkey login (libs/basenative) answers 503 "not configured" without these.
  # Say so in the run instead of shipping a silently broken /login.
  if [[ -f "$appdir/content.json" ]]; then
    for sname in OWNER_EMAILS OWNER_AUTH_SECRET; do
      if [[ -z "${!sname:-}" ]]; then
        echo "::warning::${app} (${stage}): ${sname} is not set in the deploy environment; /login passkey auth will answer 503 until it exists in Doppler duganlabs/repository"
      fi
    done
  fi

  # Coming-soon owner login smoke check. Until 2026-11-29 the deploy synced only
  # OWNER_EMAILS (OWNER_AUTH_SECRET was never a GitHub secret), so every site's
  # /login answered "Passkey auth is not configured" (503) and nothing noticed.
  # A 503 from login options now fails a production deploy and warns on staging.
  if [[ -f "$appdir/content.json" && "$dry" != "--dry-run" && "$url" == https://* ]]; then
    code=""
    for _ in 1 2 3; do
      code=$(curl -sS -o /dev/null -w '%{http_code}' --max-time 15 -X POST \
        -H 'content-type: application/json' --data '{}' "${url%/}/api/auth/login/options" || true)
      [[ "$code" == "200" ]] && break
      sleep 5
    done
    if [[ "$code" == "503" ]]; then
      msg="${app} ${stage}: owner passkey login not configured (login options 503). Set OWNER_AUTH_SECRET and OWNER_EMAILS (Doppler duganlabs/repository -> GitHub) and redeploy."
      if [[ "$stage" == production ]]; then echo "::error::${msg}"; exit 1; fi
      echo "::warning::${msg}"
    else
      echo "owner login options ${url%/}/api/auth/login/options -> HTTP ${code}"
    fi
  fi
elif [[ "$kind" == "pages" ]]; then
  project=$(j "pagesProject.${stage}")
  branch=$([[ "$stage" == production ]] && echo main || echo staging)
  # Sync optional Pages secrets when present in the environment (never writes empty values).
  # t4bs-game uses OWNER_EMAILS + OWNER_SETUP_TOKEN to lock registration to the owner.
  secret_names=$(j_list secrets)
  if [[ -n "$secret_names" ]]; then
    while IFS= read -r sname; do
      [[ -n "$sname" ]] || continue
      sval="${!sname:-}"
      if [[ -n "$sval" ]]; then
        sargs=(pages secret put "$sname" --project-name "$project")
        if [[ "$dry" == "--dry-run" ]]; then
          echo "[dry-run] wrangler ${sargs[*]}"
        else
          printf '%s' "$sval" | "${WR[@]}" "${sargs[@]}" >/dev/null
          echo "synced secret ${sname} -> ${app} (${stage})"
        fi
      else
        echo "::warning::${app} (${stage}): ${sname} is not set in the deploy environment; owner registration will stay locked until it exists in Doppler duganlabs/repository"
      fi
    done <<< "$secret_names"
  fi
  # Deploy from a scratch dir holding only a copy of the app's wrangler.toml: its bindings
  # (D1, KV, vars) apply to the deployment, and no functions/ source dir sits next to it,
  # so wrangler uploads the artifact's prebuilt _worker.js instead of re-bundling sources
  # (the deploy job has no node_modules).
  art_abs="$(cd "$artifact" && pwd)"
  scratch="$(mktemp -d)"
  [[ -f "$config" ]] && cp "$config" "$scratch/wrangler.toml"
  mkdir -p "$scratch/node_modules"   # wrangler's cache dir resolves to the nearest node_modules (else "/")
  ( cd "$scratch" && "${WR[@]}" pages deploy "$art_abs" --project-name "$project" --branch "$branch" --commit-dirty=true )
  rm -rf "$scratch"
else
  echo "unknown kind $kind" >&2; exit 2
fi

# Optional D1 step after the deploy (stages.<stage>.d1 or deploy.json "d1": {database, seed}):
# apply pending migrations (wrangler.toml migrations dir), then an optional idempotent seed file.
d1db=$(j "stages.${stage}.d1.database")
[[ -n "$d1db" ]] || d1db=$(j d1.database)
if [[ -n "$d1db" ]]; then
  seed=$(j "stages.${stage}.d1.seed")
  [[ -n "$seed" ]] || seed=$(j d1.seed)
  d1_args=(d1 migrations apply "$d1db" --remote)
  [[ -n "$env_name" ]] && d1_args+=(--env "$env_name")
  ( cd "$(dirname "$config")" && CI=true "${WR[@]}" "${d1_args[@]}" )
  if [[ -n "$seed" ]]; then
    seed_args=(d1 execute "$d1db" --remote --file="$seed")
    [[ -n "$env_name" ]] && seed_args+=(--env "$env_name")
    ( cd "$(dirname "$config")" && CI=true "${WR[@]}" "${seed_args[@]}" )
  fi
fi

if [[ "$kind" == "worker" && -z "$env_name" ]]; then
  retire_list=$(j_list retireWorkers)
  if [[ -n "$retire_list" ]]; then
    if [[ "$dry" == "--dry-run" ]]; then
      echo "[dry-run] node tools/deploy/retire-workers.mjs ${cfg}"
    else
      node tools/deploy/retire-workers.mjs "$cfg"
    fi
  fi
  zone_tls_list=$(j_list ensureZoneTls)
  if [[ -n "$zone_tls_list" ]]; then
    if [[ "$dry" == "--dry-run" ]]; then
      echo "[dry-run] node tools/deploy/ensure-zone-tls.mjs ${cfg}"
    else
      node tools/deploy/ensure-zone-tls.mjs "$cfg"
    fi
  fi
fi

if [[ "$dry" == "--dry-run" ]]; then echo "(dry-run) would deploy ${app} -> ${stage} ${url}"; exit 0; fi
echo "deployed ${app} -> ${stage} ${url}"
if [[ -n "${GITHUB_STEP_SUMMARY:-}" ]]; then echo "- **${app}** → ${stage}: ${url}" >> "$GITHUB_STEP_SUMMARY"; fi
