# Phase 17: PRD / Doc / Code Review Remediation

Status: done
Date: 2026-06-05

## Background

This phase resolves the agent-team review findings where PRD and higher-priority specs did not fully match runtime behavior, or where implementation exposed race/security gaps not captured by the current UI.

Source-of-truth order for this phase:

1. `docs/specs/prd.md`
2. `docs/specs/design.md`
3. `docs/specs/tech-design.md`
4. `docs/specs/agent-design.md`
5. `docs/specs/models-api.md`

## Completed Steps

- [x] Add regression coverage for generation success ordering, cancel/delete task CAS races, soft-deleted child-resource access, batch restore rows, pending migration safety, and frontend PRD UI states.
- [x] Ensure generation success writes the assistant result before committing task `succeeded`.
- [x] Require active parent projects for task GET and asset/element child-resource routes, while allowing the background worker to reconcile late task results.
- [x] Keep cancel and project-delete task transitions status-guarded, and avoid overwriting terminal timeout/success states.
- [x] Return restored project rows from batch restore so the UI does not resurrect stale deleted cards.
- [x] Harden `supabase/migrations-pending/20260605_harden_generated_writes_and_owner_fks.sql` so it is apply-safe against the current baseline and closes generated Storage write policies.
- [x] Refresh shared canvas/assets/messages when a project-level task completes in a different conversation.
- [x] Add PRD-friendly cancel/retry error copy, transient canceled status row, upload menu, user-message wrapping, and put-back confirmation.

## Verification

- `pnpm test`: exit 0; 34 files passed, 2 skipped; 160 tests passed, 2 skipped.
- `pnpm lint`: exit 0.
- `pnpm typecheck`: exit 0.
- `pnpm build`: exit 0.
- `curl -I http://127.0.0.1:3000`: exit 0; HTTP 200 from the existing local dev server.

## Remaining Risk

- `supabase/migrations-pending/` is still not applied to live Supabase in this phase. It needs manual review, application, and live verification.
- Real image-provider smoke remains opt-in because it may incur provider cost.
- In-app Browser was blocked by `net::ERR_BLOCKED_BY_CLIENT`; Phase 8 browser smoke was updated for current UI copy but could not complete because headless Chrome did not establish the Supabase anonymous-auth cookie.
