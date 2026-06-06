export type ProjectRow = {
  id: string;
  owner_id: string;
  title: string;
  cover_asset_id: string | null;
  canvas_background: string;
  selected_model: string;
  created_at: string;
  updated_at: string;
  deleted_at: string | null;
};

export type ConversationRow = {
  id: string;
  owner_id: string;
  project_id: string;
  title: string | null;
  thinking_mode: boolean;
  created_at: string;
  updated_at: string;
};

export type MessageRow = {
  id: string;
  owner_id: string;
  conversation_id: string;
  role: "user" | "assistant";
  content: string;
  model: string | null;
  thinking_content: string | null;
  thinking_seconds: number | null;
  created_at: string;
};

export type AttachmentRow = {
  id: string;
  owner_id: string;
  message_id: string;
  storage_path: string;
  mime_type: string;
  file_size: number;
  width: number | null;
  height: number | null;
  created_at: string;
};

export type GeneratedAssetRow = {
  id: string;
  owner_id: string;
  project_id: string;
  task_id: string | null;
  name: string;
  storage_path: string;
  mime_type: string;
  width: number;
  height: number;
  file_size: number;
  created_at: string;
};

export type GenerationTaskStatus =
  | "pending"
  | "running"
  | "succeeded"
  | "failed"
  | "canceled";

export type GenerationTaskRow = {
  id: string;
  owner_id: string;
  project_id: string;
  conversation_id: string;
  message_id: string;
  status: GenerationTaskStatus;
  model: string;
  thinking_mode: boolean;
  prompt: string;
  input_refs: Record<string, unknown>;
  provider: "laozhang" | "laozhang-gemini-native";
  provider_request_id: string | null;
  estimated_seconds: number | null;
  error_code: string | null;
  error_message: string | null;
  result_asset_id: string | null;
  started_at: string | null;
  finished_at: string | null;
  created_at: string;
  updated_at: string;
};

export type CanvasElementRow = {
  id: string;
  owner_id: string;
  project_id: string;
  asset_id: string;
  x: number;
  y: number;
  width: number;
  height: number;
  z_index: number;
  created_at: string;
  updated_at: string;
};

export type ProjectListOptions = {
  limit?: number;
  cursor?: string | null;
};

export type ProjectListResult = {
  items: ProjectRow[];
  nextCursor: string | null;
};

export type MessageSkeletonInput = {
  text?: string | null;
  attachmentPaths?: string[];
  referenceElementIds?: string[];
  model: string;
  thinkingMode: boolean;
};

export type MessageSkeletonResult = {
  userMessage: MessageRow;
  assistantMessage: MessageRow | null;
  task: null;
};

export type MessageTurnEventType =
  | "turn-created"
  | "thinking-started"
  | "thinking-delta"
  | "thinking-done"
  | "task-created"
  | "task-updated"
  | "text-delta"
  | "text-done"
  | "clarify-delta"
  | "clarify-done"
  | "error"
  | "done";

export type MessageTurnEvent = {
  type: MessageTurnEventType;
  payload: Record<string, unknown>;
};

export type MessageTurnEventSink = (
  event: MessageTurnEvent
) => void | Promise<void>;

export type LovartRepository = {
  listProjects(ownerId: string, options: Required<ProjectListOptions>): Promise<ProjectListResult>;
  createProject(input: Pick<ProjectRow, "owner_id" | "title" | "canvas_background" | "selected_model">): Promise<ProjectRow>;
  findProjectByOwner(ownerId: string, projectId: string, options?: { includeDeleted?: boolean }): Promise<ProjectRow | null>;
  updateProject(ownerId: string, projectId: string, patch: Partial<Pick<ProjectRow, "title" | "cover_asset_id" | "canvas_background" | "selected_model" | "deleted_at">>): Promise<ProjectRow | null>;
  updateProjectTitleIfUntitled(ownerId: string, projectId: string, title: string): Promise<ProjectRow | null>;
  touchProject(ownerId: string, projectId: string): Promise<ProjectRow | null>;
  listConversations(ownerId: string, projectId: string, options?: { q?: string | null }): Promise<ConversationRow[]>;
  createConversation(input: Pick<ConversationRow, "owner_id" | "project_id" | "title" | "thinking_mode">): Promise<ConversationRow>;
  findConversationByOwner(ownerId: string, conversationId: string): Promise<ConversationRow | null>;
  updateConversationTitleIfUnset(ownerId: string, conversationId: string, title: string): Promise<ConversationRow | null>;
  listMessages(ownerId: string, conversationId: string): Promise<MessageRow[]>;
  createMessage(input: Pick<MessageRow, "owner_id" | "conversation_id" | "role" | "content" | "model" | "thinking_content" | "thinking_seconds">): Promise<MessageRow>;
  updateMessage(ownerId: string, messageId: string, patch: Partial<Pick<MessageRow, "content" | "model" | "thinking_content" | "thinking_seconds">>): Promise<MessageRow | null>;
  createAttachments(input: Array<Pick<AttachmentRow, "owner_id" | "message_id" | "storage_path" | "mime_type" | "file_size" | "width" | "height">>): Promise<AttachmentRow[]>;
  listAttachments(ownerId: string, messageId: string): Promise<AttachmentRow[]>;
  listAttachmentsByMessageIds(ownerId: string, messageIds: string[]): Promise<AttachmentRow[]>;
  createGenerationTask(input: Pick<GenerationTaskRow, "owner_id" | "project_id" | "conversation_id" | "message_id" | "status" | "model" | "thinking_mode" | "prompt" | "input_refs" | "provider" | "estimated_seconds">): Promise<GenerationTaskRow>;
  findGenerationTaskByOwner(ownerId: string, taskId: string): Promise<GenerationTaskRow | null>;
  findActiveGenerationTaskByProject(ownerId: string, projectId: string): Promise<GenerationTaskRow | null>;
  listGenerationTasksByConversation(ownerId: string, conversationId: string): Promise<GenerationTaskRow[]>;
  updateGenerationTask(ownerId: string, taskId: string, patch: Partial<Pick<GenerationTaskRow, "status" | "provider_request_id" | "estimated_seconds" | "error_code" | "error_message" | "result_asset_id" | "started_at" | "finished_at">>): Promise<GenerationTaskRow | null>;
  updateGenerationTaskIfStatus(ownerId: string, taskId: string, expectedStatus: GenerationTaskStatus, patch: Partial<Pick<GenerationTaskRow, "status" | "provider_request_id" | "estimated_seconds" | "error_code" | "error_message" | "result_asset_id" | "started_at" | "finished_at">>): Promise<GenerationTaskRow | null>;
  createSignedUploadUrl(bucket: string, path: string): Promise<string>;
  createSignedDownloadUrl(bucket: string, path: string, expiresIn: number): Promise<string>;
  createGeneratedAsset(input: Pick<GeneratedAssetRow, "owner_id" | "project_id" | "task_id" | "name" | "storage_path" | "mime_type" | "width" | "height" | "file_size">): Promise<GeneratedAssetRow>;
  listGeneratedAssets(ownerId: string, projectId: string): Promise<GeneratedAssetRow[]>;
  findGeneratedAssetByOwner(ownerId: string, assetId: string): Promise<GeneratedAssetRow | null>;
  deleteGeneratedAsset(ownerId: string, assetId: string): Promise<boolean>;
  listCanvasElements(ownerId: string, projectId: string): Promise<CanvasElementRow[]>;
  createCanvasElement(input: Pick<CanvasElementRow, "owner_id" | "project_id" | "asset_id" | "x" | "y" | "width" | "height" | "z_index">): Promise<CanvasElementRow>;
  findCanvasElementByOwner(ownerId: string, elementId: string): Promise<CanvasElementRow | null>;
  updateCanvasElement(ownerId: string, elementId: string, patch: Partial<Pick<CanvasElementRow, "x" | "y" | "width" | "height" | "z_index">>): Promise<CanvasElementRow | null>;
  deleteCanvasElement(ownerId: string, elementId: string): Promise<boolean>;
};
