import {
  ApiError,
  badRequest,
  conflict,
  notFound,
  requireString,
  trimOptionalString
} from "./errors";
import type {
  ConversationRow,
  GenerationTaskRow,
  LovartRepository,
  MessageRow,
  MessageSkeletonInput,
  MessageTurnEvent,
  MessageTurnEventSink
} from "./types";
import { createConversation } from "./conversations-service";
import { DEFAULT_BACKGROUND } from "./projects-service";
import {
  runChatAgent,
  runImagePromptAgent,
  runIntentAgent,
  runPlanner,
  runTitleAgent,
  runThinkingAgent
} from "@/lib/agents/runners";
import { normalizeAssetName } from "@/lib/agents/asset-naming";
import { assertProjectActive } from "./guards";
import { adjudicate, type PlannerDecision } from "./planner-adjudicate";
import type { PlannerAgentRunner, TextAgentRunner } from "@/lib/agents/types";
import type { IntentResult, ThinkingResult } from "@/lib/agents/schemas";
import {
  assertEnabledImageModel,
  getDefaultImageModel,
  isEnabledImageModel,
  type ImageModelConfig
} from "@/lib/image-provider/models";

const MAX_ATTACHMENTS = 5;

// Validate the requested model at the API boundary so a disabled/unknown model is
// a readable 400 ("当前模型暂不可用") instead of a generic 500.
function requireEnabledModel(modelId: string) {
  if (!isEnabledImageModel(modelId)) {
    throw badRequest("model_unavailable", "当前模型暂不可用，请切换模型后重试");
  }

  return assertEnabledImageModel(modelId);
}

export type MessageTurnOptions = {
  // Used by the Thinking / Result / Title agents (still LLM calls) and by the
  // deterministic fallback functions (called WITHOUT a runner → no model call).
  textRunner?: TextAgentRunner;
  // Used by the tool-calling Planner — the sole LLM routing path (Phase 19).
  plannerRunner?: PlannerAgentRunner;
  onEvent?: MessageTurnEventSink;
  streamDeltas?: boolean;
};

type TurnContext = {
  normalized: ReturnType<typeof normalizeMessageInput>;
  attachments: ReturnType<typeof normalizeAttachmentPaths>;
  referenceElementIds: string[];
  recentContext: string;
  userMessage: MessageRow;
  assistantMessage: MessageRow;
  thinkingStartedAt: number | null;
};

type ThinkingState = {
  thinking: ThinkingResult | null;
  thinkingContent: string | null;
  thinkingSeconds: number | null;
};

const EMPTY_THINKING: ThinkingState = {
  thinking: null,
  thinkingContent: null,
  thinkingSeconds: null
};

const ATTACHMENT_MIME_BY_EXTENSION = {
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  png: "image/png",
  webp: "image/webp"
} as const;

export async function createProjectFromMessageTurn(
  repository: LovartRepository,
  ownerId: string,
  input: MessageSkeletonInput,
  options: MessageTurnOptions = {}
) {
  const normalized = normalizeMessageInput(input);
  const model = requireEnabledModel(normalized.model);
  const project = await repository.createProject({
    owner_id: ownerId,
    title: "Untitled",
    canvas_background: DEFAULT_BACKGROUND,
    selected_model: model.id
  });
  // Creating a project from a first message is not a single DB transaction. If a
  // later step fails, compensate by soft-deleting the project so a failed send
  // does not leave an empty orphan project behind.
  let conversation: ConversationRow;
  let result: Awaited<ReturnType<typeof createMessageTurn>>;

  try {
    conversation = await createConversation(repository, ownerId, project.id, {
      thinkingMode: normalized.thinkingMode
    });
    result = await createMessageTurn(repository, ownerId, conversation.id, input, {
      ...options,
      onEvent: async (event) => {
        await emit(options, withProjectTurnPayload(event, project, conversation));
      }
    });
  } catch (error) {
    await repository
      .updateProject(ownerId, project.id, { deleted_at: new Date().toISOString() })
      .catch(() => {
        // Best-effort compensation; surface the original error regardless.
      });
    throw error;
  }

  // Title derivation is intentionally NOT awaited here. The PRD wants the project
  // to show "Untitled" immediately and be replaced by the summarized title
  // asynchronously; the route schedules deriveProjectTitle() in the background.
  return {
    project,
    conversation,
    ...result
  };
}

export async function deriveProjectTitle(
  repository: LovartRepository,
  ownerId: string,
  projectId: string,
  text: string | null | undefined,
  textRunner?: TextAgentRunner
) {
  const content = trimOptionalString(text);

  if (!content) {
    return repository.findProjectByOwner(ownerId, projectId, {
      includeDeleted: true
    });
  }

  const result = await runTitleAgent({ target: "project", text: content }, textRunner);
  const title = normalizeDerivedTitle(result.title, "Untitled", 50);

  if (title === "Untitled") {
    return repository.findProjectByOwner(ownerId, projectId, {
      includeDeleted: true
    });
  }

  return repository.updateProjectTitleIfUntitled(ownerId, projectId, title);
}

export async function createMessageTurn(
  repository: LovartRepository,
  ownerId: string,
  conversationId: string,
  input: MessageSkeletonInput,
  options: MessageTurnOptions = {}
) {
  const conversation = await repository.findConversationByOwner(ownerId, conversationId);

  if (!conversation) {
    throw notFound();
  }

  // Reject writes to a conversation whose project has been (soft-)deleted.
  await assertProjectActive(repository, ownerId, conversation.project_id);

  const normalized = normalizeMessageInput(input);
  const existingMessages = await repository.listMessages(ownerId, conversation.id);
  const shouldDeriveConversationTitle =
    normalized.content.length > 0 &&
    existingMessages.length === 0 &&
    !(await isFirstConversation(repository, ownerId, conversation));
  const attachments = normalizeAttachmentPaths(ownerId, normalized.attachmentPaths);
  const referenceElementIds = await validateReferenceElements(
    repository,
    ownerId,
    conversation.project_id,
    normalized.referenceElementIds
  );
  const recentContext = formatRecentContext(existingMessages);
  const userMessage = await repository.createMessage({
    owner_id: ownerId,
    conversation_id: conversation.id,
    role: "user",
    content: normalized.content,
    model: null,
    thinking_content: null,
    thinking_seconds: null
  });
  await repository.createAttachments(
    attachments.map((attachment) => ({
      owner_id: ownerId,
      message_id: userMessage.id,
      storage_path: attachment.storagePath,
      mime_type: attachment.mimeType,
      file_size: 1,
      width: null,
      height: null
    }))
  );
  // Sending a new message counts as project activity for recency ordering.
  await repository.touchProject(ownerId, conversation.project_id);

  // Create the assistant placeholder immediately — before running any agent — so a
  // "思考中 / 生成中" turn is recoverable even if the request is interrupted
  // (agent-design.md: each turn first persists user + assistant placeholder).
  const assistantMessage = await repository.createMessage({
    owner_id: ownerId,
    conversation_id: conversation.id,
    role: "assistant",
    content: "",
    model: null,
    thinking_content: null,
    thinking_seconds: null
  });
  await emit(options, {
    type: "turn-created",
    payload: {
      userMessage,
      assistantMessage
    }
  });

  const thinkingStartedAt = normalized.thinkingMode ? Date.now() : null;
  if (normalized.thinkingMode) {
    await emit(options, {
      type: "thinking-started",
      payload: {
        assistantMessageId: assistantMessage.id
      }
    });
  }

  if (shouldDeriveConversationTitle) {
    await deriveConversationTitle(
      repository,
      ownerId,
      conversation.id,
      normalized.content,
      options.textRunner
    );
  }

  // Phase 19 — the tool-calling Planner is the sole LLM routing path. Build the
  // turn context and delegate; the deterministic (no-model) fallback lives inside
  // runTurn for when the Planner yields no usable tool call.
  const ctx: TurnContext = {
    normalized,
    attachments,
    referenceElementIds,
    recentContext,
    userMessage,
    assistantMessage,
    thinkingStartedAt
  };

  return runTurn(repository, ownerId, conversation, ctx, options);
}

type TurnResult = {
  userMessage: MessageRow;
  assistantMessage: MessageRow;
  task: GenerationTaskRow | null;
};

// Phase 19 — the single turn router. The Planner runs first (dual-mode persona),
// the server adjudicates, and in thinking mode the visible plan is produced AFTER
// the decision so it is always consistent with what the turn actually does. When
// the Planner yields no usable tool call, a deterministic (no-model) decision is
// derived from the keyword fallbacks. Event order is preserved:
// turn-created → [thinking-started → thinking-done] → task-created|text-done|clarify-done.
async function runTurn(
  repository: LovartRepository,
  ownerId: string,
  conversation: ConversationRow,
  ctx: TurnContext,
  options: MessageTurnOptions
): Promise<TurnResult> {
  const plannerModel = isEnabledImageModel(ctx.normalized.model)
    ? assertEnabledImageModel(ctx.normalized.model)
    : getDefaultImageModel();
  const validatedReferences = await resolveReferenceSummaries(
    repository,
    ownerId,
    ctx.referenceElementIds
  );

  // 1. Planner — the sole LLM routing call. thinking persona uses a higher clarify
  //    threshold; the server adjudicator's hard rules stay mode-independent.
  const plannerCall = await runPlanner(
    {
      mode: ctx.normalized.thinkingMode ? "thinking" : "fast",
      text: ctx.normalized.content,
      recentContext: ctx.recentContext,
      attachmentCount: Math.min(ctx.attachments.length, plannerModel.referenceImageLimit),
      validatedReferences,
      selectedImageModel: plannerModel.id,
      referenceImageLimit: plannerModel.referenceImageLimit,
      defaultParams: defaultParamsForModel(plannerModel)
    },
    options.plannerRunner
  );

  // 2. Decision — adjudicate a real tool call, or derive deterministically (no
  //    model) when the Planner produced nothing usable (transport failure / no
  //    runner). The deterministic path reuses the keyword fallbacks (no LLM).
  const decision = plannerCall
    ? adjudicate(plannerCall, {
        userText: ctx.normalized.content,
        hasAttachments: ctx.attachments.length > 0,
        hasReferences: ctx.referenceElementIds.length > 0,
        validatedReferenceElementIds: ctx.referenceElementIds
      })
    : await deterministicDecision(ctx);

  // 3. Derive the turn intent FROM THE DECISION so the visible thinking plan and
  //    the routed event can never disagree (no generate-plan-then-clarify).
  const derivedIntent = intentFromDecision(decision);

  // 4. Thinking content — produced AFTER the decision using the derived intent so
  //    the persisted plan reflects what the turn actually does (clarify vs generate).
  let thinkingState: ThinkingState = EMPTY_THINKING;
  if (ctx.normalized.thinkingMode) {
    const thinking = await runThinkingAgent(
      {
        text: ctx.normalized.content,
        intent: derivedIntent,
        recentContext: ctx.recentContext
      },
      options.textRunner
    );
    const thinkingSeconds =
      ctx.thinkingStartedAt !== null
        ? Math.max(0, Math.round((Date.now() - ctx.thinkingStartedAt) / 1000))
        : null;
    thinkingState = {
      thinking,
      thinkingContent: thinking ? JSON.stringify(thinking) : null,
      thinkingSeconds
    };

    if (thinking) {
      await emitThinkingDeltas(options, ctx.assistantMessage.id, thinking);
      await emit(options, {
        type: "thinking-done",
        payload: {
          assistantMessageId: ctx.assistantMessage.id,
          thinkingContent: thinking,
          thinkingSeconds
        }
      });
    }
  }

  // 5. Route.
  if (decision.action === "reply") {
    return routeReply(
      repository,
      ownerId,
      ctx,
      decision,
      derivedIntent,
      thinkingState,
      options
    );
  }

  return routeGenerate(repository, ownerId, conversation, ctx, decision, thinkingState, options);
}

// Reply path — never persist an empty bubble. The event type matches the derived
// intent so the thinking plan (also keyed off derivedIntent) stays consistent.
async function routeReply(
  repository: LovartRepository,
  ownerId: string,
  ctx: TurnContext,
  decision: PlannerDecision,
  derivedIntent: DerivedIntent,
  thinkingState: ThinkingState,
  options: MessageTurnOptions
): Promise<TurnResult> {
  const replyText =
    decision.text && decision.text.trim().length > 0
      ? decision.text
      : "我在，请描述你想生成的画面。";
  const deltaType = derivedIntent === "clarify" ? "clarify-delta" : "text-delta";
  await emitTextDeltas(options, deltaType, ctx.assistantMessage.id, replyText);
  const updated = await repository.updateMessage(ownerId, ctx.assistantMessage.id, {
    content: replyText,
    thinking_content: thinkingState.thinkingContent,
    thinking_seconds: thinkingState.thinkingSeconds
  });
  const finalAssistantMessage = updated ?? ctx.assistantMessage;
  await emit(options, {
    type: derivedIntent === "clarify" ? "clarify-done" : "text-done",
    payload: { assistantMessage: finalAssistantMessage }
  });

  return {
    userMessage: ctx.userMessage,
    assistantMessage: finalAssistantMessage,
    task: null
  };
}

// Generate path — identical lock + lifecycle guardrails as before: active-task
// pre-check, 23505 race catch, never persist a blank prompt, emit task-created.
async function routeGenerate(
  repository: LovartRepository,
  ownerId: string,
  conversation: ConversationRow,
  ctx: TurnContext,
  decision: PlannerDecision,
  thinkingState: ThinkingState,
  options: MessageTurnOptions
): Promise<TurnResult> {
  // Re-validate the requested model at the generate boundary so a disabled/unknown
  // model is a readable 400 (not a silent default), matching the legacy drawing path.
  const model = requireEnabledModel(ctx.normalized.model);
  const activeTask = await repository.findActiveGenerationTaskByProject(
    ownerId,
    conversation.project_id
  );

  if (activeTask) {
    await repository.updateMessage(ownerId, ctx.assistantMessage.id, {
      content: "当前有生成任务进行中，请稍后再试",
      thinking_content: thinkingState.thinkingContent,
      thinking_seconds: thinkingState.thinkingSeconds
    });
    throw conflict("task_in_progress", "A generation task is already in progress");
  }

  // Snapshot the referenced elements to their underlying asset ids at submit time
  // so the reference survives even if the user deletes the element before the task
  // runs (PRD: 提交时锁定引用元素).
  const referenceAssets = await resolveReferenceAssets(
    repository,
    ownerId,
    ctx.referenceElementIds
  );
  await repository.updateMessage(ownerId, ctx.assistantMessage.id, {
    thinking_content: thinkingState.thinkingContent,
    thinking_seconds: thinkingState.thinkingSeconds
  });

  let task: GenerationTaskRow;

  try {
    task = await repository.createGenerationTask({
      owner_id: ownerId,
      project_id: conversation.project_id,
      conversation_id: conversation.id,
      message_id: ctx.assistantMessage.id,
      status: "pending",
      model: model.id,
      thinking_mode: ctx.normalized.thinkingMode,
      // Nullish-coalescing won't catch a defined-but-empty prompt, so guard on
      // trimmed emptiness — never persist a blank/whitespace generation prompt.
      prompt:
        decision.prompt && decision.prompt.trim().length > 0
          ? decision.prompt
          : ctx.normalized.content,
      input_refs: {
        userText: ctx.normalized.content,
        attachments: ctx.attachments.map((attachment) => attachment.storagePath),
        referenceElementIds: ctx.referenceElementIds,
        referenceAssetIds: referenceAssets.assetIds,
        modelParams: decision.params ?? {},
        assetName: normalizeAssetName({
          userMessage: ctx.normalized.content,
          candidate: decision.assetName,
          fallback: "生成图片"
        }),
        negativePrompt: "",
        referenceInstructions: "",
        planner: {
          source: decision.source,
          reasonCode: decision.reasonCode,
          overrodeModel: decision.overrodeModel,
          primaryReferenceElementId: decision.primaryReferenceElementId ?? null,
          ignoredReferences: decision.ignoredReferences ?? [],
          ignoredAttachments: ctx.attachments
            .slice(model.referenceImageLimit)
            .map((attachment) => attachment.storagePath)
        }
      },
      provider: model.provider,
      estimated_seconds: model.estimatedSeconds
    });
  } catch (error) {
    // The DB unique index can reject a racing second task; backfill the assistant
    // placeholder so it doesn't linger empty, then surface the conflict.
    if (error instanceof ApiError && error.code === "task_in_progress") {
      await repository.updateMessage(ownerId, ctx.assistantMessage.id, {
        content: "当前有生成任务进行中，请稍后再试"
      });
    }

    throw error;
  }

  await emit(options, {
    type: "task-created",
    payload: {
      task: toTaskEventPayload(task)
    }
  });

  return {
    userMessage: ctx.userMessage,
    assistantMessage: ctx.assistantMessage,
    task
  };
}

type DerivedIntent = "drawing" | "clarify" | "text";

// Reason codes that signal a clarification (vs. plain chat). The adjudicator's
// overrides are always treated as clarify; a planner-sourced reply is a clarify
// only when its reasonCode reads like a "needs more info" signal.
const CLARIFY_REASON_HINTS = [
  "clarify",
  "missing",
  "brand",
  "reference_only",
  "attachment",
  "unclear",
  "ambiguous",
  "vague",
  "confirm",
  "need_info",
  "underspecified"
];

// Map a decision onto the intent shown to the Thinking Agent AND used to pick the
// route event, so the visible plan and the routed turn can never disagree (A8).
function intentFromDecision(decision: PlannerDecision): DerivedIntent {
  if (decision.action === "generate_image") {
    return "drawing";
  }

  if (decision.source === "adjudicator") {
    return "clarify";
  }

  const code = (decision.reasonCode ?? "").toLowerCase();

  return CLARIFY_REASON_HINTS.some((hint) => code.includes(hint))
    ? "clarify"
    : "text";
}

// Deterministic (no-model) decision used when the Planner yields no usable tool
// call. Reuses runIntentAgent/runImagePromptAgent/runChatAgent WITHOUT a runner so
// they return the keyword fallbacks — no LLM call, identical guardrails downstream.
async function deterministicDecision(ctx: TurnContext): Promise<PlannerDecision> {
  const intent: IntentResult = await runIntentAgent({
    text: ctx.normalized.content,
    attachmentPaths: ctx.attachments.map((attachment) => attachment.storagePath),
    referenceElementIds: ctx.referenceElementIds,
    recentContext: ctx.recentContext
  });

  if (intent.intent === "drawing") {
    const prompt = await runImagePromptAgent({
      text: ctx.normalized.content,
      selectedImageModel: ctx.normalized.model,
      intent
    });

    return {
      action: "generate_image",
      source: "fallback",
      reasonCode: "deterministic_drawing",
      overrodeModel: false,
      prompt: prompt.prompt,
      assetName: prompt.assetName || intent.assetName,
      params: prompt.suggestedParams,
      primaryReferenceElementId: null,
      ignoredReferences: []
    };
  }

  const reply = await runChatAgent({
    text: ctx.normalized.content,
    intent: intent.intent
  });

  return {
    action: "reply",
    source: "fallback",
    reasonCode:
      intent.intent === "clarify" ? "deterministic_clarify" : "deterministic_text",
    overrodeModel: false,
    text: reply
  };
}

function defaultParamsForModel(model: ImageModelConfig) {
  return {
    size: "defaultSize" in model ? model.defaultSize : undefined,
    aspectRatio: "defaultAspectRatio" in model ? model.defaultAspectRatio : undefined,
    imageSize: "defaultImageSize" in model ? model.defaultImageSize : undefined
  };
}

// Validated canvas-element references summarized for the Planner prompt (the model
// may only pick a primaryReferenceElementId from these already-validated ids).
async function resolveReferenceSummaries(
  repository: LovartRepository,
  ownerId: string,
  referenceElementIds: string[]
) {
  const summaries: Array<{
    elementId: string;
    name: string;
    width: number;
    height: number;
  }> = [];

  for (const elementId of referenceElementIds) {
    const element = await repository.findCanvasElementByOwner(ownerId, elementId);

    if (!element) {
      continue;
    }

    const asset = await repository.findGeneratedAssetByOwner(ownerId, element.asset_id);
    summaries.push({
      elementId,
      name: asset?.name ?? "",
      width: Math.round(element.width),
      height: Math.round(element.height)
    });
  }

  return summaries;
}

async function emit(options: MessageTurnOptions, event: MessageTurnEvent) {
  try {
    await options.onEvent?.(event);
  } catch {
    // SSE/client delivery is best-effort. Persisted messages/tasks must still be
    // returned so route handlers can schedule background generation.
  }
}

function withProjectTurnPayload(
  event: MessageTurnEvent,
  project: unknown,
  conversation: unknown
): MessageTurnEvent {
  if (event.type !== "turn-created") {
    return event;
  }

  return {
    ...event,
    payload: {
      project,
      conversation,
      ...event.payload
    }
  };
}

function toTaskEventPayload(task: GenerationTaskRow) {
  return {
    id: task.id,
    project_id: task.project_id,
    conversation_id: task.conversation_id,
    message_id: task.message_id,
    status: task.status,
    model: task.model,
    estimated_seconds: task.estimated_seconds,
    created_at: task.created_at,
    updated_at: task.updated_at
  };
}

async function emitThinkingDeltas(
  options: MessageTurnOptions,
  assistantMessageId: string,
  thinking: ThinkingResult
) {
  if (!options.streamDeltas) {
    return;
  }

  for (const thinkingContent of thinkingSnapshots(thinking)) {
    await emit(options, {
      type: "thinking-delta",
      payload: {
        assistantMessageId,
        thinkingContent
      }
    });
  }
}

async function emitTextDeltas(
  options: MessageTurnOptions,
  type: "text-delta" | "clarify-delta",
  assistantMessageId: string,
  content: string
) {
  if (!options.streamDeltas) {
    return;
  }

  for (const snapshot of textSnapshots(content)) {
    await emit(options, {
      type,
      payload: {
        assistantMessageId,
        content: snapshot
      }
    });
  }
}

function thinkingSnapshots(thinking: ThinkingResult) {
  const summary = typeof thinking.summary === "string" ? thinking.summary : "";
  const steps = Array.isArray(thinking.steps)
    ? thinking.steps.filter((step): step is string => typeof step === "string")
    : [];
  const snapshots: ThinkingResult[] = [];

  if (summary) {
    snapshots.push({ summary, steps: [] });
  }

  steps.forEach((_, index) => {
    snapshots.push({
      summary,
      steps: steps.slice(0, index + 1)
    });
  });

  return snapshots;
}

function textSnapshots(content: string) {
  if (content.length <= 8) {
    return [content];
  }

  const midpoint = Math.ceil(content.length / 2);
  return [content.slice(0, midpoint), content];
}

function normalizeMessageInput(input: MessageSkeletonInput) {
  const content = trimOptionalString(input.text) ?? "";
  const attachmentPaths = uniqueStrings(input.attachmentPaths ?? []);
  const referenceElementIds = uniqueStrings(input.referenceElementIds ?? []);
  const model = requireString(input.model, "invalid_model", "Model is required");

  if (!content && attachmentPaths.length === 0 && referenceElementIds.length === 0) {
    throw badRequest("empty_message", "Message requires text, attachments, or references");
  }

  // Server-side bound to match the PRD client limit (一次最多上传 5 张图片).
  if (attachmentPaths.length > MAX_ATTACHMENTS) {
    throw badRequest("too_many_attachments", "一次最多上传 5 张图片");
  }

  return {
    content,
    attachmentPaths,
    referenceElementIds,
    model,
    thinkingMode: Boolean(input.thinkingMode)
  };
}

async function deriveConversationTitle(
  repository: LovartRepository,
  ownerId: string,
  conversationId: string,
  text: string,
  textRunner?: TextAgentRunner
) {
  const result = await runTitleAgent(
    { target: "conversation", text },
    textRunner
  );
  const title = normalizeDerivedTitle(result.title, "新对话", 80);

  if (title === "新对话") {
    return repository.findConversationByOwner(ownerId, conversationId);
  }

  return repository.updateConversationTitleIfUnset(ownerId, conversationId, title);
}

async function isFirstConversation(
  repository: LovartRepository,
  ownerId: string,
  conversation: { id: string; project_id: string }
) {
  const conversations = await repository.listConversations(
    ownerId,
    conversation.project_id
  );
  const oldest = conversations.reduce<(typeof conversations)[number] | null>(
    (currentOldest, item) => {
      if (!currentOldest || item.created_at < currentOldest.created_at) {
        return item;
      }

      return currentOldest;
    },
    null
  );

  return oldest?.id === conversation.id;
}

function normalizeDerivedTitle(value: string, fallback: string, maxLength: number) {
  const title = value.trim();

  if (!title) {
    return fallback;
  }

  return title.slice(0, maxLength);
}

function normalizeAttachmentPaths(ownerId: string, paths: string[]) {
  return paths.map((path) => {
    const storagePath = requireString(
      path,
      "invalid_attachment",
      "Attachment path is required"
    );
    const prefix = `${ownerId}/attachments/`;
    const extension = storagePath.toLowerCase().split(".").pop() ?? "";
    const mimeType =
      ATTACHMENT_MIME_BY_EXTENSION[
        extension as keyof typeof ATTACHMENT_MIME_BY_EXTENSION
      ];

    if (
      !storagePath.startsWith(prefix) ||
      storagePath.includes("..") ||
      storagePath.includes("//") ||
      !mimeType
    ) {
      throw badRequest(
        "invalid_attachment",
        "Attachment path must belong to the current owner"
      );
    }

    return {
      storagePath,
      mimeType
    };
  });
}

async function validateReferenceElements(
  repository: LovartRepository,
  ownerId: string,
  projectId: string,
  referenceElementIds: string[]
) {
  if (referenceElementIds.length > 5) {
    throw badRequest("invalid_reference", "A message can reference at most 5 elements");
  }

  for (const elementId of referenceElementIds) {
    const element = await repository.findCanvasElementByOwner(ownerId, elementId);

    if (!element || element.project_id !== projectId) {
      throw badRequest(
        "invalid_reference",
        "Reference element must belong to the current project"
      );
    }
  }

  return referenceElementIds;
}

function uniqueStrings(values: string[]) {
  return [...new Set(values.filter((value) => typeof value === "string"))];
}

// Compact recent-turn context passed to the text agents so multi-turn edits and
// references read in light of the conversation so far (agent-design.md).
function formatRecentContext(messages: MessageRow[]) {
  const recent = messages.slice(-6);

  return recent
    .map((message) => {
      const role = message.role === "user" ? "用户" : "助手";
      const text = (message.content ?? "").trim().slice(0, 200);
      return text ? `${role}：${text}` : "";
    })
    .filter((line) => line.length > 0)
    .join("\n");
}

// Resolve referenced canvas elements to their underlying generated-asset ids
// (the snapshot stored on the task) and human-readable names (for the Prompt Agent).
async function resolveReferenceAssets(
  repository: LovartRepository,
  ownerId: string,
  referenceElementIds: string[]
) {
  const assetIds: string[] = [];
  const names: string[] = [];

  for (const elementId of referenceElementIds) {
    const element = await repository.findCanvasElementByOwner(ownerId, elementId);

    if (!element) {
      continue;
    }

    const asset = await repository.findGeneratedAssetByOwner(ownerId, element.asset_id);

    if (asset) {
      assetIds.push(asset.id);
      names.push(asset.name);
    }
  }

  return { assetIds, names };
}
