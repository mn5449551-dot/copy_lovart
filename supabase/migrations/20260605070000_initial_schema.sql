create extension if not exists pgcrypto;

create or replace function public.set_updated_at()
returns trigger
language plpgsql
security invoker
set search_path = public
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

create table public.projects (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  title text not null default 'Untitled',
  cover_asset_id uuid null,
  canvas_background text not null default '#F5F5F5',
  selected_model text not null default 'gpt-image-2-vip',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz null,
  constraint projects_owner_pair_unique unique (id, owner_id),
  constraint projects_title_length check (
    char_length(title) between 1 and 50
  ),
  constraint projects_canvas_background_hex check (
    canvas_background ~ '^#[0-9A-Fa-f]{6}$'
  )
);

create table public.conversations (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  project_id uuid not null,
  title text null,
  thinking_mode boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint conversations_owner_pair_unique unique (id, owner_id),
  constraint conversations_project_owner_fk foreign key (project_id, owner_id)
    references public.projects(id, owner_id)
    on delete restrict,
  constraint conversations_title_length check (
    title is null or char_length(title) between 1 and 80
  )
);

create table public.messages (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  conversation_id uuid not null,
  role text not null,
  content text not null default '',
  model text null,
  thinking_content text null,
  thinking_seconds integer null,
  created_at timestamptz not null default now(),
  constraint messages_owner_pair_unique unique (id, owner_id),
  constraint messages_conversation_owner_fk foreign key (conversation_id, owner_id)
    references public.conversations(id, owner_id)
    on delete restrict,
  constraint messages_role_check check (role in ('user', 'assistant')),
  constraint messages_thinking_seconds_nonnegative check (
    thinking_seconds is null or thinking_seconds >= 0
  )
);

create table public.attachments (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  message_id uuid not null,
  storage_path text not null,
  mime_type text not null,
  file_size bigint not null,
  width integer null,
  height integer null,
  created_at timestamptz not null default now(),
  constraint attachments_message_owner_fk foreign key (message_id, owner_id)
    references public.messages(id, owner_id)
    on delete restrict,
  constraint attachments_storage_path_unique unique (storage_path),
  constraint attachments_mime_type_check check (
    mime_type in ('image/jpeg', 'image/png', 'image/webp')
  ),
  constraint attachments_file_size_check check (
    file_size > 0 and file_size <= 10485760
  ),
  constraint attachments_dimensions_check check (
    (width is null or width > 0) and (height is null or height > 0)
  )
);

create table public.generation_tasks (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  project_id uuid not null,
  conversation_id uuid not null,
  message_id uuid not null,
  status text not null default 'pending',
  model text not null,
  thinking_mode boolean not null default false,
  prompt text not null,
  input_refs jsonb not null default '{}'::jsonb,
  provider text not null,
  provider_request_id text null,
  estimated_seconds integer null,
  error_code text null,
  error_message text null,
  result_asset_id uuid null,
  started_at timestamptz null,
  finished_at timestamptz null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint generation_tasks_owner_pair_unique unique (id, owner_id),
  constraint generation_tasks_message_unique unique (message_id),
  constraint generation_tasks_project_owner_fk foreign key (project_id, owner_id)
    references public.projects(id, owner_id)
    on delete restrict,
  constraint generation_tasks_conversation_owner_fk foreign key (conversation_id, owner_id)
    references public.conversations(id, owner_id)
    on delete restrict,
  constraint generation_tasks_message_owner_fk foreign key (message_id, owner_id)
    references public.messages(id, owner_id)
    on delete restrict,
  constraint generation_tasks_status_check check (
    status in ('pending', 'running', 'succeeded', 'failed', 'canceled')
  ),
  constraint generation_tasks_provider_check check (
    provider in ('laozhang', 'laozhang-gemini-native')
  ),
  constraint generation_tasks_estimated_seconds_check check (
    estimated_seconds is null or estimated_seconds > 0
  )
);

create table public.generated_assets (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  project_id uuid not null,
  task_id uuid null,
  name text not null default 'Generated image',
  storage_path text not null,
  mime_type text not null,
  width integer not null,
  height integer not null,
  file_size bigint not null,
  created_at timestamptz not null default now(),
  constraint generated_assets_owner_pair_unique unique (id, owner_id),
  constraint generated_assets_task_unique unique (task_id),
  constraint generated_assets_project_owner_fk foreign key (project_id, owner_id)
    references public.projects(id, owner_id)
    on delete restrict,
  constraint generated_assets_task_fk foreign key (task_id)
    references public.generation_tasks(id)
    on delete set null,
  constraint generated_assets_storage_path_unique unique (storage_path),
  constraint generated_assets_name_length check (
    char_length(name) between 1 and 120
  ),
  constraint generated_assets_mime_type_check check (
    mime_type in ('image/jpeg', 'image/png', 'image/webp')
  ),
  constraint generated_assets_dimensions_check check (
    width > 0 and height > 0
  ),
  constraint generated_assets_file_size_check check (
    file_size > 0
  )
);

create table public.canvas_elements (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  project_id uuid not null,
  asset_id uuid not null,
  x numeric not null default 0,
  y numeric not null default 0,
  width numeric not null,
  height numeric not null,
  z_index integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint canvas_elements_project_owner_fk foreign key (project_id, owner_id)
    references public.projects(id, owner_id)
    on delete restrict,
  constraint canvas_elements_asset_owner_fk foreign key (asset_id, owner_id)
    references public.generated_assets(id, owner_id)
    on delete restrict,
  constraint canvas_elements_dimensions_check check (
    width > 0 and height > 0
  )
);

alter table public.projects
  add constraint projects_cover_asset_fk foreign key (cover_asset_id)
  references public.generated_assets(id)
  on delete set null;

alter table public.generation_tasks
  add constraint generation_tasks_result_asset_fk foreign key (result_asset_id)
  references public.generated_assets(id)
  on delete set null;

create index projects_owner_updated_idx
  on public.projects (owner_id, updated_at desc)
  where deleted_at is null;

create index projects_owner_deleted_idx
  on public.projects (owner_id, deleted_at)
  where deleted_at is not null;

create index conversations_project_created_idx
  on public.conversations (project_id, created_at desc);

create index messages_conversation_created_idx
  on public.messages (conversation_id, created_at asc);

create index attachments_message_idx
  on public.attachments (message_id);

create index generation_tasks_project_status_idx
  on public.generation_tasks (project_id, status, updated_at desc);

create unique index generation_tasks_one_active_per_project_idx
  on public.generation_tasks (project_id)
  where status in ('pending', 'running');

create index generated_assets_project_created_idx
  on public.generated_assets (project_id, created_at desc);

create index canvas_elements_project_z_idx
  on public.canvas_elements (project_id, z_index asc, created_at asc);

create trigger set_projects_updated_at
  before update on public.projects
  for each row execute function public.set_updated_at();

create trigger set_conversations_updated_at
  before update on public.conversations
  for each row execute function public.set_updated_at();

create trigger set_generation_tasks_updated_at
  before update on public.generation_tasks
  for each row execute function public.set_updated_at();

create trigger set_canvas_elements_updated_at
  before update on public.canvas_elements
  for each row execute function public.set_updated_at();

create or replace function public.cancel_active_tasks_on_project_soft_delete()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.deleted_at is not null and old.deleted_at is null then
    update public.generation_tasks
    set
      status = 'canceled',
      finished_at = coalesce(finished_at, now()),
      error_code = coalesce(error_code, 'project_deleted'),
      error_message = coalesce(error_message, 'Project was deleted while generation was active.')
    where project_id = new.id
      and status in ('pending', 'running');
  end if;

  return new;
end;
$$;

create trigger cancel_active_tasks_on_project_soft_delete
  after update of deleted_at on public.projects
  for each row execute function public.cancel_active_tasks_on_project_soft_delete();

alter table public.projects enable row level security;
alter table public.conversations enable row level security;
alter table public.messages enable row level security;
alter table public.attachments enable row level security;
alter table public.generation_tasks enable row level security;
alter table public.generated_assets enable row level security;
alter table public.canvas_elements enable row level security;

create policy projects_select_own
  on public.projects for select
  to authenticated
  using (owner_id = (select auth.uid()));

create policy projects_insert_own
  on public.projects for insert
  to authenticated
  with check (owner_id = (select auth.uid()));

create policy projects_update_own
  on public.projects for update
  to authenticated
  using (owner_id = (select auth.uid()))
  with check (owner_id = (select auth.uid()));

create policy projects_delete_own
  on public.projects for delete
  to authenticated
  using (owner_id = (select auth.uid()));

create policy conversations_select_own
  on public.conversations for select
  to authenticated
  using (owner_id = (select auth.uid()));

create policy conversations_insert_own
  on public.conversations for insert
  to authenticated
  with check (owner_id = (select auth.uid()));

create policy conversations_update_own
  on public.conversations for update
  to authenticated
  using (owner_id = (select auth.uid()))
  with check (owner_id = (select auth.uid()));

create policy conversations_delete_own
  on public.conversations for delete
  to authenticated
  using (owner_id = (select auth.uid()));

create policy messages_select_own
  on public.messages for select
  to authenticated
  using (owner_id = (select auth.uid()));

create policy messages_insert_own
  on public.messages for insert
  to authenticated
  with check (owner_id = (select auth.uid()));

create policy messages_update_own
  on public.messages for update
  to authenticated
  using (owner_id = (select auth.uid()))
  with check (owner_id = (select auth.uid()));

create policy messages_delete_own
  on public.messages for delete
  to authenticated
  using (owner_id = (select auth.uid()));

create policy attachments_select_own
  on public.attachments for select
  to authenticated
  using (owner_id = (select auth.uid()));

create policy attachments_insert_own
  on public.attachments for insert
  to authenticated
  with check (owner_id = (select auth.uid()));

create policy attachments_update_own
  on public.attachments for update
  to authenticated
  using (owner_id = (select auth.uid()))
  with check (owner_id = (select auth.uid()));

create policy attachments_delete_own
  on public.attachments for delete
  to authenticated
  using (owner_id = (select auth.uid()));

create policy generation_tasks_select_own
  on public.generation_tasks for select
  to authenticated
  using (owner_id = (select auth.uid()));

create policy generation_tasks_insert_own
  on public.generation_tasks for insert
  to authenticated
  with check (owner_id = (select auth.uid()));

create policy generation_tasks_update_own
  on public.generation_tasks for update
  to authenticated
  using (owner_id = (select auth.uid()))
  with check (owner_id = (select auth.uid()));

create policy generation_tasks_delete_own
  on public.generation_tasks for delete
  to authenticated
  using (owner_id = (select auth.uid()));

create policy generated_assets_select_own
  on public.generated_assets for select
  to authenticated
  using (owner_id = (select auth.uid()));

create policy generated_assets_insert_own
  on public.generated_assets for insert
  to authenticated
  with check (owner_id = (select auth.uid()));

create policy generated_assets_update_own
  on public.generated_assets for update
  to authenticated
  using (owner_id = (select auth.uid()))
  with check (owner_id = (select auth.uid()));

create policy generated_assets_delete_own
  on public.generated_assets for delete
  to authenticated
  using (owner_id = (select auth.uid()));

create policy canvas_elements_select_own
  on public.canvas_elements for select
  to authenticated
  using (owner_id = (select auth.uid()));

create policy canvas_elements_insert_own
  on public.canvas_elements for insert
  to authenticated
  with check (owner_id = (select auth.uid()));

create policy canvas_elements_update_own
  on public.canvas_elements for update
  to authenticated
  using (owner_id = (select auth.uid()))
  with check (owner_id = (select auth.uid()));

create policy canvas_elements_delete_own
  on public.canvas_elements for delete
  to authenticated
  using (owner_id = (select auth.uid()));

insert into storage.buckets (
  id,
  name,
  public,
  file_size_limit,
  allowed_mime_types
)
values
  (
    'attachments',
    'attachments',
    false,
    10485760,
    array['image/jpeg', 'image/png', 'image/webp']
  ),
  (
    'generated',
    'generated',
    false,
    26214400,
    array['image/jpeg', 'image/png', 'image/webp']
  )
on conflict (id) do update
set
  public = excluded.public,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

create policy storage_attachments_select_owner_prefix
  on storage.objects for select
  to authenticated
  using (
    bucket_id = 'attachments'
    and (storage.foldername(name))[1] = (select auth.uid()::text)
  );

create policy storage_attachments_insert_owner_prefix
  on storage.objects for insert
  to authenticated
  with check (
    bucket_id = 'attachments'
    and (storage.foldername(name))[1] = (select auth.uid()::text)
  );

create policy storage_attachments_update_owner_prefix
  on storage.objects for update
  to authenticated
  using (
    bucket_id = 'attachments'
    and (storage.foldername(name))[1] = (select auth.uid()::text)
  )
  with check (
    bucket_id = 'attachments'
    and (storage.foldername(name))[1] = (select auth.uid()::text)
  );

create policy storage_attachments_delete_owner_prefix
  on storage.objects for delete
  to authenticated
  using (
    bucket_id = 'attachments'
    and (storage.foldername(name))[1] = (select auth.uid()::text)
  );

create policy storage_generated_select_owner_prefix
  on storage.objects for select
  to authenticated
  using (
    bucket_id = 'generated'
    and (storage.foldername(name))[1] = (select auth.uid()::text)
  );

create policy storage_generated_insert_owner_prefix
  on storage.objects for insert
  to authenticated
  with check (
    bucket_id = 'generated'
    and (storage.foldername(name))[1] = (select auth.uid()::text)
  );

create policy storage_generated_update_owner_prefix
  on storage.objects for update
  to authenticated
  using (
    bucket_id = 'generated'
    and (storage.foldername(name))[1] = (select auth.uid()::text)
  )
  with check (
    bucket_id = 'generated'
    and (storage.foldername(name))[1] = (select auth.uid()::text)
  );

create policy storage_generated_delete_owner_prefix
  on storage.objects for delete
  to authenticated
  using (
    bucket_id = 'generated'
    and (storage.foldername(name))[1] = (select auth.uid()::text)
  );

grant usage on schema public to authenticated, service_role;
grant select, insert, update, delete on
  public.projects,
  public.conversations,
  public.messages,
  public.attachments,
  public.generation_tasks,
  public.generated_assets,
  public.canvas_elements
to authenticated;

grant all on
  public.projects,
  public.conversations,
  public.messages,
  public.attachments,
  public.generation_tasks,
  public.generated_assets,
  public.canvas_elements
to service_role;
