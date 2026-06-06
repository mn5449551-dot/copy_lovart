import type {
  CanvasElementRow,
  ConversationRow,
  GeneratedAssetRow,
  GenerationTaskRow,
  MessageRow,
  ProjectListResult,
  ProjectRow
} from "@/lib/api/types";

export type Fetcher = (url: string, init?: RequestInit) => Promise<Response>;

export type MessageInput = {
  text: string;
  attachmentPaths: string[];
  referenceElementIds: string[];
  model: string;
  thinkingMode: boolean;
};

export type UploadSignInput = {
  fileName: string;
  mimeType: string;
  fileSize: number;
};

export type ProjectDetail = {
  project: ProjectRow;
  conversations: ConversationRow[];
  canvasElements: CanvasElementRow[];
};

export type MessageTurnResponse = {
  userMessage: MessageRow;
  assistantMessage: MessageRow | null;
  task: GenerationTaskRow | null;
};

export type MessageTurnStreamEventType =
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

export type MessageTurnStreamEvent = {
  type: MessageTurnStreamEventType;
  project?: ProjectRow;
  conversation?: ConversationRow;
  userMessage?: MessageRow;
  assistantMessage?: MessageRow | null;
  task?: GenerationTaskRow | null;
  content?: string;
  thinkingContent?: string | { summary?: string; steps?: string[] };
  thinkingSeconds?: number;
  code?: string;
  message?: string;
  status?: number;
} & Record<string, unknown>;

export type MessageTurnStreamHandlers = {
  onEvent?: (event: MessageTurnStreamEvent) => void;
  signal?: AbortSignal;
};

export type ProjectFromMessageResponse = MessageTurnResponse & {
  project: ProjectRow;
  conversation: ConversationRow;
};

export type RetryTaskResponse = {
  originalTask: GenerationTaskRow;
  assistantMessage: MessageRow;
  task: GenerationTaskRow;
};

export type BatchRestoreProjectsResponse = {
  restoredIds: string[];
  restoredProjects: ProjectRow[];
};

export type UploadSignResponse = {
  bucket: string;
  path: string;
  signedUrl: string;
  expiresIn: number;
};

export type AssetDownloadResponse = {
  assetId: string;
  fileName: string;
  signedUrl: string;
  expiresIn: number;
};

export type CanvasElementInput = {
  assetId: string;
  x?: number;
  y?: number;
  width?: number;
  height?: number;
  zIndex?: number;
};

export type CanvasElementPatch = {
  x?: number;
  y?: number;
  width?: number;
  height?: number;
  zIndex?: number;
};

export class ApiClientError extends Error {
  readonly code: string;
  readonly status: number;

  constructor(code: string, message: string, status: number) {
    super(message);
    this.name = "ApiClientError";
    this.code = code;
    this.status = status;
  }
}

export function listRecentProjects(fetcher?: Fetcher) {
  return request<ProjectListResult>("/api/projects/recent", undefined, fetcher);
}

export function listProjects(
  input: { limit?: number; cursor?: string | null } = {},
  fetcher?: Fetcher
) {
  const params = new URLSearchParams();

  if (input.limit) {
    params.set("limit", String(input.limit));
  }

  if (input.cursor) {
    params.set("cursor", input.cursor);
  }

  return request<ProjectListResult>(
    `/api/projects${params.size ? `?${params.toString()}` : ""}`,
    undefined,
    fetcher
  );
}

export function createBlankProject(fetcher?: Fetcher) {
  return request<ProjectRow>("/api/projects", { method: "POST" }, fetcher);
}

export function createProjectFromMessage(input: MessageInput, fetcher?: Fetcher) {
  return request<ProjectFromMessageResponse>(
    "/api/projects/from-message",
    {
      method: "POST",
      body: JSON.stringify(input)
    },
    fetcher
  );
}

export async function createProjectFromMessageStream(
  input: MessageInput,
  handlers?: MessageTurnStreamHandlers,
  fetcher: Fetcher = fetch
): Promise<ProjectFromMessageResponse | null> {
  const response = await fetcher(
    "/api/projects/from-message?stream=1",
    {
      method: "POST",
      credentials: "include",
      signal: handlers?.signal,
      body: JSON.stringify(input),
      headers: {
        "content-type": "application/json",
        accept: "text/event-stream, application/json"
      }
    }
  );
  const contentType = response.headers.get("content-type") ?? "";

  if (!response.ok) {
    const body = contentType.includes("application/json") ? await readJson(response) : null;
    const error = parseApiError(body, response.status);
    throw new ApiClientError(error.code, error.message, response.status);
  }

  if (!contentType.includes("text/event-stream")) {
    return (await readJson(response)) as ProjectFromMessageResponse;
  }

  return readProjectFromMessageStream(response, handlers);
}

export function getProject(projectId: string, fetcher?: Fetcher) {
  return request<ProjectDetail>(`/api/projects/${projectId}`, undefined, fetcher);
}

export function renameProject(projectId: string, title: string, fetcher?: Fetcher) {
  return request<ProjectRow>(
    `/api/projects/${projectId}`,
    {
      method: "PATCH",
      body: JSON.stringify({ title })
    },
    fetcher
  );
}

export function updateProjectBackground(
  projectId: string,
  canvasBackground: string,
  fetcher?: Fetcher
) {
  return request<ProjectRow>(
    `/api/projects/${projectId}`,
    {
      method: "PATCH",
      body: JSON.stringify({ canvasBackground })
    },
    fetcher
  );
}

export function updateProjectModel(
  projectId: string,
  selectedModel: string,
  fetcher?: Fetcher
) {
  return request<ProjectRow>(
    `/api/projects/${projectId}`,
    {
      method: "PATCH",
      body: JSON.stringify({ selectedModel })
    },
    fetcher
  );
}

export function deleteProject(projectId: string, fetcher?: Fetcher) {
  return request<{ project: ProjectRow; restoreExpiresAt: string | null }>(
    `/api/projects/${projectId}`,
    { method: "DELETE" },
    fetcher
  );
}

export function restoreProject(projectId: string, fetcher?: Fetcher) {
  return request<ProjectRow>(
    `/api/projects/${projectId}/restore`,
    { method: "POST" },
    fetcher
  );
}

export function batchDeleteProjects(ids: string[], fetcher?: Fetcher) {
  return request<{ deletedIds: string[] }>(
    "/api/projects/batch-delete",
    {
      method: "POST",
      body: JSON.stringify({ ids })
    },
    fetcher
  );
}

export function batchRestoreProjects(ids: string[], fetcher?: Fetcher) {
  return request<BatchRestoreProjectsResponse>(
    "/api/projects/batch-restore",
    {
      method: "POST",
      body: JSON.stringify({ ids })
    },
    fetcher
  );
}

export function createConversation(
  projectId: string,
  input: { title?: string | null; thinkingMode: boolean },
  fetcher?: Fetcher
) {
  return request<ConversationRow>(
    `/api/projects/${projectId}/conversations`,
    {
      method: "POST",
      body: JSON.stringify(input)
    },
    fetcher
  );
}

export function listMessages(conversationId: string, fetcher?: Fetcher) {
  return request<MessageRow[]>(
    `/api/conversations/${conversationId}/messages`,
    undefined,
    fetcher
  );
}

export function listConversationTasks(conversationId: string, fetcher?: Fetcher) {
  return request<GenerationTaskRow[]>(
    `/api/conversations/${conversationId}/tasks`,
    undefined,
    fetcher
  );
}

export type ConversationAttachment = {
  id: string;
  messageId: string;
  mimeType: string;
  signedUrl: string;
};

export function listConversationAttachments(conversationId: string, fetcher?: Fetcher) {
  return request<ConversationAttachment[]>(
    `/api/conversations/${conversationId}/attachments`,
    undefined,
    fetcher
  );
}

export function getProjectActiveTask(projectId: string, fetcher?: Fetcher) {
  return request<GenerationTaskRow | null>(
    `/api/projects/${projectId}/tasks`,
    undefined,
    fetcher
  );
}

export function createMessage(
  conversationId: string,
  input: MessageInput,
  fetcher?: Fetcher
) {
  return request<MessageTurnResponse>(
    `/api/conversations/${conversationId}/messages`,
    {
      method: "POST",
      body: JSON.stringify(input)
    },
    fetcher
  );
}

export async function createMessageStream(
  conversationId: string,
  input: MessageInput,
  handlers?: MessageTurnStreamHandlers,
  fetcher: Fetcher = fetch
): Promise<MessageTurnResponse | null> {
  const response = await fetcher(
    `/api/conversations/${conversationId}/messages?stream=1`,
    {
      method: "POST",
      credentials: "include",
      signal: handlers?.signal,
      body: JSON.stringify(input),
      headers: {
        "content-type": "application/json",
        accept: "text/event-stream, application/json"
      }
    }
  );
  const contentType = response.headers.get("content-type") ?? "";

  if (!response.ok) {
    const body = contentType.includes("application/json") ? await readJson(response) : null;
    const error = parseApiError(body, response.status);
    throw new ApiClientError(error.code, error.message, response.status);
  }

  if (!contentType.includes("text/event-stream")) {
    return (await readJson(response)) as MessageTurnResponse;
  }

  return readMessageTurnStream(response, handlers);
}

export function getTask(taskId: string, fetcher?: Fetcher) {
  return request<GenerationTaskRow>(`/api/tasks/${taskId}`, undefined, fetcher);
}

export async function watchTaskStream(
  taskId: string,
  handlers?: MessageTurnStreamHandlers,
  fetcher: Fetcher = fetch
): Promise<GenerationTaskRow | null> {
  const response = await fetcher(
    `/api/tasks/${taskId}/events`,
    {
      method: "GET",
      credentials: "include",
      signal: handlers?.signal,
      headers: {
        accept: "text/event-stream, application/json"
      }
    }
  );
  const contentType = response.headers.get("content-type") ?? "";

  if (!response.ok) {
    const body = contentType.includes("application/json") ? await readJson(response) : null;
    const error = parseApiError(body, response.status);
    throw new ApiClientError(error.code, error.message, response.status);
  }

  if (!contentType.includes("text/event-stream")) {
    return (await readJson(response)) as GenerationTaskRow;
  }

  return readTaskStream(response, handlers);
}

export function cancelTask(taskId: string, fetcher?: Fetcher) {
  return request<GenerationTaskRow>(
    `/api/tasks/${taskId}/cancel`,
    { method: "POST" },
    fetcher
  );
}

export function retryTask(taskId: string, fetcher?: Fetcher) {
  return request<RetryTaskResponse>(
    `/api/tasks/${taskId}/retry`,
    { method: "POST" },
    fetcher
  );
}

export function signAttachmentUpload(input: UploadSignInput, fetcher?: Fetcher) {
  return request<UploadSignResponse>(
    "/api/uploads/sign",
    {
      method: "POST",
      body: JSON.stringify(input)
    },
    fetcher
  );
}

export async function uploadAttachmentFile(file: File, fetcher?: Fetcher) {
  const signed = await signAttachmentUpload(
    {
      fileName: file.name,
      mimeType: file.type,
      fileSize: file.size
    },
    fetcher
  );
  const upload = await (fetcher ?? fetch)(signed.signedUrl, {
    method: "PUT",
    body: file,
    headers: {
      "content-type": file.type
    }
  });

  if (!upload.ok) {
    throw new ApiClientError(
      "upload_failed",
      `Upload failed with status ${upload.status}`,
      upload.status
    );
  }

  return signed.path;
}

export function listProjectAssets(projectId: string, fetcher?: Fetcher) {
  return request<GeneratedAssetRow[]>(
    `/api/projects/${projectId}/assets`,
    undefined,
    fetcher
  );
}

export function getAssetDownload(assetId: string, fetcher?: Fetcher) {
  return request<AssetDownloadResponse>(
    `/api/assets/${assetId}/download`,
    undefined,
    fetcher
  );
}

export function createCanvasElement(
  projectId: string,
  input: CanvasElementInput,
  fetcher?: Fetcher
) {
  return request<CanvasElementRow>(
    `/api/projects/${projectId}/elements`,
    {
      method: "POST",
      body: JSON.stringify(input)
    },
    fetcher
  );
}

export function patchCanvasElement(
  elementId: string,
  input: CanvasElementPatch,
  fetcher?: Fetcher
) {
  return request<CanvasElementRow>(
    `/api/elements/${elementId}`,
    {
      method: "PATCH",
      body: JSON.stringify(input)
    },
    fetcher
  );
}

export function deleteCanvasElement(elementId: string, fetcher?: Fetcher) {
  return request<{ deletedId: string }>(
    `/api/elements/${elementId}`,
    { method: "DELETE" },
    fetcher
  );
}

async function readMessageTurnStream(
  response: Response,
  handlers?: MessageTurnStreamHandlers
): Promise<MessageTurnResponse | null> {
  let userMessage: MessageRow | null = null;
  let assistantMessage: MessageRow | null = null;
  let task: GenerationTaskRow | null = null;

  for await (const event of parseSseEvents(response)) {
    handlers?.onEvent?.(event);

    if (event.type === "error") {
      throw streamError(event, response);
    }

    if (event.userMessage) {
      userMessage = event.userMessage;
    }

    if (event.assistantMessage !== undefined) {
      assistantMessage = event.assistantMessage;
    }

    if (event.task !== undefined) {
      task = event.task;
    }

    if (
      (event.type === "thinking-delta" || event.type === "thinking-done") &&
      assistantMessage
    ) {
      const thinkingContent = event.thinkingContent ?? event.thinking_content;
      const thinkingSeconds = event.thinkingSeconds ?? event.thinking_seconds;

      assistantMessage = {
        ...assistantMessage,
        thinking_content:
          thinkingContent === undefined
            ? assistantMessage.thinking_content
            : serializeThinkingContent(thinkingContent),
        thinking_seconds:
          typeof thinkingSeconds === "number"
            ? thinkingSeconds
            : assistantMessage.thinking_seconds
      };
    }

    if (
      (event.type === "text-delta" ||
        event.type === "clarify-delta" ||
        event.type === "text-done" ||
        event.type === "clarify-done") &&
      assistantMessage &&
      typeof event.content === "string"
    ) {
      assistantMessage = {
        ...assistantMessage,
        content: event.content
      };
    }
  }

  if (!userMessage) {
    return null;
  }

  return {
    userMessage,
    assistantMessage,
    task
  };
}

async function readProjectFromMessageStream(
  response: Response,
  handlers?: MessageTurnStreamHandlers
): Promise<ProjectFromMessageResponse | null> {
  let project: ProjectRow | null = null;
  let conversation: ConversationRow | null = null;
  let userMessage: MessageRow | null = null;
  let assistantMessage: MessageRow | null = null;
  let task: GenerationTaskRow | null = null;

  for await (const event of parseSseEvents(response)) {
    handlers?.onEvent?.(event);

    if (event.type === "error") {
      throw streamError(event, response);
    }

    if (event.project) {
      project = event.project;
    }

    if (event.conversation) {
      conversation = event.conversation;
    }

    if (event.userMessage) {
      userMessage = event.userMessage;
    }

    if (event.assistantMessage !== undefined) {
      assistantMessage = event.assistantMessage;
    }

    if (event.task !== undefined) {
      task = event.task;
    }

    if (
      (event.type === "thinking-delta" || event.type === "thinking-done") &&
      assistantMessage
    ) {
      const thinkingContent = event.thinkingContent ?? event.thinking_content;
      const thinkingSeconds = event.thinkingSeconds ?? event.thinking_seconds;

      assistantMessage = {
        ...assistantMessage,
        thinking_content:
          thinkingContent === undefined
            ? assistantMessage.thinking_content
            : serializeThinkingContent(thinkingContent),
        thinking_seconds:
          typeof thinkingSeconds === "number"
            ? thinkingSeconds
            : assistantMessage.thinking_seconds
      };
    }

    if (
      (event.type === "text-delta" ||
        event.type === "clarify-delta" ||
        event.type === "text-done" ||
        event.type === "clarify-done") &&
      assistantMessage &&
      typeof event.content === "string"
    ) {
      assistantMessage = {
        ...assistantMessage,
        content: event.content
      };
    }
  }

  if (!project || !conversation || !userMessage) {
    return null;
  }

  return {
    project,
    conversation,
    userMessage,
    assistantMessage,
    task
  };
}

async function readTaskStream(
  response: Response,
  handlers?: MessageTurnStreamHandlers
): Promise<GenerationTaskRow | null> {
  let task: GenerationTaskRow | null = null;

  for await (const event of parseSseEvents(response)) {
    handlers?.onEvent?.(event);

    if (event.type === "error") {
      throw streamError(event, response);
    }

    if (event.task !== undefined) {
      task = event.task;
    }
  }

  return task;
}

async function* parseSseEvents(response: Response): AsyncGenerator<MessageTurnStreamEvent> {
  if (!response.body) {
    return;
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";

  while (true) {
    const { done, value } = await reader.read();

    if (done) {
      break;
    }

    buffer += decoder.decode(value, { stream: true });
    const parts = buffer.split(/\r?\n\r?\n/);
    buffer = parts.pop() ?? "";

    for (const part of parts) {
      const event = parseSseBlock(part);

      if (event) {
        yield event;
      }
    }
  }

  buffer += decoder.decode();

  if (buffer.trim()) {
    const event = parseSseBlock(buffer);

    if (event) {
      yield event;
    }
  }
}

function parseSseBlock(block: string): MessageTurnStreamEvent | null {
  let eventName: string | null = null;
  const dataLines: string[] = [];

  for (const line of block.split(/\r?\n/)) {
    if (!line || line.startsWith(":")) {
      continue;
    }

    const separator = line.indexOf(":");
    const field = separator >= 0 ? line.slice(0, separator) : line;
    const value = separator >= 0 ? line.slice(separator + 1).replace(/^ /, "") : "";

    if (field === "event") {
      eventName = value;
    } else if (field === "data") {
      dataLines.push(value);
    }
  }

  const data = parseSseData(dataLines.join("\n"));
  const type = normalizeStreamEventType(eventName ?? data.type ?? data.event);

  if (!type) {
    return null;
  }

  const userMessage = pickMessage(data, "userMessage", "user_message");
  const assistantMessage = pickMessage(data, "assistantMessage", "assistant_message");
  const task = pickTask(data, "task", "generationTask", "generation_task");

  return {
    ...data,
    type,
    ...(userMessage ? { userMessage } : {}),
    ...(assistantMessage !== undefined ? { assistantMessage } : {}),
    ...(task !== undefined ? { task } : {})
  };
}

function parseSseData(value: string): Record<string, unknown> {
  if (!value) {
    return {};
  }

  try {
    const parsed = JSON.parse(value) as unknown;
    return parsed && typeof parsed === "object" ? (parsed as Record<string, unknown>) : {};
  } catch {
    return { content: value };
  }
}

function normalizeStreamEventType(value: unknown): MessageTurnStreamEventType | null {
  if (typeof value !== "string") {
    return null;
  }

  const allowed: MessageTurnStreamEventType[] = [
    "turn-created",
    "thinking-started",
    "thinking-delta",
    "thinking-done",
    "task-created",
    "task-updated",
    "text-delta",
    "text-done",
    "clarify-delta",
    "clarify-done",
    "error",
    "done"
  ];

  return allowed.includes(value as MessageTurnStreamEventType)
    ? (value as MessageTurnStreamEventType)
    : null;
}

function streamError(event: MessageTurnStreamEvent, response: Response) {
  const message = event.message ?? "Request failed";
  const code = event.code ?? "request_failed";
  const status = typeof event.status === "number" ? event.status : response.status;

  return new ApiClientError(code, message, status);
}

function pickMessage(
  data: Record<string, unknown>,
  ...keys: string[]
): MessageRow | null | undefined {
  for (const key of keys) {
    if (key in data) {
      const value = data[key];
      return value === null || (value && typeof value === "object")
        ? (value as MessageRow | null)
        : undefined;
    }
  }

  return undefined;
}

function pickTask(
  data: Record<string, unknown>,
  ...keys: string[]
): GenerationTaskRow | null | undefined {
  for (const key of keys) {
    if (key in data) {
      const value = data[key];
      return value === null || (value && typeof value === "object")
        ? (value as GenerationTaskRow | null)
        : undefined;
    }
  }

  return undefined;
}

function serializeThinkingContent(value: unknown) {
  return typeof value === "string" ? value : JSON.stringify(value);
}

async function request<T>(path: string, init?: RequestInit, fetcher: Fetcher = fetch) {
  const response = await fetcher(path, {
    credentials: "include",
    ...init,
    headers: {
      "content-type": "application/json",
      ...(init?.headers ?? {})
    }
  });
  const body = await readJson(response);

  if (!response.ok) {
    const error = parseApiError(body, response.status);
    throw new ApiClientError(error.code, error.message, response.status);
  }

  return body as T;
}

async function readJson(response: Response) {
  const text = await response.text();

  return text ? JSON.parse(text) : null;
}

function parseApiError(body: unknown, status: number) {
  if (typeof body === "object" && body !== null) {
    const error = (body as Record<string, unknown>).error;

    if (typeof error === "object" && error !== null) {
      const record = error as Record<string, unknown>;
      return {
        code: typeof record.code === "string" ? record.code : "request_failed",
        message:
          typeof record.message === "string" ? record.message : "Request failed"
      };
    }
  }

  return {
    code: "request_failed",
    message: `Request failed with status ${status}`
  };
}
