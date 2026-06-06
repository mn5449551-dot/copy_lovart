import type { SupabaseClient } from "@supabase/supabase-js";
import { ApiError } from "./errors";
import type {
  AttachmentRow,
  CanvasElementRow,
  ConversationRow,
  GeneratedAssetRow,
  GenerationTaskRow,
  LovartRepository,
  MessageRow,
  ProjectListOptions,
  ProjectListResult,
  ProjectRow
} from "./types";

export class SupabaseLovartRepository implements LovartRepository {
  constructor(private readonly supabase: SupabaseClient) {}

  async listProjects(
    ownerId: string,
    options: Required<ProjectListOptions>
  ): Promise<ProjectListResult> {
    let query = this.supabase
      .from("projects")
      .select("*")
      .eq("owner_id", ownerId)
      .is("deleted_at", null)
      .order("updated_at", { ascending: false })
      .order("id", { ascending: false })
      .limit(options.limit + 1);

    if (options.cursor) {
      const [updatedAt, id] = options.cursor.split("|");
      query = query.or(`updated_at.lt.${updatedAt},and(updated_at.eq.${updatedAt},id.lt.${id})`);
    }

    const { data, error } = await query;
    const rows = requireRows<ProjectRow>(data, error);
    const items = rows.slice(0, options.limit);

    return {
      items,
      nextCursor:
        rows.length > options.limit && items.length > 0
          ? encodeProjectCursor(items[items.length - 1])
          : null
    };
  }

  async createProject(
    input: Pick<ProjectRow, "owner_id" | "title" | "canvas_background" | "selected_model">
  ): Promise<ProjectRow> {
    const { data, error } = await this.supabase
      .from("projects")
      .insert(input)
      .select("*")
      .single();

    return requireSingle<ProjectRow>(data, error);
  }

  async findProjectByOwner(
    ownerId: string,
    projectId: string,
    options: { includeDeleted?: boolean } = {}
  ): Promise<ProjectRow | null> {
    let query = this.supabase
      .from("projects")
      .select("*")
      .eq("owner_id", ownerId)
      .eq("id", projectId);

    if (!options.includeDeleted) {
      query = query.is("deleted_at", null);
    }

    const { data, error } = await query.maybeSingle();

    return requireMaybe<ProjectRow>(data, error);
  }

  async updateProject(
    ownerId: string,
    projectId: string,
    patch: Partial<
      Pick<
        ProjectRow,
        "title" | "cover_asset_id" | "canvas_background" | "selected_model" | "deleted_at"
      >
    >
  ): Promise<ProjectRow | null> {
    const { data, error } = await this.supabase
      .from("projects")
      .update(patch)
      .eq("owner_id", ownerId)
      .eq("id", projectId)
      .select("*")
      .maybeSingle();

    return requireMaybe<ProjectRow>(data, error);
  }

  async updateProjectTitleIfUntitled(
    ownerId: string,
    projectId: string,
    title: string
  ): Promise<ProjectRow | null> {
    const { data, error } = await this.supabase
      .from("projects")
      .update({ title })
      .eq("owner_id", ownerId)
      .eq("id", projectId)
      .eq("title", "Untitled")
      .select("*")
      .maybeSingle();

    const updated = requireMaybe<ProjectRow>(data, error);

    if (updated) {
      return updated;
    }

    return this.findProjectByOwner(ownerId, projectId, { includeDeleted: true });
  }

  async touchProject(ownerId: string, projectId: string): Promise<ProjectRow | null> {
    // Bump updated_at with a concrete column write. An empty PostgREST update has
    // no SET clause and would be rejected, so we set updated_at explicitly; the
    // BEFORE UPDATE trigger then refreshes it to now() as well.
    const { data, error } = await this.supabase
      .from("projects")
      .update({ updated_at: new Date().toISOString() })
      .eq("owner_id", ownerId)
      .eq("id", projectId)
      .select("*")
      .maybeSingle();

    return requireMaybe<ProjectRow>(data, error);
  }

  async listConversations(
    ownerId: string,
    projectId: string,
    options: { q?: string | null } = {}
  ): Promise<ConversationRow[]> {
    let query = this.supabase
      .from("conversations")
      .select("*")
      .eq("owner_id", ownerId)
      .eq("project_id", projectId)
      .order("created_at", { ascending: false });

    if (options.q) {
      query = query.ilike("title", `%${options.q}%`);
    }

    const { data, error } = await query;

    return requireRows<ConversationRow>(data, error);
  }

  async createConversation(
    input: Pick<ConversationRow, "owner_id" | "project_id" | "title" | "thinking_mode">
  ): Promise<ConversationRow> {
    const { data, error } = await this.supabase
      .from("conversations")
      .insert(input)
      .select("*")
      .single();

    return requireSingle<ConversationRow>(data, error);
  }

  async findConversationByOwner(
    ownerId: string,
    conversationId: string
  ): Promise<ConversationRow | null> {
    const { data, error } = await this.supabase
      .from("conversations")
      .select("*")
      .eq("owner_id", ownerId)
      .eq("id", conversationId)
      .maybeSingle();

    return requireMaybe<ConversationRow>(data, error);
  }

  async updateConversationTitleIfUnset(
    ownerId: string,
    conversationId: string,
    title: string
  ): Promise<ConversationRow | null> {
    const existing = await this.findConversationByOwner(ownerId, conversationId);

    if (!existing) {
      return null;
    }

    if (existing.title && existing.title !== "新对话") {
      return existing;
    }

    const { data, error } = await this.supabase
      .from("conversations")
      .update({ title })
      .eq("owner_id", ownerId)
      .eq("id", conversationId)
      .select("*")
      .maybeSingle();

    return requireMaybe<ConversationRow>(data, error);
  }

  async listMessages(ownerId: string, conversationId: string): Promise<MessageRow[]> {
    const { data, error } = await this.supabase
      .from("messages")
      .select("*")
      .eq("owner_id", ownerId)
      .eq("conversation_id", conversationId)
      .order("created_at", { ascending: true });

    return requireRows<MessageRow>(data, error);
  }

  async createMessage(
    input: Pick<
      MessageRow,
      | "owner_id"
      | "conversation_id"
      | "role"
      | "content"
      | "model"
      | "thinking_content"
      | "thinking_seconds"
    >
  ): Promise<MessageRow> {
    const { data, error } = await this.supabase
      .from("messages")
      .insert(input)
      .select("*")
      .single();

    return requireSingle<MessageRow>(data, error);
  }

  async updateMessage(
    ownerId: string,
    messageId: string,
    patch: Partial<
      Pick<MessageRow, "content" | "model" | "thinking_content" | "thinking_seconds">
    >
  ): Promise<MessageRow | null> {
    const { data, error } = await this.supabase
      .from("messages")
      .update(patch)
      .eq("owner_id", ownerId)
      .eq("id", messageId)
      .select("*")
      .maybeSingle();

    return requireMaybe<MessageRow>(data, error);
  }

  async createAttachments(
    input: Array<
      Pick<
        AttachmentRow,
        | "owner_id"
        | "message_id"
        | "storage_path"
        | "mime_type"
        | "file_size"
        | "width"
        | "height"
      >
    >
  ): Promise<AttachmentRow[]> {
    if (input.length === 0) {
      return [];
    }

    const { data, error } = await this.supabase
      .from("attachments")
      .insert(input)
      .select("*");

    return requireRows<AttachmentRow>(data, error);
  }

  async listAttachments(ownerId: string, messageId: string): Promise<AttachmentRow[]> {
    const { data, error } = await this.supabase
      .from("attachments")
      .select("*")
      .eq("owner_id", ownerId)
      .eq("message_id", messageId)
      .order("created_at", { ascending: true });

    return requireRows<AttachmentRow>(data, error);
  }

  async listAttachmentsByMessageIds(
    ownerId: string,
    messageIds: string[]
  ): Promise<AttachmentRow[]> {
    if (messageIds.length === 0) {
      return [];
    }

    const { data, error } = await this.supabase
      .from("attachments")
      .select("*")
      .eq("owner_id", ownerId)
      .in("message_id", messageIds)
      .order("created_at", { ascending: true });

    return requireRows<AttachmentRow>(data, error);
  }

  async createGenerationTask(
    input: Pick<
      GenerationTaskRow,
      | "owner_id"
      | "project_id"
      | "conversation_id"
      | "message_id"
      | "status"
      | "model"
      | "thinking_mode"
      | "prompt"
      | "input_refs"
      | "provider"
      | "estimated_seconds"
    >
  ): Promise<GenerationTaskRow> {
    const { data, error } = await this.supabase
      .from("generation_tasks")
      .insert(input)
      .select("*")
      .single();

    // The partial unique index allows only one active task per project. When two
    // sends race past the pre-check, the loser violates it (23505); surface the
    // contractual task_in_progress conflict instead of a generic 500.
    if (isUniqueViolation(error)) {
      throw new ApiError(
        "task_in_progress",
        "A generation task is already in progress",
        409
      );
    }

    return requireSingle<GenerationTaskRow>(data, error);
  }

  async findActiveGenerationTaskByProject(
    ownerId: string,
    projectId: string
  ): Promise<GenerationTaskRow | null> {
    const { data, error } = await this.supabase
      .from("generation_tasks")
      .select("*")
      .eq("owner_id", ownerId)
      .eq("project_id", projectId)
      .in("status", ["pending", "running"])
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();

    return requireMaybe<GenerationTaskRow>(data, error);
  }

  async findGenerationTaskByOwner(
    ownerId: string,
    taskId: string
  ): Promise<GenerationTaskRow | null> {
    const { data, error } = await this.supabase
      .from("generation_tasks")
      .select("*")
      .eq("owner_id", ownerId)
      .eq("id", taskId)
      .maybeSingle();

    return requireMaybe<GenerationTaskRow>(data, error);
  }

  async listGenerationTasksByConversation(
    ownerId: string,
    conversationId: string
  ): Promise<GenerationTaskRow[]> {
    const { data, error } = await this.supabase
      .from("generation_tasks")
      .select("*")
      .eq("owner_id", ownerId)
      .eq("conversation_id", conversationId)
      .order("created_at", { ascending: true });

    return requireRows<GenerationTaskRow>(data, error);
  }

  async updateGenerationTask(
    ownerId: string,
    taskId: string,
    patch: Partial<
      Pick<
        GenerationTaskRow,
        | "status"
        | "provider_request_id"
        | "estimated_seconds"
        | "error_code"
        | "error_message"
        | "result_asset_id"
        | "started_at"
        | "finished_at"
      >
    >
  ): Promise<GenerationTaskRow | null> {
    const { data, error } = await this.supabase
      .from("generation_tasks")
      .update(patch)
      .eq("owner_id", ownerId)
      .eq("id", taskId)
      .select("*")
      .maybeSingle();

    return requireMaybe<GenerationTaskRow>(data, error);
  }

  async updateGenerationTaskIfStatus(
    ownerId: string,
    taskId: string,
    expectedStatus: GenerationTaskRow["status"],
    patch: Partial<
      Pick<
        GenerationTaskRow,
        | "status"
        | "provider_request_id"
        | "estimated_seconds"
        | "error_code"
        | "error_message"
        | "result_asset_id"
        | "started_at"
        | "finished_at"
      >
    >
  ): Promise<GenerationTaskRow | null> {
    const { data, error } = await this.supabase
      .from("generation_tasks")
      .update(patch)
      .eq("owner_id", ownerId)
      .eq("id", taskId)
      .eq("status", expectedStatus)
      .select("*")
      .maybeSingle();

    return requireMaybe<GenerationTaskRow>(data, error);
  }

  async createSignedUploadUrl(bucket: string, path: string): Promise<string> {
    const { data, error } = await this.supabase.storage
      .from(bucket)
      .createSignedUploadUrl(path);

    if (error || !data?.signedUrl) {
      throw storageError();
    }

    return data.signedUrl;
  }

  async createSignedDownloadUrl(
    bucket: string,
    path: string,
    expiresIn: number
  ): Promise<string> {
    const { data, error } = await this.supabase.storage
      .from(bucket)
      .createSignedUrl(path, expiresIn);

    if (error || !data?.signedUrl) {
      throw storageError();
    }

    return data.signedUrl;
  }

  async createGeneratedAsset(
    input: Pick<
      GeneratedAssetRow,
      | "owner_id"
      | "project_id"
      | "task_id"
      | "name"
      | "storage_path"
      | "mime_type"
      | "width"
      | "height"
      | "file_size"
    >
  ): Promise<GeneratedAssetRow> {
    const { data, error } = await this.supabase
      .from("generated_assets")
      .insert(input)
      .select("*")
      .single();

    return requireSingle<GeneratedAssetRow>(data, error);
  }

  async listGeneratedAssets(
    ownerId: string,
    projectId: string
  ): Promise<GeneratedAssetRow[]> {
    const { data, error } = await this.supabase
      .from("generated_assets")
      .select("*")
      .eq("owner_id", ownerId)
      .eq("project_id", projectId)
      .order("created_at", { ascending: false });

    return requireRows<GeneratedAssetRow>(data, error);
  }

  async findGeneratedAssetByOwner(
    ownerId: string,
    assetId: string
  ): Promise<GeneratedAssetRow | null> {
    const { data, error } = await this.supabase
      .from("generated_assets")
      .select("*")
      .eq("owner_id", ownerId)
      .eq("id", assetId)
      .maybeSingle();

    return requireMaybe<GeneratedAssetRow>(data, error);
  }

  async deleteGeneratedAsset(ownerId: string, assetId: string): Promise<boolean> {
    const { error } = await this.supabase
      .from("generated_assets")
      .delete()
      .eq("owner_id", ownerId)
      .eq("id", assetId);

    if (error) {
      throw databaseError();
    }

    return true;
  }

  async listCanvasElements(ownerId: string, projectId: string): Promise<CanvasElementRow[]> {
    const { data, error } = await this.supabase
      .from("canvas_elements")
      .select("*")
      .eq("owner_id", ownerId)
      .eq("project_id", projectId)
      .order("z_index", { ascending: true })
      .order("created_at", { ascending: true });

    return requireRows<CanvasElementRow>(data, error).map((row) => ({
      ...row,
      x: Number(row.x),
      y: Number(row.y),
      width: Number(row.width),
      height: Number(row.height)
    }));
  }

  async createCanvasElement(
    input: Pick<
      CanvasElementRow,
      "owner_id" | "project_id" | "asset_id" | "x" | "y" | "width" | "height" | "z_index"
    >
  ): Promise<CanvasElementRow> {
    const { data, error } = await this.supabase
      .from("canvas_elements")
      .insert(input)
      .select("*")
      .single();

    return normalizeCanvasElement(requireSingle<CanvasElementRow>(data, error));
  }

  async findCanvasElementByOwner(
    ownerId: string,
    elementId: string
  ): Promise<CanvasElementRow | null> {
    const { data, error } = await this.supabase
      .from("canvas_elements")
      .select("*")
      .eq("owner_id", ownerId)
      .eq("id", elementId)
      .maybeSingle();

    const row = requireMaybe<CanvasElementRow>(data, error);

    return row ? normalizeCanvasElement(row) : null;
  }

  async updateCanvasElement(
    ownerId: string,
    elementId: string,
    patch: Partial<Pick<CanvasElementRow, "x" | "y" | "width" | "height" | "z_index">>
  ): Promise<CanvasElementRow | null> {
    const { data, error } = await this.supabase
      .from("canvas_elements")
      .update(patch)
      .eq("owner_id", ownerId)
      .eq("id", elementId)
      .select("*")
      .maybeSingle();

    const row = requireMaybe<CanvasElementRow>(data, error);

    return row ? normalizeCanvasElement(row) : null;
  }

  async deleteCanvasElement(ownerId: string, elementId: string): Promise<boolean> {
    const { error } = await this.supabase
      .from("canvas_elements")
      .delete()
      .eq("owner_id", ownerId)
      .eq("id", elementId);

    if (error) {
      throw databaseError();
    }

    return true;
  }
}

function encodeProjectCursor(project: ProjectRow) {
  return `${project.updated_at}|${project.id}`;
}

function requireRows<T>(data: unknown, error: unknown) {
  if (error) {
    throw databaseError();
  }

  return (data ?? []) as T[];
}

function requireSingle<T>(data: unknown, error: unknown) {
  if (error || !data) {
    throw databaseError();
  }

  return data as T;
}

function requireMaybe<T>(data: unknown, error: unknown) {
  if (error) {
    throw databaseError();
  }

  return (data ?? null) as T | null;
}

function isUniqueViolation(error: unknown) {
  return (
    typeof error === "object" &&
    error !== null &&
    (error as { code?: unknown }).code === "23505"
  );
}

function databaseError() {
  return new ApiError("database_error", "Database operation failed", 500);
}

function storageError() {
  return new ApiError("storage_error", "Storage operation failed", 500);
}

function normalizeCanvasElement(row: CanvasElementRow): CanvasElementRow {
  return {
    ...row,
    x: Number(row.x),
    y: Number(row.y),
    width: Number(row.width),
    height: Number(row.height)
  };
}
