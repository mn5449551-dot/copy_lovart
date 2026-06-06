# Phase 14: Async Project Title + Caret-Aware @ Mention

Status: done — recorded retroactively. Remediation round implemented directly; plan file backfilled for continuity. Full detail and verification in `docs/development/progress.md` (Phase 14 entry).

## Current Context

- Previous phase result: Phase 13 passed (PRD/contract alignment, round 3).
- Trigger: finish the two previously-deferred items — async project-title placeholder UX and full caret-aware `@` mention.
- Specs read: `prd.md` (项目创建与命名规则: 进入时显示「Untitled」占位，后台总结完成后自动替换; @ 提及), `agent-design.md` (title 旁路/异步).

## Small Steps For This Phase

- [x] Step 1: `createProjectFromMessageTurn` no longer derives the title inline — it returns the project as `Untitled`.
- [x] Step 2: Route schedules `deriveProjectTitle` via a new `context.runInBackground` (wired to Next `after()`), so the response returns immediately.
- [x] Step 3: Home appends `titlePending=1` to the canvas URL when the submission had text; the canvas polls the project (≤6×, 1.5s) until the title is no longer `Untitled`, then stops. Blank projects never poll.
- [x] Step 4: `handleDraftChange(value, caret)` opens the mention picker when `@` is typed at the caret anywhere (not only at the end) and strips that `@`.
- [x] Step 5: Tests — message-turn title test reflects async (turn returns `Untitled`, `deriveProjectTitle` derives separately); route-handlers test asserts from-message returns `Untitled` + schedules background derivation.

## Unified Phase Verification

- `pnpm lint` / `pnpm typecheck` / `pnpm build`: exit 0.
- `pnpm test`: 95 passed, 2 skipped.

## Records

- Progress entry in `progress.md` (Phase 14); decision "Derive the homepage project title asynchronously" in `decisions.md`.
