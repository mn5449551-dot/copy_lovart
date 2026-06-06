# Phase 3: Backend API Foundation

## Current Context

- Previous phase result: Phase 1 passed. Phase 2 schema/RLS/storage migrations are applied and database-level owner isolation passed. Supabase Auth Anonymous Sign-Ins have been enabled in the dashboard, but local real-client verification still needs `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_ANON_KEY` in `.env`.
- Current codebase state: Next.js App Router scaffold exists with Supabase browser/server helpers, API service tests, repository abstractions, and Phase 3 route handlers.
- Specs read: `docs/specs/tech-design.md` §4.1-§4.6 and §6.3, `docs/specs/prd.md` project/conversation/message management rules, `docs/development/backend-first-plan.md` Phase 3 gate.

## Small Steps For This Phase

- [x] Step 1: Add a test runner and API unit test scripts.
- [x] Step 2: Write failing tests for stable API error responses and request parsing.
- [x] Step 3: Implement API response helpers using `{ code, message }` error shape.
- [x] Step 4: Write failing tests for project list/create/update/delete/restore service behavior against an in-memory repository.
- [x] Step 5: Implement project service functions with explicit owner validation and soft-delete filtering.
- [x] Step 6: Write failing tests for conversation and message skeleton service behavior.
- [x] Step 7: Implement conversation and message service functions without model calls.
- [x] Step 8: Add Next.js Route Handlers for Phase 3 routes using the service layer and Supabase session user.
- [x] Step 9: Run lint, typecheck, tests, and build.
- [x] Step 10: Update progress and verification records.

## Unified Phase Verification

Commands/checks to run after all small steps are complete:

- `pnpm test`
- `pnpm lint`
- `pnpm typecheck`
- `pnpm build`
- Route contract checks at handler/service level; real authenticated route smoke requires local Supabase env values.
- Confirm soft-deleted projects are excluded from normal lists.
- Confirm invalid ownership returns stable `code + message` errors.

## Progress Updates Required

- Add a Phase 3 progress entry in `docs/development/progress.md`.
- Record decisions if the API foundation introduces local abstractions.
- Add final verification results in `docs/development/verification-log.md`.
