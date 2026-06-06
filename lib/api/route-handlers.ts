import {
  batchDeleteProjects,
  batchRestoreProjects,
  createBlankProject,
  deleteProject,
  getProjectDetail,
  listProjects,
  listRecentProjects,
  restoreProject,
  updateProject
} from "./projects-service";
import { createConversation, listConversations } from "./conversations-service";
import {
  listConversationAttachments,
  listConversationTasks,
  listMessages
} from "./messages-service";
import {
  createMessageTurn,
  createProjectFromMessageTurn,
  deriveProjectTitle
} from "./message-turn-service";
import { signAttachmentUpload } from "./uploads-service";
import {
  createCanvasElementFromAsset,
  deleteCanvasElement,
  getAssetDownload,
  listProjectAssets,
  updateCanvasElement
} from "./assets-elements-service";
import {
  cancelGenerationTask,
  getGenerationTask,
  getProjectActiveTask,
  retryGenerationTask
} from "./tasks-service";
import { badRequest, notFound } from "./errors";
import {
  jsonOk,
  parseIdsBody,
  parseJsonBody,
  parseProjectListParams,
  streamEventsResponse
} from "./http";
import type { GenerationTaskRow, LovartRepository, MessageSkeletonInput } from "./types";
import type { PlannerAgentRunner, TextAgentRunner } from "@/lib/agents/types";

export type ApiRequestContext = {
  repository: LovartRepository;
  ownerId: string;
  textRunner?: TextAgentRunner;
  plannerRunner?: PlannerAgentRunner;
  scheduleGenerationTask?: (input: { ownerId: string; taskId: string }) => void;
  runInBackground?: (callback: () => void | Promise<void>) => void;
};

export async function handleListProjects(context: ApiRequestContext, request: Request) {
  const result = await listProjects(
    context.repository,
    context.ownerId,
    parseProjectListParams(new URL(request.url).searchParams)
  );

  return jsonOk(result);
}

export async function handleListRecentProjects(context: ApiRequestContext) {
  const result = await listRecentProjects(context.repository, context.ownerId);

  return jsonOk(result);
}

export async function handleCreateBlankProject(context: ApiRequestContext) {
  const project = await createBlankProject(context.repository, context.ownerId);

  return jsonOk(project, 201);
}

export async function handleCreateProjectFromMessage(
  context: ApiRequestContext,
  request: Request
) {
  if (isStreamRequest(request)) {
    return streamEventsResponse(async (emit) => {
      const input = parseMessageSkeletonBody(await parseJsonBody(request));
      const result = await createProjectFromMessageTurn(
        context.repository,
        context.ownerId,
        input,
        {
          textRunner: context.textRunner,
          plannerRunner: context.plannerRunner,
          streamDeltas: true,
          onEvent: (event) => emit(event.type, event.payload)
        }
      );

      scheduleTaskIfPresent(context, result.task);
      scheduleProjectTitleDerivation(context, result.project.id, input.text);
    });
  }

  const input = parseMessageSkeletonBody(await parseJsonBody(request));
  const result = await createProjectFromMessageTurn(
    context.repository,
    context.ownerId,
    input,
    { textRunner: context.textRunner, plannerRunner: context.plannerRunner }
  );

  scheduleTaskIfPresent(context, result.task);
  scheduleProjectTitleDerivation(context, result.project.id, input.text);

  return jsonOk(result, 201);
}

// PRD: a homepage submission shows "Untitled" immediately, then the summarized
// title arrives asynchronously. Derive it off the response path.
function scheduleProjectTitleDerivation(
  context: ApiRequestContext,
  projectId: string,
  text: string | null | undefined
) {
  const content = typeof text === "string" ? text.trim() : "";

  if (!content || !context.runInBackground) {
    return;
  }

  context.runInBackground(async () => {
    await deriveProjectTitle(
      context.repository,
      context.ownerId,
      projectId,
      content,
      context.textRunner
    );
  });
}

export async function handleGetProjectActiveTask(
  context: ApiRequestContext,
  projectId: string
) {
  const project = await context.repository.findProjectByOwner(context.ownerId, projectId);

  if (!project) {
    throw notFound();
  }

  const task = await getProjectActiveTask(context.repository, context.ownerId, projectId);

  return jsonOk(task);
}

export async function handleGetProject(context: ApiRequestContext, projectId: string) {
  const result = await getProjectDetail(context.repository, context.ownerId, projectId);

  return jsonOk(result);
}

export async function handlePatchProject(
  context: ApiRequestContext,
  projectId: string,
  request: Request
) {
  const project = await updateProject(
    context.repository,
    context.ownerId,
    projectId,
    await parseJsonBody(request)
  );

  return jsonOk(project);
}

export async function handleDeleteProject(context: ApiRequestContext, projectId: string) {
  const project = await deleteProject(context.repository, context.ownerId, projectId);

  return jsonOk({
    project,
    restoreExpiresAt: project.deleted_at
      ? new Date(new Date(project.deleted_at).getTime() + 5_000).toISOString()
      : null
  });
}

export async function handleRestoreProject(context: ApiRequestContext, projectId: string) {
  const project = await restoreProject(context.repository, context.ownerId, projectId);

  return jsonOk(project);
}

export async function handleBatchDeleteProjects(
  context: ApiRequestContext,
  request: Request
) {
  const result = await batchDeleteProjects(
    context.repository,
    context.ownerId,
    parseIdsBody(await parseJsonBody(request))
  );

  return jsonOk(result);
}

export async function handleBatchRestoreProjects(
  context: ApiRequestContext,
  request: Request
) {
  const result = await batchRestoreProjects(
    context.repository,
    context.ownerId,
    parseIdsBody(await parseJsonBody(request))
  );

  return jsonOk(result);
}

export async function handleListConversations(
  context: ApiRequestContext,
  projectId: string,
  request: Request
) {
  const conversations = await listConversations(
    context.repository,
    context.ownerId,
    projectId,
    { q: new URL(request.url).searchParams.get("q") }
  );

  return jsonOk(conversations);
}

export async function handleCreateConversation(
  context: ApiRequestContext,
  projectId: string,
  request: Request
) {
  const conversation = await createConversation(
    context.repository,
    context.ownerId,
    projectId,
    await parseJsonBody(request)
  );

  return jsonOk(conversation, 201);
}

export async function handleListMessages(
  context: ApiRequestContext,
  conversationId: string
) {
  const messages = await listMessages(
    context.repository,
    context.ownerId,
    conversationId
  );

  return jsonOk(messages);
}

export async function handleListConversationTasks(
  context: ApiRequestContext,
  conversationId: string
) {
  const tasks = await listConversationTasks(
    context.repository,
    context.ownerId,
    conversationId
  );

  return jsonOk(tasks);
}

export async function handleListConversationAttachments(
  context: ApiRequestContext,
  conversationId: string
) {
  const attachments = await listConversationAttachments(
    context.repository,
    context.ownerId,
    conversationId
  );

  return jsonOk(attachments);
}

export async function handleCreateMessage(
  context: ApiRequestContext,
  conversationId: string,
  request: Request
) {
  if (isStreamRequest(request)) {
    return streamEventsResponse(async (emit) => {
      const result = await createMessageTurn(
        context.repository,
        context.ownerId,
        conversationId,
        parseMessageSkeletonBody(await parseJsonBody(request)),
        {
          textRunner: context.textRunner,
          plannerRunner: context.plannerRunner,
          streamDeltas: true,
          onEvent: (event) => emit(event.type, event.payload)
        }
      );

      scheduleTaskIfPresent(context, result.task);
    });
  }

  const result = await createMessageTurn(
    context.repository,
    context.ownerId,
    conversationId,
    parseMessageSkeletonBody(await parseJsonBody(request)),
    { textRunner: context.textRunner, plannerRunner: context.plannerRunner }
  );

  scheduleTaskIfPresent(context, result.task);

  return jsonOk(result, 201);
}

export async function handleSignAttachmentUpload(
  context: ApiRequestContext,
  request: Request
) {
  const result = await signAttachmentUpload(
    context.repository,
    context.ownerId,
    await parseJsonBody(request)
  );

  return jsonOk(result, 201);
}

export async function handleListProjectAssets(
  context: ApiRequestContext,
  projectId: string
) {
  const assets = await listProjectAssets(context.repository, context.ownerId, projectId);

  return jsonOk(assets);
}

export async function handleGetAssetDownload(
  context: ApiRequestContext,
  assetId: string
) {
  const download = await getAssetDownload(context.repository, context.ownerId, assetId);

  return jsonOk(download);
}

export async function handleCreateCanvasElement(
  context: ApiRequestContext,
  projectId: string,
  request: Request
) {
  const element = await createCanvasElementFromAsset(
    context.repository,
    context.ownerId,
    projectId,
    await parseJsonBody(request)
  );

  return jsonOk(element, 201);
}

export async function handlePatchCanvasElement(
  context: ApiRequestContext,
  elementId: string,
  request: Request
) {
  const element = await updateCanvasElement(
    context.repository,
    context.ownerId,
    elementId,
    await parseJsonBody(request)
  );

  return jsonOk(element);
}

export async function handleDeleteCanvasElement(
  context: ApiRequestContext,
  elementId: string
) {
  const result = await deleteCanvasElement(context.repository, context.ownerId, elementId);

  return jsonOk(result);
}

export async function handleGetGenerationTask(
  context: ApiRequestContext,
  taskId: string
) {
  const task = await getGenerationTask(context.repository, context.ownerId, taskId);

  return jsonOk(task);
}

export async function handleWatchGenerationTask(
  context: ApiRequestContext,
  taskId: string,
  request: Request,
  options: { pollIntervalMs?: number; timeoutMs?: number } = {}
) {
  const pollIntervalMs = options.pollIntervalMs ?? 1000;
  const timeoutMs = options.timeoutMs ?? 300_000;

  return streamEventsResponse(async (emit) => {
    const deadline = Date.now() + timeoutMs;
    let lastSignature: string | null = null;

    while (!request.signal.aborted && Date.now() <= deadline) {
      const task = await getGenerationTask(context.repository, context.ownerId, taskId);
      const payload = toTaskEventPayload(task);
      const signature = JSON.stringify(payload);

      if (signature !== lastSignature) {
        await emit("task-updated", { task: payload });
        lastSignature = signature;
      }

      if (isTerminalTaskStatus(task.status)) {
        return;
      }

      await sleep(pollIntervalMs, request.signal);
    }
  });
}

export async function handleCancelGenerationTask(
  context: ApiRequestContext,
  taskId: string
) {
  const task = await cancelGenerationTask(context.repository, context.ownerId, taskId);

  return jsonOk(task);
}

export async function handleRetryGenerationTask(
  context: ApiRequestContext,
  taskId: string
) {
  const result = await retryGenerationTask(context.repository, context.ownerId, taskId);

  scheduleTaskIfPresent(context, result.task);

  return jsonOk(result, 201);
}

function scheduleTaskIfPresent(
  context: ApiRequestContext,
  task: { id: string } | null
) {
  if (!task || !context.scheduleGenerationTask) {
    return;
  }

  context.scheduleGenerationTask({ ownerId: context.ownerId, taskId: task.id });
}

function toTaskEventPayload(task: GenerationTaskRow) {
  return {
    id: task.id,
    project_id: task.project_id,
    conversation_id: task.conversation_id,
    message_id: task.message_id,
    status: task.status,
    model: task.model,
    thinking_mode: task.thinking_mode,
    estimated_seconds: task.estimated_seconds,
    error_code: task.error_code,
    error_message: task.error_message,
    result_asset_id: task.result_asset_id,
    started_at: task.started_at,
    finished_at: task.finished_at,
    created_at: task.created_at,
    updated_at: task.updated_at
  };
}

function isTerminalTaskStatus(status: GenerationTaskRow["status"]) {
  return status === "succeeded" || status === "failed" || status === "canceled";
}

function sleep(ms: number, signal: AbortSignal) {
  if (signal.aborted) {
    return Promise.resolve();
  }

  return new Promise<void>((resolve) => {
    const timer = setTimeout(resolve, ms);
    signal.addEventListener(
      "abort",
      () => {
        clearTimeout(timer);
        resolve();
      },
      { once: true }
    );
  });
}

function parseMessageSkeletonBody(body: Record<string, unknown>): MessageSkeletonInput {
  return {
    text: body.text as string | null | undefined,
    attachmentPaths: parseOptionalStringArray(body.attachmentPaths, "invalid_attachments"),
    referenceElementIds: parseOptionalStringArray(
      body.referenceElementIds,
      "invalid_references"
    ),
    model: body.model as string,
    thinkingMode: Boolean(body.thinkingMode)
  };
}

function parseOptionalStringArray(value: unknown, code: string) {
  if (value === undefined) {
    return [];
  }

  if (!Array.isArray(value) || value.some((item) => typeof item !== "string")) {
    throw badRequest(code, "Expected an array of strings");
  }

  return value;
}

function isStreamRequest(request: Request) {
  return new URL(request.url).searchParams.get("stream") === "1";
}
