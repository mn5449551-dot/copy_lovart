# Phase 2: Supabase Schema And Security

## Current Context

- Previous phase result: Phase 1 passed. The repository now has a runnable Next.js App Router scaffold, Supabase helpers, pnpm scripts, and a Lovart workspace entry page.
- Current codebase state: no business database migrations exist yet. Supabase project `copy_lovart` is active with project ref `your-supabase-project-ref`.
- Specs read: `docs/specs/tech-design.md` §3.2/§3.3/§5.6/§7.2, `docs/specs/models-api.md` §8, `docs/specs/agent-design.md` §3.4, `docs/specs/prd.md` canvas/generation/task rules.
- Supabase docs checked: Storage RLS uses policies on `storage.objects`; path prefix can be checked with `storage.foldername(name)[1]`.

## Small Steps For This Phase

- [x] Step 1: Create a Supabase migration under `supabase/migrations/` for core business tables.
- [x] Step 2: Add constraints for roles, task statuses, provider names, attachment mime/size, project title length, canvas dimensions, and active task uniqueness.
- [x] Step 3: Add RLS policies for all business tables using direct `owner_id = auth.uid()` checks.
- [x] Step 4: Add private `attachments` and `generated` storage buckets and path-prefix storage policies.
- [x] Step 5: Apply the migration to Supabase project `your-supabase-project-ref`.
- [x] Step 6: Verify table definitions, RLS enablement, private buckets, and unique active task index from Supabase.
- [x] Step 7: Verify owner isolation with authenticated-role JWT claims through SQL checks.
- [x] Step 8: Record Phase 2 verification in `docs/development/verification-log.md` and update `docs/development/progress.md`.

## Blocked Gate Item

- Supabase Auth anonymous sign-ins are disabled at the project configuration level.
- Current Supabase MCP tools do not expose an auth-provider configuration update endpoint.
- Required action before Phase 2 can fully pass: enable Anonymous Sign-Ins in the Supabase Dashboard for project `your-supabase-project-ref`, then rerun real client anonymous-auth and storage verification.

## Unified Phase Verification

Commands/checks to run after all small steps are complete:

- Apply migration with Supabase MCP `apply_migration`.
- List tables in `public` with verbose details.
- Query `pg_policies` and `pg_indexes` for RLS policies and active-task uniqueness.
- Query `storage.buckets` and `storage.objects` policies.
- Use SQL impersonation with two fake authenticated JWT subjects to confirm owner can see own rows and another owner cannot.
- Attempt duplicate `pending` task insert for the same project and confirm the partial unique index rejects it.

## Progress Updates Required

- Add a Phase 2 progress entry in `docs/development/progress.md`.
- Record any schema decisions that intentionally go beyond the source specs.
- Add final verification results in `docs/development/verification-log.md`.
