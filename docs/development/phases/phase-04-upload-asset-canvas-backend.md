# Phase 4: Upload, Asset, And Canvas-Element Backend

## Current Context

- Previous phase result: Phase 3 passed. Real anonymous auth, Storage owner-prefix RLS, and authenticated API route smoke checks now pass.
- Current codebase state: Next.js App Router scaffold, Supabase schema, project/conversation/message APIs, service-layer tests, Supabase repository, and browser smoke script exist.
- Specs read: `docs/specs/tech-design.md` §3 generated asset/canvas element data model, §4.5 file/canvas APIs, §5.6 attachment signed URLs; `docs/specs/prd.md` generated asset vs canvas element behavior.

## Small Steps For This Phase

- [x] Step 1: Extend API row/repository types for attachments, generated assets, and canvas elements.
- [x] Step 2: Write failing tests for upload signing validation: mime type, size, and owner-prefixed path response.
- [x] Step 3: Implement upload signing service and route handler without exposing signed URL contents in logs.
- [x] Step 4: Write failing tests for generated asset list and download authorization behavior.
- [x] Step 5: Implement asset service/repository methods and signed download route.
- [x] Step 6: Write failing tests for canvas element create/put-back, update geometry/z-index, and delete-preserves-asset behavior.
- [x] Step 7: Implement canvas element service/repository methods and route handlers.
- [x] Step 8: Add Supabase repository support for attachments, generated assets, canvas elements, and Storage signed URLs.
- [x] Step 9: Extend browser/API smoke coverage for upload signing and asset/element lifecycle where possible without real generation.
- [x] Step 10: Run lint, typecheck, tests, build, and update progress/verification records.

## Unified Phase Verification

Commands/checks to run after all small steps are complete:

- `pnpm test`
- `pnpm lint`
- `pnpm typecheck`
- `pnpm build`
- Real authenticated route smoke for upload signing acceptance/rejection.
- Backend asset/element contract checks proving deleting an element preserves its generated asset and put-back creates a new element.

## Progress Updates Required

- Add a Phase 4 progress entry in `docs/development/progress.md`.
- Record non-trivial API/storage decisions in `docs/development/decisions.md`.
- Add final verification results in `docs/development/verification-log.md`.
