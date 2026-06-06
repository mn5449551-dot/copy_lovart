# Pending migrations (review + apply manually)

These SQL files are **drafts** that tighten security/data-integrity. They are kept
out of `supabase/migrations/` on purpose so they are **not auto-applied** by
`supabase db push`. They could not be verified against a live Supabase from the
build environment, so they must be reviewed, applied, and verified by hand.

To apply one: review it, copy it into `supabase/migrations/` with a fresh
timestamp (or run it in the SQL editor), then run the verification checklist below.

## 20260605_harden_generated_writes_and_owner_fks.sql

Two independent changes:

1. **Generated-asset writes become service-role only.** Drops the owner
   INSERT/UPDATE/DELETE policies on `public.generated_assets` (keeps owner SELECT).
   After this, anonymous/authenticated clients can no longer forge or delete
   generated-asset rows directly; only the background generation flow (running
   under the service-role key) can. **Prerequisite:** set `SUPABASE_SERVICE_ROLE_KEY`
   so `lib/supabase/service-role.ts` is active — otherwise background generation,
   which would fall back to the user client, will be blocked by these policies.

2. **Owner-scoped composite FKs for the circular references**
   (`generated_assets.task_id`, `projects.cover_asset_id`,
   `generation_tasks.result_asset_id`). Adds a `(id, owner_id)` unique key on
   `generation_tasks` and rewrites the three single-column FKs as composite
   `(x_id, owner_id)` FKs so a row can never reference another owner's asset/task.

### Verification checklist (run against a real project)

- [ ] `SUPABASE_SERVICE_ROLE_KEY` is set in the deployment env.
- [ ] Background generation still creates `generated_assets` + `canvas_elements`
      (succeeds via service-role).
- [ ] A direct `insert`/`update`/`delete` on `generated_assets` from an anon
      client is rejected by RLS.
- [ ] Canvas element create/move/delete/put-back still works from the user client
      (canvas_elements policies are unchanged).
- [ ] Cancel/retry still work from the user client (generation_tasks policies are
      unchanged).
- [ ] Soft-delete → restore still works; covers/cover_asset_id still resolve.
- [ ] Supabase security + performance advisors show no new lints.
