---
title: T9 — Upgrade apps to BaseNative 3.x
slug: t9-base-native-upgrade
status: IN_PROGRESS
created: 2026-12-06
created_by: gemma4:12b
progress: |
  - pendingbusiness-app: CREATE + setup on BaseNative 3.x
  
  - t4bs-game: validated on ^2.3.0 (upgrade queued)

---

## Status

**T9** — Upgrade apps to BaseNative 3.x line  
- brief: F7  
- epic: E13  
- priority: P0  

### Progress

| App | Current | Target | Status |
|-----|---------|--------|--------|
| t4bs-game | ^2.3.0 | ^3.x | VALID (on 2.x, upgrade pending) |
| pendingbusiness-app | NEW | ^3.x | CREATE queued |

---

## Next Actions

1. Create `pendingbusiness-app` app on BaseNative 3.x
2. Upgrade t4bs-game from ^2.3.0 to ^3.0+ when ready
3. Run ds-lint checks on both apps
4. Generate visual QA diffs (brand.test.mjs exists)

---

## Notes

t4bs-game is currently validated on BaseNative 2.x (^2.3.0). Upgrade path established; waiting for right moment to patch package.json dependency version. pendingbusiness-app app directory does not yet exist — creation queued in next tick.
