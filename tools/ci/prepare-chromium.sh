#!/usr/bin/env bash
# Both CI jobs use the pinned audit browser. Avoid refreshing the runner's
# package indexes when its OS libraries already satisfy Playwright.
set -euo pipefail
if ! pnpm --dir tools/audit exec playwright install-deps --dry-run chromium; then
  pnpm --dir tools/audit exec playwright install-deps chromium
fi
pnpm --dir tools/audit exec playwright install chromium
