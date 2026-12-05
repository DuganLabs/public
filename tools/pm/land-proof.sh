#!/usr/bin/env bash
# Land PM proof on main without a direct push. The ruleset requires a pull request and a
# green `verify` check, and it has no bypass. The caller has already written the tree
# (`node tools/pm/on-merge.mjs --write`). This script commits it, opens one pull request,
# starts CI, and squash-merges when verify is green. That squash is the one commit on main.
#
# The follow-up title, body, commit message and diff contain no PM: line, so a merge of
# this pull request does not schedule another proof run. Uses GH_TOKEN / GITHUB_TOKEN only.
# Does not print the token or the source pull request body.
set -euo pipefail

result=${1:?result json}
repo=${GITHUB_REPOSITORY:?GITHUB_REPOSITORY}
email=${GIT_AUTHOR_EMAIL:?GIT_AUTHOR_EMAIL}
case "$email" in
  *noreply.github.com) ;;
  *) echo "refusing commit: author email must be a GitHub noreply address" >&2; exit 1 ;;
esac
: "${GIT_COMMITTER_EMAIL:?GIT_COMMITTER_EMAIL}"
: "${GIT_AUTHOR_NAME:?GIT_AUTHOR_NAME}"
: "${GIT_COMMITTER_NAME:?GIT_COMMITTER_NAME}"

tmp=${RUNNER_TEMP:-/tmp}
body_file=$tmp/pm-pr-body.md
msg_file=$tmp/pm-commit-msg.txt
umask 077

branch=$(node -e 'const r=JSON.parse(require("fs").readFileSync(process.argv[1],"utf8")); if(!r.changed) process.exit(3); process.stdout.write(r.followUp.branch)' "$result")
title=$(node -e 'const r=JSON.parse(require("fs").readFileSync(process.argv[1],"utf8")); process.stdout.write(r.followUp.title)' "$result")
node -e 'const r=JSON.parse(require("fs").readFileSync(process.argv[1],"utf8")); require("fs").writeFileSync(process.argv[2], r.followUp.body); require("fs").writeFileSync(process.argv[3], r.message)' "$result" "$body_file" "$msg_file"

if ! [[ "$branch" =~ ^pm/merge-[0-9]+$ ]]; then
  echo "refusing branch name" >&2
  exit 1
fi
if grep -q 'PM:' "$body_file" || grep -q 'PM:' "$msg_file"; then
  echo "refusing: follow-up text contains PM:" >&2
  exit 1
fi
case "$title" in
  *PM:*) echo "refusing: title contains PM:" >&2; exit 1 ;;
esac

git checkout -B "$branch"
git add -A
if git diff --cached --quiet; then
  echo "nothing to commit" >&2
  exit 1
fi
# Added lines only. Skip the +++ path header so a filename cannot trip the guard.
if git diff --cached | grep -E '^\+[^+].*PM:' >/dev/null; then
  echo "refusing: diff adds a PM: line" >&2
  exit 1
fi
git commit -F "$msg_file"
git push -u --force-with-lease origin "HEAD:${branch}"
sha=$(git rev-parse HEAD)

number=$(gh pr list --repo "$repo" --head "$branch" --base main --json number --jq '.[0].number // empty')
if [ -z "$number" ]; then
  gh pr create --repo "$repo" --base main --head "$branch" --title "$title" --body-file "$body_file"
  number=$(gh pr list --repo "$repo" --head "$branch" --base main --json number --jq '.[0].number // empty')
fi
echo "proof pull request number ${number}"

jq_verify='[.check_runs[] | select(.name=="verify") | .conclusion // empty] | if any(.=="success") then "success" elif any(.=="failure" or .=="cancelled" or .=="timed_out" or .=="startup_failure") then "failure" else "" end'
conclusion=$(gh api "repos/${repo}/commits/${sha}/check-runs?per_page=100" --jq "$jq_verify")
if [ -z "$conclusion" ]; then
  # A GITHUB_TOKEN push does not start pull_request workflows. workflow_dispatch does.
  gh workflow run ci.yml --ref "$branch"
fi

for i in $(seq 1 80); do
  conclusion=$(gh api "repos/${repo}/commits/${sha}/check-runs?per_page=100" --jq "$jq_verify")
  echo "verify=${conclusion:-pending} try=${i}"
  case "$conclusion" in
    success) break ;;
    failure) echo "verify failed" >&2; exit 1 ;;
  esac
  if [ "$i" -eq 80 ]; then
    echo "verify did not finish" >&2
    exit 1
  fi
  sleep 15
done

for i in $(seq 1 12); do
  if gh pr merge "$number" --repo "$repo" --squash --delete-branch --subject "$title" --body-file "$body_file"; then
    exit 0
  fi
  sleep 10
done
echo "squash-merge failed" >&2
exit 1
