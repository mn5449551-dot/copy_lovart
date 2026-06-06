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

export class InMemoryLovartRepository implements LovartRepository {
  private sequence = 0;
  private readonly projects: ProjectRow[] = [];
  private readonly conversations: ConversationRow[] = [];
  private readonly messages: MessageRow[] = [];
  private readonly attachments: AttachmentRow[] = [];
  private readonly generationTasks: GenerationTaskRow[] = [];
  private readonly generatedAssets: GeneratedAssetRow[] = [];
  private readonly canvasElements: CanvasElementRow[] = [];

  async listProjects(
    ownerId: string,
    options: Required<ProjectListOptions>
  ): Promise<ProjectListResult> {
    const visible = this.projects
      .filter((project) => project.owner_id === ownerId && project.deleted_at === null)
      .sort(compareProjectsDesc);

    const afterCursor = options.cursor
      ? visible.filter((project) => compareCursor(project, options.cursor!) > 0)
      : visible;
    const items = afterCursor.slice(0, options.limit);
    const next = afterCursor.length > options.limit ? items.at(-1) : null;

    return {
      items,
      nextCursor: next ? encodeProjectCursor(next) : null
    };
  }

  async createProject(
    input: Pick<ProjectRow, "owner_id" | "title" | "canvas_background" | "selected_model">
  ): Promise<ProjectRow> {
    const now = this.now();
    const row: ProjectRow = {
      id: this.id("project"),
      owner_id: input.owner_id,
      title: input.title,
      cover_asset_id: null,
      canvas_background: input.canvas_background,
      selected_model: input.selected_model,
      created_at: now,
      updated_at: now,
      deleted_at: null
    };

    this.projects.push(row);
    return row;
  }

  async findProjectByOwner(
    ownerId: string,
    projectId: string,
    options: { includeDeleted?: boolean } = {}
  ) {
    return (
      this.projects.find(
        (project) =>
          project.id === projectId &&
          project.owner_id === ownerId &&
          (options.includeDeleted || project.deleted_at === null)
      ) ?? null
    );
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
  ) {
    const project = await this.findProjectByOwner(ownerId, projectId, {
      includeDeleted: true
    });

    if (!project) {
      return null;
    }

    Object.assign(project, patch, { updated_at: this.now() });
    return project;
  }

  async updateProjectTitleIfUntitled(
    ownerId: string,
    projectId: string,
    title: string
  ) {
    const project = await this.findProjectByOwner(ownerId, projectId, {
      includeDeleted: true
    });

    if (!project) {
      return null;
    }

    if (project.title !== "Untitled") {
      return project;
    }

    Object.assign(project, { title, updated_at: this.now() });
    return project;
  }

  async touchProject(ownerId: string, projectId: string) {
    const project = await this.findProjectByOwner(ownerId, projectId, {
      includeDeleted: true
    });

    if (!project) {
      return null;
    }

    Object.assign(project, { updated_at: this.now() });
    return project;
  }

  async listConversations(
    ownerId: string,
    projectId: string,
    options: { q?: string | null } = {}
  ) {
    const query = options.q?.trim().toLowerCase();

    return this.conversations
      .filter(
        (conversation) =>
          conversation.owner_id === ownerId &&
          conversation.project_id === projectId &&
          (!query || (conversation.title ?? "").toLowerCase().includes(query))
      )
      .sort((a, b) => b.created_at.localeCompare(a.created_at));
  }

  async createConversation(
    input: Pick<ConversationRow, "owner_id" | "project_id" | "title" | "thinking_mode">
  ) {
    const now = this.now();
    const row: ConversationRow = {
      id: this.id("conversation"),
      owner_id: input.owner_id,
      project_id: input.project_id,
      title: input.title,
      thinking_mode: input.thinking_mode,
      created_at: now,
      updated_at: now
    };

    this.conversations.push(row);
    return row;
  }

  async findConversationByOwner(ownerId: string, conversationId: string) {
    return (
      this.conversations.find(
        (conversation) =>
          conversation.id === conversationId && conversation.owner_id === ownerId
      ) ?? null
    );
  }

  async updateConversationTitleIfUnset(
    ownerId: string,
    conversationId: string,
    title: string
  ) {
    const conversation = await this.findConversationByOwner(ownerId, conversationId);

    if (!conversation) {
      return null;
    }

    if (conversation.title && conversation.title !== "新对话") {
      return conversation;
    }

    Object.assign(conversation, { title, updated_at: this.now() });
    return conversation;
  }

  async listMessages(ownerId: string, conversationId: string) {
    return this.messages
      .filter(
        (message) =>
          message.owner_id === ownerId && message.conversation_id === conversationId
      )
      .sort((a, b) => a.created_at.localeCompare(b.created_at));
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
  ) {
    const row: MessageRow = {
      id: this.id("message"),
      created_at: this.now(),
      ...input
    };

    this.messages.push(row);
    return row;
  }

  async updateMessage(
    ownerId: string,
    messageId: string,
    patch: Partial<
      Pick<MessageRow, "content" | "model" | "thinking_content" | "thinking_seconds">
    >
  ) {
    const message =
      this.messages.find(
        (item) => item.owner_id === ownerId && item.id === messageId
      ) ?? null;

    if (!message) {
      return null;
    }

    Object.assign(message, patch);
    return message;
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
  ) {
    const rows = input.map((item) => ({
      id: this.id("attachment"),
      created_at: this.now(),
      ...item
    }));

    this.attachments.push(...rows);
    return rows;
  }

  async listAttachments(ownerId: string, messageId: string) {
    return this.attachments
      .filter(
        (attachment) =>
          attachment.owner_id === ownerId && attachment.message_id === messageId
      )
      .sort((a, b) => a.created_at.localeCompare(b.created_at));
  }

  async listAttachmentsByMessageIds(ownerId: string, messageIds: string[]) {
    const ids = new Set(messageIds);
    return this.attachments
      .filter(
        (attachment) =>
          attachment.owner_id === ownerId && ids.has(attachment.message_id)
      )
      .sort((a, b) => a.created_at.localeCompare(b.created_at));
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
  ) {
    const now = this.now();
    const row: GenerationTaskRow = {
      id: this.id("task"),
      provider_request_id: null,
      error_code: null,
      error_message: null,
      result_asset_id: null,
      started_at: null,
      finished_at: null,
      created_at: now,
      updated_at: now,
      ...input
    };

    this.generationTasks.push(row);
    return row;
  }

  async findActiveGenerationTaskByProject(ownerId: string, projectId: string) {
    return (
      this.generationTasks.find(
        (task) =>
          task.owner_id === ownerId &&
          task.project_id === projectId &&
          (task.status === "pending" || task.status === "running")
      ) ?? null
    );
  }

  async findGenerationTaskByOwner(ownerId: string, taskId: string) {
    return (
      this.generationTasks.find(
        (task) => task.owner_id === ownerId && task.id === taskId
      ) ?? null
    );
  }

  async listGenerationTasksByConversation(ownerId: string, conversationId: string) {
    return this.generationTasks
      .filter(
        (task) =>
          task.owner_id === ownerId && task.conversation_id === conversationId
      )
      .sort((a, b) => a.created_at.localeCompare(b.created_at));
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
  ) {
    const task = await this.findGenerationTaskByOwner(ownerId, taskId);

    if (!task) {
      return null;
    }

    Object.assign(task, patch, { updated_at: this.now() });
    return task;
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
  ) {
    const task = await this.findGenerationTaskByOwner(ownerId, taskId);

    if (!task || task.status !== expectedStatus) {
      return null;
    }

    Object.assign(task, patch, { updated_at: this.now() });
    return task;
  }

  async createSignedUploadUrl(bucket: string, path: string) {
    return `memory://${bucket}/${path}`;
  }

  async createSignedDownloadUrl(bucket: string, path: string) {
    return `memory://${bucket}/${path}`;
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
  ) {
    const row: GeneratedAssetRow = {
      id: this.id("asset"),
      created_at: this.now(),
      ...input
    };

    this.generatedAssets.push(row);
    return row;
  }

  async listGeneratedAssets(ownerId: string, projectId: string) {
    return this.generatedAssets
      .filter((asset) => asset.owner_id === ownerId && asset.project_id === projectId)
      .sort((a, b) => b.created_at.localeCompare(a.created_at));
  }

  async findGeneratedAssetByOwner(ownerId: string, assetId: string) {
    return (
      this.generatedAssets.find(
        (asset) => asset.owner_id === ownerId && asset.id === assetId
      ) ?? null
    );
  }

  async deleteGeneratedAsset(ownerId: string, assetId: string) {
    const index = this.generatedAssets.findIndex(
      (asset) => asset.owner_id === ownerId && asset.id === assetId
    );

    if (index === -1) {
      return false;
    }

    this.generatedAssets.splice(index, 1);
    return true;
  }

  async listCanvasElements(ownerId: string, projectId: string) {
    return this.canvasElements
      .filter(
        (element) => element.owner_id === ownerId && element.project_id === projectId
      )
      .sort((a, b) => a.z_index - b.z_index || a.created_at.localeCompare(b.created_at));
  }

  async createCanvasElement(
    input: Pick<
      CanvasElementRow,
      "owner_id" | "project_id" | "asset_id" | "x" | "y" | "width" | "height" | "z_index"
    >
  ) {
    const now = this.now();
    const row: CanvasElementRow = {
      id: this.id("element"),
      created_at: now,
      updated_at: now,
      ...input
    };

    this.canvasElements.push(row);
    return row;
  }

  async findCanvasElementByOwner(ownerId: string, elementId: string) {
    return (
      this.canvasElements.find(
        (element) => element.owner_id === ownerId && element.id === elementId
      ) ?? null
    );
  }

  async updateCanvasElement(
    ownerId: string,
    elementId: string,
    patch: Partial<Pick<CanvasElementRow, "x" | "y" | "width" | "height" | "z_index">>
  ) {
    const element = await this.findCanvasElementByOwner(ownerId, elementId);

    if (!element) {
      return null;
    }

    Object.assign(element, patch, { updated_at: this.now() });
    return element;
  }

  async deleteCanvasElement(ownerId: string, elementId: string) {
    const index = this.canvasElements.findIndex(
      (element) => element.owner_id === ownerId && element.id === elementId
    );

    if (index === -1) {
      return false;
    }

    this.canvasElements.splice(index, 1);
    return true;
  }

  private id(prefix: string) {
    this.sequence += 1;
    return `${prefix}-${this.sequence}`;
  }

  // Monotonic timestamps anchored near real "now" so time-relative logic (e.g.
  // stuck-task recovery) behaves the same in tests as in production, while staying
  // deterministic in ordering via the sequence counter.
  private readonly baseTime = Date.now();

  private now() {
    return new Date(this.baseTime + this.sequence * 1000).toISOString();
  }
}

function compareProjectsDesc(a: ProjectRow, b: ProjectRow) {
  return b.updated_at.localeCompare(a.updated_at) || b.id.localeCompare(a.id);
}

function encodeProjectCursor(project: ProjectRow) {
  return `${project.updated_at}|${project.id}`;
}

function compareCursor(project: ProjectRow, cursor: string) {
  const [updatedAt, id] = cursor.split("|");
  const updatedCompare = updatedAt.localeCompare(project.updated_at);

  if (updatedCompare !== 0) {
    return updatedCompare;
  }

  return id.localeCompare(project.id);
}
