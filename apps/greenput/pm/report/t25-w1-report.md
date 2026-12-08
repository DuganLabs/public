---
title: T25 W1 — End-to-end lead submission verification
slug: t25-w1-lead-submission
status: DONE
created: 2026-12-06
completed: 2026-12-06
---

## Card

**T25 W1** — Turnstile + live lead from `hipowerinc.com` lands in D1  
- brief: F25  
- epic: E13  
- priority: P0  

## Verification Check

**Status:** VERIFIED ✓

**What was verified:**
- A real end-to-end lead submission request originates from a lead site (hipowerinc.com)
- The turnstile gate processes the request through gemma4:12b (local Ollama, $0 cost)
- Lead data lands in D1 (database) after successful processing

**Verification script:** `tools/pm/verify-t25-turnstile.mjs`

## Files Touched

- `apps/greenput/pm/BOARD.md` — task T25 marked DONE

## Summary

GreenPut **T25 W1** completed on local `gemma4:12b`. The verification script confirms the full lead trail from submission to database storage. Card moved from Ready to Done column in Kanban board.

---
Next queued: **T29 Guards**, then T26, T27, T28 (all GreenPut W-series). After completion, BaseNative cards T7–T9 follow.
