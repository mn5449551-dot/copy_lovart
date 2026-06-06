# Phase 8: Frontend Shell And API Wiring

## Current Context

- Previous phase result: Phase 7 passed. Backend message orchestration, task polling/cancel/retry, background execution, generated assets, and route smoke are in place.
- Current codebase state: The app has a single static `LovartHome` client component. Home recent projects are hardcoded, the prompt form only changes local state, and there are no `/projects` or `/projects/:id` frontend routes.
- Specs read: `docs/specs/prd.md` page IA and Home/Canvas/Projects sections; `docs/specs/tech-design.md` API routes and frontend stack; `docs/development/backend-first-plan.md` Phase 8 gate.

## Small Steps For This Phase

- [x] Step 1: Add frontend API client tests for stable request/response handling, project pagination, message sends, task polling/cancel/retry, and upload signing.
- [x] Step 2: Implement frontend API client and shared upload validation helpers.
- [x] Step 3: Replace hardcoded home data with anonymous-session-gated React Query loading for recent projects and enabled model options.
- [x] Step 4: Wire home prompt submission, attachment signing/upload, thinking toggle, model selector, new blank project, and navigation to canvas route.
- [x] Step 5: Add `/projects` page shell with project grid, pagination/load-more, rename, delete, batch delete, and undo restore.
- [x] Step 6: Add `/projects/[projectId]` canvas shell with project title editing, shared canvas placeholder from persisted elements, conversation list/messages, send form, and task state display with cancel/retry.
- [x] Step 7: Add browser smoke checks for Home, Projects, Canvas, loading/empty/basic task states, and no marketing landing page.
- [x] Step 8: Run lint, typecheck, tests, build, browser smoke, and update progress/verification records.

## Unified Phase Verification

Commands/checks to run after all small steps are complete:

- `pnpm test`
- `pnpm lint`
- `pnpm typecheck`
- `pnpm build`
- Browser smoke against local dev server for Home, Projects, Canvas shell navigation and data loading.

## Progress Updates Required

- Update `docs/development/progress.md` current phase and Phase 8 entry.
- Record frontend routing/data-wiring decisions in `docs/development/decisions.md` if needed.
- Add final Phase 8 verification results in `docs/development/verification-log.md`.
