# Phase 15: Codex Review Remediation (round 4)

Status: done — recorded retroactively. Remediation round implemented directly; plan file backfilled for continuity. Full detail and verification in `docs/development/progress.md` (Phase 15 entry).

## Current Context

- Previous phase result: Phase 14 passed (async title + caret-aware @ mention).
- Trigger: a Codex agent-team review (verified against the current working tree, not the stale commit). Several headline items were already fixed (cancel-race compensation, async title, caret-`@`); one contradicted the PRD (selection shows native size — kept). The remaining real items were fixed here.
- Specs read: `prd.md`, `tech-design.md` (turn contract, maxDuration, RLS), `agent-design.md`, `models-api.md`.

## Small Steps For This Phase

- [x] Step 1: Sync conversation-level thinking mode into local state once per conversation (carries Home "深度思考" into the next send).
- [x] Step 2: First (oldest) conversation shows the project title (header/history/search); later untitled conversations show "新对话".
- [x] Step 3: Parse and render `thinking_content` ({summary, steps}) instead of raw JSON.
- [x] Step 4: Transformer restricted to four corner anchors; first image in an empty project auto-selects + centers while opening an existing project still only fits.
- [x] Step 5: Snapshot referenced elements to asset ids at submit (`input_refs.referenceAssetIds`); background resolves from assets so deleting the element doesn't drop the reference.
- [x] Step 6: `assertProjectActive` guard on send / message-task-attachment reads / cancel / retry (404 once the parent project is soft-deleted).
- [x] Step 7: Disabled/unknown model → `model_unavailable` 400 (message turn + `PATCH /projects`).
- [x] Step 8: Stuck-task recovery in `getProjectActiveTask` (fail pending/running > 5 min); `maxDuration=300` on from-message/messages/retry routes.
- [x] Step 9: 23505 race backfills the assistant placeholder; Image Prompt Agent sees only post-clip references; Result Agent prompt hardened; server attachment cap ≤5; structured agents retry once; `input_too_large` copy fixed; signed download URLs → 1h + client re-sign.
- [x] Step 10: Service-role client for background generation when `SUPABASE_SERVICE_ROLE_KEY` is set (else fall back); pending RLS + owner-FK migration under `supabase/migrations-pending/` (NOT auto-applied).
- [x] Step 11: Doc sync — `models-api.md` owner-level attachment path; `decisions.md` entries for the above.

## Unified Phase Verification

- `pnpm lint` / `pnpm typecheck` / `pnpm build`: exit 0.
- `pnpm test`: 101 passed, 2 skipped (added: stuck-task recovery, fresh-task no-recover, soft-delete guard on cancel/retry/send, disabled-model 400, reference-snapshot-survives-deletion).

## Records

- Progress entry in `progress.md` (Phase 15); decisions in `decisions.md`.

## Remaining Risk / Deferred

- `supabase/migrations-pending/` needs manual review + apply + live Supabase verification.
- Real paid image generation (multipart edits, Result Agent over real model, real timeout/retry) not run.
