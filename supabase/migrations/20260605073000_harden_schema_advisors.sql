revoke all on function public.cancel_active_tasks_on_project_soft_delete()
from public, anon, authenticated;

create index conversations_owner_idx
  on public.conversations (owner_id);

create index conversations_project_owner_idx
  on public.conversations (project_id, owner_id);

create index messages_owner_idx
  on public.messages (owner_id);

create index messages_conversation_owner_idx
  on public.messages (conversation_id, owner_id);

create index attachments_owner_idx
  on public.attachments (owner_id);

create index attachments_message_owner_idx
  on public.attachments (message_id, owner_id);

create index generation_tasks_owner_idx
  on public.generation_tasks (owner_id);

create index generation_tasks_project_owner_idx
  on public.generation_tasks (project_id, owner_id);

create index generation_tasks_conversation_owner_idx
  on public.generation_tasks (conversation_id, owner_id);

create index generation_tasks_message_owner_idx
  on public.generation_tasks (message_id, owner_id);

create index generation_tasks_result_asset_idx
  on public.generation_tasks (result_asset_id);

create index generated_assets_owner_idx
  on public.generated_assets (owner_id);

create index generated_assets_project_owner_idx
  on public.generated_assets (project_id, owner_id);

create index canvas_elements_owner_idx
  on public.canvas_elements (owner_id);

create index canvas_elements_project_owner_idx
  on public.canvas_elements (project_id, owner_id);

create index canvas_elements_asset_owner_idx
  on public.canvas_elements (asset_id, owner_id);

create index projects_cover_asset_idx
  on public.projects (cover_asset_id);
