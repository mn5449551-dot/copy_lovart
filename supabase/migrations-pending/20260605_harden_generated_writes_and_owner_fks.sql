-- DRAFT — review + apply manually. NOT auto-applied (see README.md in this folder).
-- Two hardening changes; each section is independent and can be applied separately.
-- Prerequisite for section 1: SUPABASE_SERVICE_ROLE_KEY must be configured so the
-- background generation flow writes generated_assets via the service role.

begin;

-- 1) Generated-asset writes become service-role only.
--    Keep owner SELECT; drop owner INSERT/UPDATE/DELETE. The service role bypasses
--    RLS, so background generation (which scopes by owner_id in code) still works.
drop policy if exists generated_assets_insert_own on public.generated_assets;
drop policy if exists generated_assets_update_own on public.generated_assets;
drop policy if exists generated_assets_delete_own on public.generated_assets;
drop policy if exists storage_generated_insert_owner_prefix on storage.objects;
drop policy if exists storage_generated_update_owner_prefix on storage.objects;
drop policy if exists storage_generated_delete_owner_prefix on storage.objects;

-- 2) Owner-scoped composite FKs for the circular references so a row can never
--    point at another owner's asset/task. The current baseline already has
--    generation_tasks_owner_pair_unique; keep this draft safe if applied after
--    a partially divergent database.
do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conrelid = 'public.generation_tasks'::regclass
      and conname = 'generation_tasks_owner_pair_unique'
  ) then
    alter table public.generation_tasks
      add constraint generation_tasks_owner_pair_unique unique (id, owner_id);
  end if;
end $$;

-- generated_assets.task_id -> generation_tasks(id, owner_id)
alter table public.generated_assets
  drop constraint if exists generated_assets_task_fk;
alter table public.generated_assets
  drop constraint if exists generated_assets_task_owner_fk;
alter table public.generated_assets
  add constraint generated_assets_task_owner_fk
  foreign key (task_id, owner_id)
  references public.generation_tasks(id, owner_id)
  on delete set null (task_id);

-- projects.cover_asset_id -> generated_assets(id, owner_id)
alter table public.projects
  drop constraint if exists projects_cover_asset_fk;
alter table public.projects
  drop constraint if exists projects_cover_asset_owner_fk;
alter table public.projects
  add constraint projects_cover_asset_owner_fk
  foreign key (cover_asset_id, owner_id)
  references public.generated_assets(id, owner_id)
  on delete set null (cover_asset_id);

-- generation_tasks.result_asset_id -> generated_assets(id, owner_id)
alter table public.generation_tasks
  drop constraint if exists generation_tasks_result_asset_fk;
alter table public.generation_tasks
  drop constraint if exists generation_tasks_result_asset_owner_fk;
alter table public.generation_tasks
  add constraint generation_tasks_result_asset_owner_fk
  foreign key (result_asset_id, owner_id)
  references public.generated_assets(id, owner_id)
  on delete set null (result_asset_id);

commit;

-- NOTE: confirm the actual legacy single-column FK names with
-- `\d+ public.<table>` before applying if the live database has drifted.
