"use client";

import {
  ArrowUp,
  AtSign,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Download,
  Eye,
  FileImage,
  Loader2,
  PanelRightClose,
  PanelRightOpen,
  Plus,
  RefreshCw,
  Search,
  X,
  ZoomIn,
  ZoomOut
} from "lucide-react";
import { FormEvent, useEffect, useMemo, useRef, useState } from "react";
import dynamic from "next/dynamic";
import { useRouter } from "next/navigation";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ApiClientError,
  cancelTask,
  createConversation,
  createMessageStream,
  getAssetDownload,
  getProject,
  getProjectActiveTask,
  listConversationAttachments,
  listConversationTasks,
  listProjectAssets,
  listMessages,
  renameProject,
  retryTask,
  uploadAttachmentFile,
  watchTaskStream
} from "@/lib/frontend/api-client";
import { downloadFromUrl } from "@/lib/frontend/download";
import { generationErrorText } from "@/lib/api/generation-error-text";
import { supersededFailedMessageIds } from "@/lib/frontend/task-supersession";
import { validateImageAttachments } from "@/lib/frontend/upload-validation";
import { getEnabledImageModels, IMAGE_MODELS } from "@/lib/image-provider/models";
import type {
  AssetDownloadResponse,
  ConversationAttachment,
  MessageTurnResponse,
  MessageTurnStreamEvent
} from "@/lib/frontend/api-client";
import type {
  CanvasElementRow,
  ConversationRow,
  GeneratedAssetRow,
  GenerationTaskRow,
  MessageRow
} from "@/lib/api/types";
import {
  AttachmentThumbs,
  ConfirmDialog,
  ModelSelect,
  ThinkingToggle
} from "./lovart-ui";
import { AssistantMessageRenderer } from "./assistant-message-renderer";
import { useAnonymousSession } from "./use-anonymous-session";

const KonvaCanvasWorkspace = dynamic(
  () =>
    import("./konva-canvas-workspace").then((module) => module.KonvaCanvasWorkspace),
  {
    ssr: false,
    loading: () => (
      <div className="flex h-full items-center justify-center gap-2 text-sm text-[var(--muted)]">
        <Loader2 className="animate-spin" size={17} />
        加载画布
      </div>
    )
  }
);

type PendingConversationSwitch =
  | { kind: "new" }
  | { kind: "switch"; conversationId: string };

// PRD: a message may reference up to 5 canvas elements (hard cap). The selected
// model's referenceImageLimit is a SOFT limit — extra refs are kept but the user
// is told only N take effect; the backend clips to the model limit.
const REFERENCE_MAX = 5;
const EMPTY_DOWNLOADS: Record<string, AssetDownloadResponse> = {};

type LocalMessage = MessageRow & {
  localStatus?: "waiting" | "thinking" | "generation" | "error";
  localPending?: boolean;
  localError?: string | null;
  localAttachmentFiles?: File[];
  thinkingActive?: boolean;
};

type LocalTask = GenerationTaskRow & {
  localPending?: boolean;
};

type OptimisticTurn = {
  id: string;
  conversationId: string;
  userMessage: LocalMessage;
  assistantMessage: LocalMessage;
  task: LocalTask | null;
};

// A turn is "unresolved" while the last persisted message is an unanswered user
// message, or an assistant placeholder is still empty (awaiting its reply or the
// generation result). The message/task queries poll while this holds so a turn
// started elsewhere — e.g. via a home→project navigation, where this page has no
// optimistic stream state — is picked up reactively instead of silently stalling.
function hasUnresolvedTurn(messages: Array<{ role: string; content: string | null }>) {
  if (messages.length === 0) {
    return false;
  }

  const last = messages[messages.length - 1];
  const emptyAssistant = messages.some(
    (message) => message.role === "assistant" && !(message.content ?? "").trim()
  );

  return last.role === "user" || emptyAssistant;
}

export function CanvasPage({ projectId }: { projectId: string }) {
  const router = useRouter();
  const queryClient = useQueryClient();
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const promptInputRef = useRef<HTMLTextAreaElement | null>(null);
  const authState = useAnonymousSession();
  const [selectedConversationId, setSelectedConversationId] = useState<string | null>(null);
  const [draft, setDraft] = useState("");
  const [thinkingMode, setThinkingMode] = useState(false);
  const [attachments, setAttachments] = useState<File[]>([]);
  const [manualReferences, setManualReferences] = useState<CanvasElementRow[]>([]);
  const [autoReference, setAutoReference] = useState<CanvasElementRow | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [isRenaming, setIsRenaming] = useState(false);
  const [titleDraft, setTitleDraft] = useState("");
  const [sending, setSending] = useState(false);
  const [panelCollapsed, setPanelCollapsed] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [historyQuery, setHistoryQuery] = useState("");
  const [uploadMenuOpen, setUploadMenuOpen] = useState(false);
  const [mentionOpen, setMentionOpen] = useState(false);
  const [mentionQuery, setMentionQuery] = useState("");
  const [pendingSwitch, setPendingSwitch] = useState<PendingConversationSwitch | null>(null);
  const [preview, setPreview] = useState<{ url: string; fileName: string } | null>(null);
  const [previewScale, setPreviewScale] = useState(1);
  const [selectedModelDrafts, setSelectedModelDrafts] = useState<Record<string, string | null>>(
    () => {
      try {
        const saved =
          typeof window !== "undefined"
            ? window.localStorage.getItem(`lovart:model:${projectId}`)
            : null;
        return saved ? { [projectId]: saved } : {};
      } catch {
        return {};
      }
    }
  );
  const [optimisticTurns, setOptimisticTurns] = useState<OptimisticTurn[]>([]);
  const [recentCanceledTask, setRecentCanceledTask] = useState<GenerationTaskRow | null>(
    null
  );
  const activeSendRef = useRef<{ turnId: string; controller: AbortController } | null>(
    null
  );
  const canceledTaskTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const previousProjectActiveTaskRef = useRef<{
    id: string;
    conversationId: string;
  } | null>(null);

  function openPreview(next: { url: string; fileName: string }) {
    setPreviewScale(1);
    setPreview(next);
  }
  const modelOptions = useMemo(() => getEnabledImageModels(), []);

  // When arriving from a homepage submission, the project title is derived
  // asynchronously — poll briefly until it replaces the "Untitled" placeholder.
  const [titlePending] = useState(
    () =>
      typeof window !== "undefined" &&
      new URLSearchParams(window.location.search).get("titlePending") === "1"
  );
  const titlePollsRef = useRef(0);

  const projectQuery = useQuery({
    queryKey: ["project", projectId],
    queryFn: () => getProject(projectId),
    enabled: authState === "ready",
    refetchInterval: (query) => {
      if (!titlePending) {
        return false;
      }

      const current = query.state.data?.project;

      if (current && current.title !== "Untitled") {
        return false;
      }

      if (titlePollsRef.current >= 6) {
        return false;
      }

      titlePollsRef.current += 1;
      return 1500;
    }
  });
  const project = projectQuery.data?.project ?? null;
  const conversations = useMemo(
    () => projectQuery.data?.conversations ?? [],
    [projectQuery.data]
  );
  const canvasElements = projectQuery.data?.canvasElements ?? [];
  const selectedModel =
    selectedModelDrafts[projectId] ?? project?.selected_model ?? "gpt-image-2-vip";
  const referenceLimit =
    IMAGE_MODELS[selectedModel as keyof typeof IMAGE_MODELS]?.referenceImageLimit ?? 1;

  const assetsQuery = useQuery({
    queryKey: ["assets", projectId],
    queryFn: () => listProjectAssets(projectId),
    enabled: authState === "ready"
  });
  const assets = useMemo(() => assetsQuery.data ?? [], [assetsQuery.data]);
  const assetById = useMemo(
    () => new Map(assets.map((asset) => [asset.id, asset])),
    [assets]
  );
  const assetIdsKey = useMemo(
    () =>
      assets
        .map((asset) => asset.id)
        .sort()
        .join("|"),
    [assets]
  );
  const downloadsQuery = useQuery({
    queryKey: ["asset-downloads", projectId, assetIdsKey],
    queryFn: async () => {
      const entries = await Promise.all(
        assets.map(async (asset) => [asset.id, await getAssetDownload(asset.id)] as const)
      );

      return Object.fromEntries(entries);
    },
    enabled: authState === "ready" && assets.length > 0,
    // Re-sign download URLs before the 1h signature expires so long-open canvases
    // keep loading images.
    refetchInterval: 50 * 60 * 1000
  });
  const downloads = downloadsQuery.data ?? EMPTY_DOWNLOADS;

  const references = useMemo(() => {
    const ids = new Set<string>();
    const items: CanvasElementRow[] = [];

    for (const item of manualReferences) {
      if (!ids.has(item.id)) {
        ids.add(item.id);
        items.push(item);
      }
    }

    if (autoReference && !ids.has(autoReference.id)) {
      items.push(autoReference);
    }

    return items;
  }, [autoReference, manualReferences]);

  const hasDraft =
    draft.trim().length > 0 || attachments.length > 0 || references.length > 0;

  const currentConversationIsLocal =
    selectedConversationId?.startsWith("local-") ?? false;
  const optimisticLocalConversation = useMemo(
    () =>
      currentConversationIsLocal && selectedConversationId
        ? makeLocalConversation({
            id: selectedConversationId,
            ownerId: project?.owner_id ?? "local",
            projectId,
            thinkingMode
          })
        : null,
    [
      currentConversationIsLocal,
      project?.owner_id,
      projectId,
      selectedConversationId,
      thinkingMode
    ]
  );
  const currentConversation = currentConversationIsLocal
    ? null
    : (conversations.find((conversation) => conversation.id === selectedConversationId) ??
      conversations[0] ??
      null);
  const activeConversation = currentConversation ?? optimisticLocalConversation;
  const currentConversationId = activeConversation?.id ?? null;

  // The first (oldest) conversation has no title of its own; it shows the project
  // title. Later untitled conversations fall back to "新对话".
  const firstConversationId = useMemo(() => {
    if (conversations.length === 0) {
      return null;
    }

    return [...conversations].sort((a, b) =>
      a.created_at.localeCompare(b.created_at)
    )[0]?.id ?? null;
  }, [conversations]);

  function conversationLabel(conversation: ConversationRow) {
    if (conversation.title) {
      return conversation.title;
    }

    if (conversation.id === firstConversationId) {
      return project?.title ?? "Untitled";
    }

    return "新对话";
  }

  // Thinking mode is a conversation-level setting. Sync it into local state once
  // per conversation so the value carried from Home (or a switched conversation)
  // is used by the next send, instead of the local default.
  const [syncedThinkingConversationId, setSyncedThinkingConversationId] = useState<
    string | null
  >(null);

  if (activeConversation && activeConversation.id !== syncedThinkingConversationId) {
    setSyncedThinkingConversationId(activeConversation.id);
    setThinkingMode(activeConversation.thinking_mode);
  }

  const messagesQuery = useQuery({
    queryKey: ["messages", currentConversationId],
    queryFn: () => listMessages(currentConversationId!),
    enabled:
      authState === "ready" &&
      Boolean(currentConversationId) &&
      !currentConversationIsLocal,
    refetchInterval: (query) =>
      hasUnresolvedTurn((query.state.data as MessageRow[] | undefined) ?? []) ? 2000 : false
  });
  const messages = useMemo(() => messagesQuery.data ?? [], [messagesQuery.data]);
  const optimisticConversationTurns = useMemo(
    () =>
      optimisticTurns.filter(
        (turn) => currentConversationId && turn.conversationId === currentConversationId
      ),
    [currentConversationId, optimisticTurns]
  );
  const visibleMessages = useMemo(
    () => mergeVisibleMessages(messages, optimisticConversationTurns),
    [messages, optimisticConversationTurns]
  );

  const tasksQuery = useQuery({
    queryKey: ["conversation-tasks", currentConversationId],
    queryFn: () => listConversationTasks(currentConversationId!),
    enabled:
      authState === "ready" &&
      Boolean(currentConversationId) &&
      !currentConversationIsLocal,
    refetchInterval: (query) => {
      const tasks = (query.state.data as GenerationTaskRow[] | undefined) ?? [];
      const active = tasks.some(
        (task) => task.status === "pending" || task.status === "running"
      );
      return active || hasUnresolvedTurn(messages) ? 2000 : false;
    }
  });
  const tasks = useMemo(() => tasksQuery.data ?? [], [tasksQuery.data]);
  const optimisticTasks = useMemo(
    () =>
      optimisticConversationTurns
        .map((turn) => turn.task)
        .filter((task): task is LocalTask => Boolean(task)),
    [optimisticConversationTurns]
  );
  const visibleTasks = useMemo(
    () => mergeVisibleTasks(tasks, optimisticTasks),
    [tasks, optimisticTasks]
  );
  const taskByMessageId = useMemo(
    () => new Map(visibleTasks.map((task) => [task.message_id, task])),
    [visibleTasks]
  );
  const supersededFailedMessages = useMemo(
    () => supersededFailedMessageIds(visibleTasks),
    [visibleTasks]
  );
  const renderableMessages = useMemo(
    () => visibleMessages.filter((message) => !supersededFailedMessages.has(message.id)),
    [supersededFailedMessages, visibleMessages]
  );

  const attachmentsQuery = useQuery({
    queryKey: ["conversation-attachments", currentConversationId],
    queryFn: () => listConversationAttachments(currentConversationId!),
    enabled:
      authState === "ready" &&
      Boolean(currentConversationId) &&
      !currentConversationIsLocal
  });
  const attachmentsByMessageId = useMemo(() => {
    const map = new Map<string, ConversationAttachment[]>();

    for (const attachment of attachmentsQuery.data ?? []) {
      const existing = map.get(attachment.messageId);

      if (existing) {
        existing.push(attachment);
      } else {
        map.set(attachment.messageId, [attachment]);
      }
    }

    return map;
  }, [attachmentsQuery.data]);
  const projectActiveTaskQuery = useQuery({
    queryKey: ["project-active-task", projectId],
    queryFn: () => getProjectActiveTask(projectId),
    enabled: authState === "ready" && Boolean(project),
    refetchInterval: (query) => {
      const task = query.state.data as GenerationTaskRow | null | undefined;
      return task || hasUnresolvedTurn(messages) ? 2000 : false;
    }
  });
  const projectActiveTask = projectActiveTaskQuery.data ?? null;
  const projectOptimisticActiveTask = optimisticTurns
    .map((turn) => turn.task)
    .find((task) => task?.status === "pending" || task?.status === "running") ?? null;
  const activeGenerationTask = projectActiveTask ?? projectOptimisticActiveTask;
  const visibleGenerationStatusTask = activeGenerationTask ?? recentCanceledTask;
  const canSend = !sending && hasDraft && !Boolean(activeGenerationTask);
  const messageGroups = useMemo(
    () => buildMessageGroups(renderableMessages),
    [renderableMessages]
  );
  const canvasPlaceholderTask = useMemo(() => {
    if (projectActiveTask) {
      return projectActiveTask;
    }

    // Only surface a failure placeholder when the most recent task in this
    // conversation failed; a newer success/cancel clears it so a stale failed
    // task never lingers on top of a populated canvas.
    const latest = [...tasks]
      .sort((a, b) => a.created_at.localeCompare(b.created_at))
      .at(-1);

    return latest?.status === "failed" ? latest : null;
  }, [projectActiveTask, tasks]);

  // Close the chat image preview on Escape.
  useEffect(() => {
    if (!preview) {
      return;
    }

    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setPreview(null);
      }
    }

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [preview]);

  useEffect(
    () => () => {
      if (canceledTaskTimerRef.current) {
        clearTimeout(canceledTaskTimerRef.current);
      }
    },
    []
  );

  // When a task reaches a terminal state, refresh canvas + asset views.
  const activeTaskSignature = tasks
    .map((task) => `${task.id}:${task.status}`)
    .join("|");
  useEffect(() => {
    if (!currentConversationId) {
      return;
    }

    void queryClient.invalidateQueries({ queryKey: ["project", projectId] });
    void queryClient.invalidateQueries({ queryKey: ["assets", projectId] });
    void queryClient.invalidateQueries({ queryKey: ["messages", currentConversationId] });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeTaskSignature]);

  const projectActiveTaskSignature = projectActiveTask
    ? `${projectActiveTask.id}:${projectActiveTask.conversation_id}`
    : "none";
  useEffect(() => {
    if (projectActiveTask) {
      previousProjectActiveTaskRef.current = {
        id: projectActiveTask.id,
        conversationId: projectActiveTask.conversation_id
      };
      return;
    }

    const previous = previousProjectActiveTaskRef.current;

    if (!previous) {
      return;
    }

    previousProjectActiveTaskRef.current = null;
    void queryClient.invalidateQueries({ queryKey: ["project-active-task", projectId] });
    void queryClient.invalidateQueries({ queryKey: ["project", projectId] });
    void queryClient.invalidateQueries({ queryKey: ["assets", projectId] });
    void queryClient.invalidateQueries({
      queryKey: ["messages", previous.conversationId]
    });
    void queryClient.invalidateQueries({
      queryKey: ["conversation-tasks", previous.conversationId]
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [projectActiveTaskSignature]);

  const taskStreamTaskId =
    activeGenerationTask &&
    !activeGenerationTask.id.startsWith("local-") &&
    !isTerminalTaskStatus(activeGenerationTask.status)
      ? activeGenerationTask.id
      : null;
  useEffect(() => {
    if (!taskStreamTaskId) {
      return;
    }

    const controller = new AbortController();

    const applyTaskStreamUpdate = (task: GenerationTaskRow) => {
      queryClient.setQueryData<GenerationTaskRow[]>(
        ["conversation-tasks", task.conversation_id],
        (current) => upsertTaskRow(current ?? [], task)
      );
      queryClient.setQueryData<GenerationTaskRow | null>(
        ["project-active-task", projectId],
        (current) => (isTerminalTaskStatus(task.status) ? null : mergeTaskRow(current, task))
      );
      setOptimisticTurns((current) =>
        current.map((turn) =>
          turn.task?.id === task.id
            ? {
                ...turn,
                task: {
                  ...mergeTaskRow(turn.task, task),
                  localPending: false
                }
              }
            : turn
        )
      );

      if (isTerminalTaskStatus(task.status)) {
        void queryClient.invalidateQueries({ queryKey: ["project-active-task", projectId] });
        void queryClient.invalidateQueries({ queryKey: ["project", projectId] });
        void queryClient.invalidateQueries({ queryKey: ["assets", projectId] });
        void queryClient.invalidateQueries({
          queryKey: ["messages", task.conversation_id]
        });
        void queryClient.invalidateQueries({
          queryKey: ["conversation-tasks", task.conversation_id]
        });
      }
    };

    void watchTaskStream(taskStreamTaskId, {
      signal: controller.signal,
      onEvent: (event) => {
        if (event.type === "task-updated" && event.task) {
          applyTaskStreamUpdate(event.task);
        }
      }
    }).catch(() => {
      // Existing React Query refetch intervals remain as a fallback if SSE drops.
    });

    return () => controller.abort();
  }, [projectId, queryClient, taskStreamTaskId]);

  function applyConversationSwitch(action: PendingConversationSwitch) {
    setDraft("");
    setAttachments([]);
    setManualReferences([]);
    setAutoReference(null);
    setNotice(null);

    if (action.kind === "new") {
      void handleCreateConversation(thinkingMode);
    } else if (action.kind === "switch") {
      const conversation = conversations.find((item) => item.id === action.conversationId);
      setSelectedConversationId(action.conversationId);
      if (conversation) {
        setThinkingMode(conversation.thinking_mode);
      }
    }
  }

  function requestConversationSwitch(action: PendingConversationSwitch) {
    if (hasDraft) {
      setPendingSwitch(action);
      return;
    }

    applyConversationSwitch(action);
  }

  async function handleCreateConversation(useThinkingMode: boolean) {
    const conversation = await createConversation(projectId, {
      title: null,
      thinkingMode: useThinkingMode
    });
    setSelectedConversationId(conversation.id);
    await queryClient.invalidateQueries({ queryKey: ["project", projectId] });
    return conversation;
  }

  function handleNewConversation() {
    // No duplicate empty conversation when the current one is already empty + no draft.
    if (!hasDraft && visibleMessages.length === 0 && currentConversationId) {
      promptInputRef.current?.focus();
      return;
    }

    setPendingSwitch({ kind: "new" });
  }

  function handleThinkingToggle() {
    setThinkingMode((value) => !value);
  }

  async function handleSend(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    if (!canSend) {
      return;
    }

    const submittedText = draft;
    const submittedAttachments = [...attachments];
    const submittedReferences = references.map((reference) => reference.id);
    const submittedModel = selectedModel;
    const submittedThinkingMode = thinkingMode;
    const shouldCreateConversationForSend =
      !currentConversationId ||
      currentConversationIsLocal ||
      (currentConversation !== null &&
        !currentConversationIsLocal &&
        visibleMessages.length > 0 &&
        currentConversation.thinking_mode !== submittedThinkingMode);
    const optimisticConversationId = shouldCreateConversationForSend
      ? makeLocalId("conversation")
      : currentConversationId!;
    const optimisticTurn = createOptimisticTurn({
      conversationId: optimisticConversationId,
      text: submittedText,
      attachmentFiles: submittedAttachments,
      referenceElementIds: submittedReferences,
      model: submittedModel,
      thinkingMode: submittedThinkingMode,
      projectId,
      ownerId: project?.owner_id ?? "local"
    });

    setSending(true);
    setNotice(null);
    setSelectedConversationId(optimisticConversationId);
    setOptimisticTurns((current) => [...current, optimisticTurn]);
    setDraft("");
    setAttachments([]);
    setManualReferences([]);
    setAutoReference(null);

    try {
      let conversationId = shouldCreateConversationForSend ? null : currentConversationId;

      if (!conversationId) {
        const conversation = await createConversation(projectId, {
          title: null,
          thinkingMode: submittedThinkingMode
        });
        conversationId = conversation.id;
        setSelectedConversationId(conversation.id);
        setOptimisticTurns((current) =>
          current.map((turn) =>
            turn.id === optimisticTurn.id
              ? reassignOptimisticTurnConversation(turn, conversation.id)
              : turn
          )
        );
      }

      const attachmentPaths = await Promise.all(
        submittedAttachments.map((file) => uploadAttachmentFile(file))
      );
      const controller = new AbortController();
      activeSendRef.current = { turnId: optimisticTurn.id, controller };
      const result = await createMessageStream(
        conversationId,
        {
          text: submittedText,
          attachmentPaths,
          referenceElementIds: submittedReferences,
          model: submittedModel,
          thinkingMode: submittedThinkingMode
        },
        {
          signal: controller.signal,
          onEvent: (streamEvent) =>
            patchOptimisticTurnFromStreamEvent(optimisticTurn.id, streamEvent)
        }
      );

      if (result) {
        setOptimisticTurns((current) =>
          current.map((turn) =>
            turn.id === optimisticTurn.id ? patchOptimisticTurnFromResponse(turn, result) : turn
          )
        );
      }

      await queryClient.invalidateQueries({ queryKey: ["project", projectId] });
      await queryClient.invalidateQueries({ queryKey: ["messages", conversationId] });
      await queryClient.invalidateQueries({ queryKey: ["conversation-tasks", conversationId] });
      await queryClient.invalidateQueries({
        queryKey: ["conversation-attachments", conversationId]
      });
      await queryClient.invalidateQueries({ queryKey: ["project-active-task", projectId] });
      setOptimisticTurns((current) =>
        current.filter((turn) => turn.id !== optimisticTurn.id)
      );
    } catch (error) {
      if (error instanceof DOMException && error.name === "AbortError") {
        setOptimisticTurns((current) =>
          current.map((turn) =>
            turn.id === optimisticTurn.id
              ? markOptimisticTurnCanceled(turn)
              : turn
          )
        );
      } else {
        const message = error instanceof Error ? error.message : "网络异常，请重试";
        setNotice(message);
        setOptimisticTurns((current) =>
          current.map((turn) =>
            turn.id === optimisticTurn.id
              ? markOptimisticTurnError(turn, message)
              : turn
          )
        );
      }
    } finally {
      if (activeSendRef.current?.turnId === optimisticTurn.id) {
        activeSendRef.current = null;
      }
      setSending(false);
    }
  }

  function patchOptimisticTurnFromStreamEvent(
    turnId: string,
    streamEvent: MessageTurnStreamEvent
  ) {
    setOptimisticTurns((current) =>
      current.map((turn) =>
        turn.id === turnId ? patchOptimisticTurnFromEvent(turn, streamEvent) : turn
      )
    );
  }

  function handleModelChange(model: string) {
    setSelectedModelDrafts((current) => ({
      ...current,
      [projectId]: model
    }));

    // Model is a project-level preference scoped to this browser (the app's data
    // is browser-scoped anyway). Persisting via localStorage instead of the DB
    // honors the PRD rule that switching the model WITHOUT sending a message must
    // not update the project's time or reorder it in "最近项目".
    try {
      window.localStorage.setItem(`lovart:model:${projectId}`, model);
    } catch {
      // ignore storage failures; the in-session selection still applies
    }
  }

  async function handleRename() {
    if (!project || !titleDraft.trim()) {
      setIsRenaming(false);
      return;
    }

    await renameProject(project.id, titleDraft.trim());
    setIsRenaming(false);
    await queryClient.invalidateQueries({ queryKey: ["project", projectId] });
  }

  function showRecentCanceledTask(task: GenerationTaskRow) {
    setRecentCanceledTask(task);

    if (canceledTaskTimerRef.current) {
      clearTimeout(canceledTaskTimerRef.current);
    }

    canceledTaskTimerRef.current = setTimeout(() => {
      setRecentCanceledTask((current) => (current?.id === task.id ? null : current));
    }, 3000);
  }

  async function handleCancelTask(taskId?: string) {
    const targetTaskId = taskId ?? activeGenerationTask?.id;

    if (!targetTaskId) {
      return;
    }

    if (targetTaskId.startsWith("local-")) {
      const targetTurn = optimisticTurns.find((turn) => turn.task?.id === targetTaskId);

      if (targetTurn && activeSendRef.current?.turnId === targetTurn.id) {
        activeSendRef.current.controller.abort();
      }

      setOptimisticTurns((current) =>
        current.map((turn) =>
          turn.task?.id === targetTaskId ? markOptimisticTurnCanceled(turn) : turn
        )
      );

      if (targetTurn?.task) {
        const now = new Date().toISOString();
        showRecentCanceledTask({
          ...targetTurn.task,
          status: "canceled",
          finished_at: now,
          updated_at: now
        });
      }
      return;
    }

    try {
      const canceled = await cancelTask(targetTaskId);

      if (canceled.status === "canceled") {
        showRecentCanceledTask(canceled);
      }

      await tasksQuery.refetch();
      await projectActiveTaskQuery.refetch();
      await queryClient.invalidateQueries({ queryKey: ["project-active-task", projectId] });
    } catch (error) {
      setNotice(displayApiError(error));
    }
  }

  async function handleRetryTask(taskId: string) {
    try {
      const result = await retryTask(taskId);
      setSelectedConversationId(result.task.conversation_id);
      await queryClient.invalidateQueries({ queryKey: ["conversation-tasks", result.task.conversation_id] });
      await queryClient.invalidateQueries({ queryKey: ["messages", result.task.conversation_id] });
      await queryClient.invalidateQueries({ queryKey: ["project-active-task", projectId] });
    } catch (error) {
      setNotice(displayApiError(error));
    }
  }

  function handleFileSelect(files: FileList | null) {
    setUploadMenuOpen(false);

    if (!files) {
      return;
    }

    const result = validateImageAttachments([...attachments, ...Array.from(files)]);
    setAttachments(result.accepted);
    const reasons = [...new Set(result.errors.map((item) => item.message))];
    setNotice(reasons.length > 0 ? reasons.join("；") : null);
  }

  function handleDraftChange(value: string, caret: number) {
    // Open the @-mention picker whenever an "@" was just typed at the caret —
    // anywhere in the text, not only at the end — and strip that "@" (references
    // are added as tags above the input, not as inline text tokens).
    if (value.length === draft.length + 1 && value[caret - 1] === "@") {
      setDraft(value.slice(0, caret - 1) + value.slice(caret));
      setMentionQuery("");
      setMentionOpen(true);
      return;
    }

    setDraft(value);
  }

  function addReference(element: CanvasElementRow) {
    setManualReferences((current) => {
      if (current.some((item) => item.id === element.id)) {
        return current;
      }

      // The element being sent is `manual ∪ {autoReference}`, so the cap must
      // count the active auto reference too — otherwise a 6th distinct element
      // slips past while autoReference already occupies the 5th slot.
      const nextCount = composeReferences([...current, element], autoReference).length;

      if (nextCount > REFERENCE_MAX) {
        setNotice("一次最多引用 5 个画布元素");
        return current;
      }

      return [...current, element];
    });
  }

  function setCanvasReference(element: CanvasElementRow | null) {
    if (!element) {
      setAutoReference(null);
      return;
    }

    const nextCount = composeReferences(manualReferences, element).length;

    if (nextCount > REFERENCE_MAX) {
      setNotice("一次最多引用 5 个画布元素");
      return;
    }

    setAutoReference(element);
  }

  function removeReference(elementId: string) {
    setManualReferences((current) => current.filter((item) => item.id !== elementId));
    setAutoReference((current) => (current?.id === elementId ? null : current));
  }

  function focusPromptInput() {
    if (panelCollapsed) {
      setPanelCollapsed(false);
      requestAnimationFrame(() => {
        promptInputRef.current?.focus();
      });

      return;
    }

    promptInputRef.current?.focus();
  }

  function composeReferences(manual: CanvasElementRow[], activeAuto: CanvasElementRow | null) {
    const ids = new Set(manual.map((item) => item.id));

    if (activeAuto && !ids.has(activeAuto.id)) {
      ids.add(activeAuto.id);
    }

    return [...ids];
  }

  async function handleDownloadUrl(url: string, fileName: string) {
    try {
      await downloadFromUrl(url, fileName);
    } catch {
      setNotice("下载失败，链接可能已过期，请重试");
    }
  }

  const mentionCandidates = canvasElements.filter((element) => {
    const name = assetById.get(element.asset_id)?.name ?? "";
    return mentionQuery.trim().length === 0
      ? true
      : name.toLowerCase().includes(mentionQuery.trim().toLowerCase());
  });
  const filteredConversations = conversations.filter((conversation) =>
    historyQuery.trim().length === 0
      ? true
      : conversationLabel(conversation)
          .toLowerCase()
          .includes(historyQuery.trim().toLowerCase())
  );

  return (
    <main className="h-screen min-w-[1280px] overflow-hidden text-[var(--ink)]">
      <div
        className="grid h-screen"
        style={{
          gridTemplateColumns: panelCollapsed
            ? "minmax(0, 1fr) 0px"
            : "minmax(0, 1fr) 380px"
        }}
      >
        <section className="relative flex h-screen min-w-0 flex-col overflow-hidden">
          <div className="relative flex-1 overflow-hidden bg-[var(--canvas)]">
            <div className="pointer-events-none absolute left-6 top-5 z-30 flex items-center gap-3">
              <button
                type="button"
                onClick={() => router.push("/")}
                title="返回首页"
                className="pointer-events-auto flex h-11 w-11 items-center justify-center rounded-xl bg-[var(--ink)] text-sm font-semibold text-white shadow-[0_14px_34px_rgba(25,24,22,0.18)]"
              >
                LV
              </button>
              <div className="pointer-events-auto flex min-w-0 items-center gap-2">
                {isRenaming ? (
                  <input
                    value={titleDraft}
                    maxLength={50}
                    onChange={(event) => setTitleDraft(event.target.value)}
                    onBlur={handleRename}
                    onKeyDown={(event) => {
                      if (event.key === "Enter") {
                        void handleRename();
                      }
                      if (event.key === "Escape") {
                        setIsRenaming(false);
                      }
                    }}
                    className="h-10 max-w-80 rounded-lg border border-[var(--line)] bg-white/94 px-3 text-lg font-semibold shadow-[0_14px_34px_rgba(25,24,22,0.12)] outline-none"
                    autoFocus
                  />
                ) : (
                  <button
                    type="button"
                    title="点击重命名项目"
                    onClick={() => {
                      setTitleDraft(project?.title ?? "Untitled");
                      setIsRenaming(true);
                    }}
                    className="max-w-80 truncate text-left text-xl font-semibold text-[var(--ink)] drop-shadow-[0_1px_0_rgba(255,255,255,0.7)]"
                  >
                    {project?.title ?? "Untitled"}
                  </button>
                )}
                <span
                  title="已保存"
                  className="flex h-7 w-7 items-center justify-center rounded-full bg-white/70 text-[var(--muted)] shadow-[0_8px_22px_rgba(25,24,22,0.08)] backdrop-blur"
                >
                  <CheckCircle2 size={14} />
                </span>
              </div>
            </div>

            {project ? (
              <KonvaCanvasWorkspace
                assets={assets}
                downloads={downloads}
                elements={canvasElements}
                activeTask={canvasPlaceholderTask}
                onChanged={async () => {
                  await queryClient.invalidateQueries({ queryKey: ["project", projectId] });
                  // Invalidating assets refreshes the asset list; the downloads
                  // query is keyed off the asset ids, so it re-signs only when the
                  // asset set actually changes. Geometry-only mutations (move /
                  // resize / reorder) must not force a full re-sign + re-download.
                  await queryClient.invalidateQueries({ queryKey: ["assets", projectId] });
                }}
                onFocusPrompt={() => focusPromptInput()}
                onReferenceChange={setCanvasReference}
                onElementRemoved={removeReference}
                onTaskCancel={handleCancelTask}
                onTaskRetry={handleRetryTask}
                onNotice={setNotice}
                project={project}
              />
            ) : projectQuery.isError ? (
              <div className="flex h-full flex-col items-center justify-center gap-3 text-sm text-[var(--muted)]">
                <p className="font-medium text-[var(--ink)]">项目加载失败</p>
                <button
                  type="button"
                  onClick={() => router.push("/projects")}
                  className="rounded-md border border-[var(--line)] bg-white px-4 py-2 text-sm text-[var(--ink)]"
                >
                  返回项目
                </button>
              </div>
            ) : (
              <div className="flex h-full items-center justify-center gap-2 text-sm text-[var(--muted)]">
                <Loader2 className="animate-spin" size={17} />
                加载画布
              </div>
            )}

            {panelCollapsed ? (
              <button
                type="button"
                title="展开对话"
                onClick={() => setPanelCollapsed(false)}
                className="absolute right-0 top-1/2 flex h-12 w-7 -translate-y-1/2 items-center justify-center rounded-l-md border border-r-0 border-[var(--line)] bg-white shadow-[0_8px_24px_rgba(25,24,22,0.12)]"
              >
                <PanelRightOpen size={17} />
              </button>
            ) : null}
          </div>
        </section>

        {!panelCollapsed ? (
          <aside className="flex h-screen min-h-0 flex-col border-l border-[var(--line)] bg-white">
            <div className="relative border-b border-[var(--line)] px-5 py-4">
              <div className="flex items-center justify-between">
                <div className="flex min-w-0 items-center gap-1">
                  <span className="truncate text-base font-semibold">
                    {activeConversation ? conversationLabel(activeConversation) : "新对话"}
                  </span>
                  <button
                    type="button"
                    title="历史对话"
                    onClick={() => setHistoryOpen((value) => !value)}
                    className="flex h-7 w-7 items-center justify-center rounded-md text-[var(--muted)] hover:bg-white"
                  >
                    <ChevronDown size={17} />
                  </button>
                </div>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    title="新建对话"
                    onClick={handleNewConversation}
                    className="flex h-8 w-8 items-center justify-center rounded-md border border-[var(--line)] bg-white"
                  >
                    <Plus size={16} />
                  </button>
                  <button
                    type="button"
                    title="收起对话"
                    onClick={() => setPanelCollapsed(true)}
                    className="flex h-8 w-8 items-center justify-center rounded-md border border-[var(--line)] bg-white"
                  >
                    <PanelRightClose size={16} />
                  </button>
                </div>
              </div>

              {historyOpen ? (
                <div className="absolute left-5 right-5 top-[calc(100%+4px)] z-30 border border-[var(--line)] bg-white p-2 shadow-[0_18px_48px_rgba(25,24,22,0.16)]">
                  <div className="mb-2 flex items-center gap-2 border border-[var(--line)] px-2">
                    <Search size={14} className="text-[var(--muted)]" />
                    <input
                      value={historyQuery}
                      onChange={(event) => setHistoryQuery(event.target.value)}
                      placeholder="请输入搜索关键词"
                      className="h-9 flex-1 bg-transparent text-sm outline-none"
                    />
                  </div>
                  <div className="max-h-64 overflow-auto">
                    {filteredConversations.length === 0 ? (
                      <p className="px-2 py-3 text-sm text-[var(--muted)]">暂无匹配对话</p>
                    ) : (
                      filteredConversations.map((conversation: ConversationRow) => (
                        <button
                          key={conversation.id}
                          type="button"
                          onClick={() => {
                            setHistoryOpen(false);
                            if (conversation.id !== currentConversationId) {
                              requestConversationSwitch({
                                kind: "switch",
                                conversationId: conversation.id
                              });
                            }
                          }}
                          className={`block w-full truncate rounded-md px-3 py-2 text-left text-sm hover:bg-[var(--background)] ${
                            conversation.id === currentConversationId
                              ? "font-medium text-[var(--accent)]"
                              : ""
                          }`}
                        >
                          {conversationLabel(conversation)}
                        </button>
                      ))
                    )}
                  </div>
                </div>
              ) : null}
            </div>

            <div className="flex-1 overflow-y-auto px-5 py-5">
              <div className="space-y-3">
                {messagesQuery.isLoading ? (
                  <p className="text-sm text-[var(--muted)]">消息加载中</p>
                ) : visibleMessages.length === 0 ? (
                  <p className="text-sm text-[var(--muted)]">等待第一条创作请求。</p>
                ) : (
                  messageGroups.map((group) => (
                    <div key={group.dateKey} className="space-y-4">
                      <p className="text-xs text-[var(--muted)]">{group.label}</p>
                      {group.messages.map((message: MessageRow) => {
                        const task = taskByMessageId.get(message.id);

                        return (
                          <MessageBubble
                            key={message.id}
                            message={message}
                            task={task}
                            attachments={attachmentsByMessageId.get(message.id)}
                            asset={
                              task?.result_asset_id ? assetById.get(task.result_asset_id) : undefined
                            }
                            downloadUrl={task?.result_asset_id ? downloads[task.result_asset_id]?.signedUrl : undefined}
                            downloadName={task?.result_asset_id ? downloads[task.result_asset_id]?.fileName : undefined}
                            onRetry={handleRetryTask}
                            onPreview={openPreview}
                            onDownload={handleDownloadUrl}
                          />
                        );
                      })}
                    </div>
                  ))
                )}
              </div>
            </div>

            <form onSubmit={handleSend} className="relative border-t border-[var(--line)] p-4">
              {visibleGenerationStatusTask ? (
                <GenerationStatusRow
                  task={visibleGenerationStatusTask}
                  onCancel={handleCancelTask}
                />
              ) : null}

              {notice ? (
                <div className="mb-3 flex items-center justify-between border border-[var(--danger-soft-line)] bg-[var(--danger-soft-bg)] px-3 py-2 text-sm text-[var(--danger)]">
                  <span>{notice}</span>
                  <button type="button" onClick={() => setNotice(null)} title="关闭">
                    <X size={14} />
                  </button>
                </div>
              ) : null}

              {attachments.length > 0 ? (
                <div className="mb-3">
                  <AttachmentThumbs
                    files={attachments}
                    onRemove={(file) =>
                      setAttachments((items) => items.filter((item) => item !== file))
                    }
                  />
                </div>
              ) : null}

                  {references.length > 0 ? (
                    <div className="mb-3 flex flex-wrap gap-2">
                      {references.map((reference) => (
                    <span
                      key={reference.id}
                      className="flex items-center gap-1.5 rounded-md border border-[rgba(63,124,255,0.24)] bg-[rgba(63,124,255,0.07)] px-2 py-1 text-xs"
                    >
                      {assetById.get(reference.asset_id)?.name ?? "画布元素"}
                          <button
                            type="button"
                            title="移除引用"
                            onClick={() => removeReference(reference.id)}
                          >
                            <X size={12} />
                          </button>
                    </span>
                  ))}
                </div>
              ) : null}

              {references.length + attachments.length > referenceLimit ? (
                <p className="mb-3 text-xs text-[#8a6d24]">
                  当前模型最多使用 {referenceLimit} 张参考图，多余的参考图不会生效。
                </p>
              ) : null}

              <div className="rounded-2xl border border-[var(--line)] bg-white px-3 pb-3 pt-3 shadow-[0_18px_44px_rgba(25,24,22,0.08)]">
                <textarea
                  ref={promptInputRef}
                  aria-label="对话输入"
                  value={draft}
                  maxLength={2000}
                  onChange={(event) =>
                    handleDraftChange(
                      event.target.value,
                      event.target.selectionStart ?? event.target.value.length
                    )
                  }
                  onKeyDown={(event) => {
                    if (event.key === "Enter" && !event.shiftKey) {
                      event.preventDefault();
                      event.currentTarget.form?.requestSubmit();
                    }
                  }}
                  placeholder="输入你的想法，或输入 @ 提及画布元素"
                  className="min-h-24 w-full resize-none bg-transparent px-1 text-sm leading-6 outline-none placeholder:text-[#b7b0a4]"
                />

                {mentionOpen ? (
                  <div className="absolute bottom-[146px] left-4 right-4 z-30 rounded-lg border border-[var(--line)] bg-white p-2 shadow-[0_18px_48px_rgba(25,24,22,0.16)]">
                    <div className="mb-2 flex items-center gap-2 border border-[var(--line)] px-2">
                      <AtSign size={14} className="text-[var(--muted)]" />
                      <input
                        autoFocus
                        value={mentionQuery}
                        onChange={(event) => setMentionQuery(event.target.value)}
                        placeholder="搜索画布元素"
                        className="h-9 flex-1 bg-transparent text-sm outline-none"
                      />
                      <button type="button" title="关闭" onClick={() => setMentionOpen(false)}>
                        <X size={14} />
                      </button>
                    </div>
                    <div className="max-h-52 overflow-auto">
                      {mentionCandidates.length === 0 ? (
                        <p className="px-2 py-3 text-sm text-[var(--muted)]">暂无匹配元素</p>
                      ) : (
                        mentionCandidates.map((element) => (
                          <button
                            key={element.id}
                            type="button"
                            onClick={() => {
                              addReference(element);
                              setMentionOpen(false);
                              promptInputRef.current?.focus();
                            }}
                            className="block w-full truncate rounded-md px-3 py-2 text-left text-sm hover:bg-[var(--background)]"
                          >
                            {assetById.get(element.asset_id)?.name ?? "画布元素"}
                          </button>
                        ))
                      )}
                    </div>
                  </div>
                ) : null}

                <div className="mt-2 flex items-center justify-between">
                  <div className="relative flex items-center gap-2">
                    <input
                      ref={fileInputRef}
                      type="file"
                      accept="image/png,image/jpeg,image/webp"
                      multiple
                      className="hidden"
                      onChange={(event) => {
                        handleFileSelect(event.target.files);
                        event.currentTarget.value = "";
                      }}
                    />
                    <button
                      type="button"
                      title="上传文件"
                      onClick={() => setUploadMenuOpen((value) => !value)}
                      className="flex h-9 w-9 items-center justify-center rounded-full border border-[var(--line)] bg-white text-[var(--muted)]"
                    >
                      <Plus size={16} />
                    </button>
                    {uploadMenuOpen ? (
                      <div className="absolute bottom-11 left-0 z-30 w-40 rounded-lg border border-[var(--line)] bg-white p-1 shadow-[0_18px_48px_rgba(25,24,22,0.16)]">
                        <button
                          type="button"
                          onClick={() => {
                            setUploadMenuOpen(false);
                            fileInputRef.current?.click();
                          }}
                          className="flex w-full items-center gap-2 rounded-md px-3 py-2 text-left text-sm hover:bg-[var(--background)]"
                        >
                          <FileImage size={15} />
                          上传文件
                        </button>
                      </div>
                    ) : null}
                  </div>
                  <div className="flex items-center gap-2">
                    <ThinkingToggle active={thinkingMode} onToggle={handleThinkingToggle} />
                    <ModelSelect
                      models={modelOptions.map((model) => ({ id: model.id, label: model.label }))}
                      value={selectedModel}
                      onChange={handleModelChange}
                    />
                    <button
                      type="submit"
                      disabled={!canSend}
                      title={activeGenerationTask ? "当前有生成任务进行中" : "发送"}
                      className="flex h-9 w-9 items-center justify-center rounded-full bg-[var(--ink)] text-white disabled:bg-[var(--line)]"
                    >
                      {sending ? <Loader2 className="animate-spin" size={16} /> : <ArrowUp size={16} />}
                    </button>
                  </div>
                </div>
              </div>
            </form>
          </aside>
        ) : null}
      </div>

      {pendingSwitch ? (
        <ConfirmDialog
          title={
            pendingSwitch.kind === "new"
              ? "新建对话？"
              : "放弃当前输入并切换对话吗？"
          }
          message={
            pendingSwitch.kind === "new"
              ? hasDraft
                ? "当前未发送内容会被清空；画布内容会继续保留。"
                : "创建新的空白对话。画布内容会继续保留。"
              : undefined
          }
          confirmLabel={pendingSwitch.kind === "new" ? "新建" : "确定"}
          onConfirm={() => {
            const action = pendingSwitch;
            setPendingSwitch(null);
            applyConversationSwitch(action);
          }}
          onCancel={() => setPendingSwitch(null)}
        />
      ) : null}

      {preview ? (
        <div
          className="fixed inset-0 z-50 flex flex-col items-center justify-center bg-black/70"
          onClick={() => setPreview(null)}
        >
          <div className="flex max-h-[calc(100vh-180px)] max-w-[calc(100vw-160px)] items-center justify-center overflow-hidden">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={preview.url}
              alt="预览"
              className="max-h-[calc(100vh-180px)] max-w-[calc(100vw-160px)] object-contain"
              style={{ transform: `scale(${previewScale})`, transformOrigin: "center" }}
              onClick={(event) => event.stopPropagation()}
            />
          </div>
          <div
            className="mt-4 flex items-center gap-2 rounded-md bg-white px-3 py-2 shadow-[0_18px_48px_rgba(25,24,22,0.2)]"
            onClick={(event) => event.stopPropagation()}
          >
            <button
              type="button"
              title="缩小"
              onClick={() => setPreviewScale((value) => Math.max(0.2, Number((value / 1.2).toFixed(2))))}
              className="flex h-8 w-8 items-center justify-center rounded-md border border-[var(--line)]"
            >
              <ZoomOut size={15} />
            </button>
            <span className="w-12 text-center text-xs">{Math.round(previewScale * 100)}%</span>
            <button
              type="button"
              title="放大"
              onClick={() => setPreviewScale((value) => Math.min(5, Number((value * 1.2).toFixed(2))))}
              className="flex h-8 w-8 items-center justify-center rounded-md border border-[var(--line)]"
            >
              <ZoomIn size={15} />
            </button>
            <button
              type="button"
              onClick={() => void handleDownloadUrl(preview.url, preview.fileName)}
              className="flex items-center gap-1.5 rounded-md border border-[var(--line)] px-3 py-1.5 text-xs"
            >
              <Download size={14} /> 下载
            </button>
            <button
              type="button"
              title="关闭"
              onClick={() => setPreview(null)}
              className="flex h-8 w-8 items-center justify-center rounded-md border border-[var(--line)]"
            >
              <X size={15} />
            </button>
          </div>
        </div>
      ) : null}
    </main>
  );
}

function formatElapsed(seconds: number) {
  const safe = Math.max(0, Math.floor(seconds));
  const minutes = Math.floor(safe / 60);
  const rest = safe % 60;
  return `${String(minutes).padStart(2, "0")}:${String(rest).padStart(2, "0")}`;
}

function buildMessageGroups(
  messages: MessageRow[],
) {
  const groups = new Map<string, MessageRow[]>();

  for (const message of messages) {
    const dateKey = toMessageDateKey(message.created_at);
    const existing = groups.get(dateKey);

    if (existing) {
      existing.push(message);
    } else {
      groups.set(dateKey, [message]);
    }
  }

  const result: Array<{ dateKey: string; label: string; messages: MessageRow[] }> = [];

  for (const [dateKey, rows] of groups) {
    result.push({
      dateKey,
      label: formatMessageDate(dateKey),
      messages: rows
    });
  }

  return result;
}

function toMessageDateKey(value: string) {
  const date = new Date(value);
  return `${date.getFullYear()}-${date.getMonth() + 1}-${date.getDate()}`;
}

function formatMessageDate(dateKey: string) {
  const [yearRaw, monthRaw, dayRaw] = dateKey.split("-").map(Number);
  const date = new Date(yearRaw, (monthRaw ?? 1) - 1, dayRaw ?? 1);

  return new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric"
  }).format(date);
}

// Thinking content is persisted as a JSON {summary, steps}. Render those fields;
// fall back to the raw string if it isn't the expected shape.
function parseThinkingContent(content: string): { summary: string; steps: string[] } {
  try {
    const parsed = JSON.parse(content) as unknown;

    if (parsed && typeof parsed === "object") {
      const record = parsed as { summary?: unknown; steps?: unknown };
      const summary = typeof record.summary === "string" ? record.summary : "";
      const steps = Array.isArray(record.steps)
        ? record.steps.filter((step): step is string => typeof step === "string")
        : [];

      if (summary || steps.length > 0) {
        return { summary, steps };
      }
    }
  } catch {
    if (content.trim().startsWith("{") || content.trim().startsWith("[")) {
      return { summary: "", steps: [] };
    }
  }

  return { summary: content, steps: [] };
}

function formatEstimate(seconds: number | null) {
  if (!seconds) {
    return null;
  }

  return seconds >= 60 ? `${Math.round(seconds / 60)}分钟` : `${seconds}秒`;
}

function displayApiError(error: unknown) {
  if (error instanceof ApiClientError) {
    if (error.code === "task_in_progress") {
      return "当前有生成任务进行中";
    }

    if (error.code === "not_found") {
      return "资源不存在或已删除";
    }

    return error.message || "网络异常，请重试";
  }

  return error instanceof Error ? error.message : "网络异常，请重试";
}

function useElapsedSeconds(startIso: string | null, active: boolean) {
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    if (!active) {
      return;
    }

    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [active]);

  if (!startIso) {
    return 0;
  }

  return (now - new Date(startIso).getTime()) / 1000;
}

function GenerationStatusRow({
  task,
  onCancel
}: {
  task: GenerationTaskRow;
  onCancel: (taskId: string) => void;
}) {
  const canceled = task.status === "canceled";
  const active = task.status === "pending" || task.status === "running";
  const elapsed = useElapsedSeconds(
    task.started_at ?? task.created_at ?? null,
    active
  );
  const modelLabel = IMAGE_MODELS[task.model as keyof typeof IMAGE_MODELS]?.label ?? task.model;
  const estimate = formatEstimate(task.estimated_seconds);

  return (
    <div className="mb-3 flex items-center justify-between gap-3 rounded-xl border border-[var(--line)] bg-[var(--surface-muted)] px-3 py-2 text-xs text-[var(--muted)]">
      <div className="flex min-w-0 items-center gap-2">
        <span className="relative flex h-2.5 w-2.5 shrink-0">
          {active ? (
            <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-[var(--selection-blue)] opacity-40" />
          ) : null}
          <span
            className={`relative inline-flex h-2.5 w-2.5 rounded-full ${
              canceled ? "bg-[var(--muted)]" : "bg-[var(--selection-blue)]"
            }`}
          />
        </span>
        <span className="min-w-0 truncate">
          {canceled ? "已取消" : `使用 ${modelLabel} 生成图片...`}
        </span>
        {active ? (
          <span className="shrink-0 tabular-nums text-[var(--ink)]">
            {formatElapsed(elapsed)}
            {estimate ? ` / ${estimate}` : ""}
          </span>
        ) : null}
      </div>
      {active ? (
        <button
          type="button"
          onClick={() => onCancel(task.id)}
          className="shrink-0 rounded-md border border-[var(--line)] bg-white px-2.5 py-1 text-[var(--ink)] hover:border-[var(--ink)]"
        >
          取消
        </button>
      ) : null}
    </div>
  );
}

function mergeVisibleMessages(
  serverMessages: MessageRow[],
  turns: OptimisticTurn[]
): LocalMessage[] {
  const serverIds = new Set(serverMessages.map((message) => message.id));
  const localMessages = turns.flatMap((turn) => [turn.userMessage, turn.assistantMessage]);
  const visibleLocalMessages = localMessages.filter((message) => !serverIds.has(message.id));

  return [...serverMessages, ...visibleLocalMessages].sort((a, b) =>
    a.created_at.localeCompare(b.created_at)
  );
}

function mergeVisibleTasks(
  serverTasks: GenerationTaskRow[],
  localTasks: LocalTask[]
): GenerationTaskRow[] {
  const serverIds = new Set(serverTasks.map((task) => task.id));
  const serverMessageIds = new Set(serverTasks.map((task) => task.message_id));
  const visibleLocalTasks = localTasks.filter(
    (task) => !serverIds.has(task.id) && !serverMessageIds.has(task.message_id)
  );

  return [...serverTasks, ...visibleLocalTasks];
}

function upsertTaskRow(tasks: GenerationTaskRow[], update: GenerationTaskRow) {
  const index = tasks.findIndex((task) => task.id === update.id);

  if (index === -1) {
    return [...tasks, update].sort((a, b) => a.created_at.localeCompare(b.created_at));
  }

  return tasks.map((task, taskIndex) =>
    taskIndex === index ? mergeTaskRow(task, update) : task
  );
}

function mergeTaskRow<T extends GenerationTaskRow | null | undefined>(
  current: T,
  update: GenerationTaskRow
) {
  return current && current.id === update.id ? { ...current, ...update } : update;
}

function isTerminalTaskStatus(status: GenerationTaskRow["status"]) {
  return status === "succeeded" || status === "failed" || status === "canceled";
}

function createOptimisticTurn(input: {
  conversationId: string;
  projectId: string;
  ownerId: string;
  text: string;
  attachmentFiles: File[];
  referenceElementIds: string[];
  model: string;
  thinkingMode: boolean;
}): OptimisticTurn {
  const now = new Date().toISOString();
  const likelyGeneration = isLikelyGenerationRequest(
    input.text,
    input.attachmentFiles.length,
    input.referenceElementIds.length
  );
  const localStatus = input.thinkingMode
    ? "thinking"
    : likelyGeneration
      ? "generation"
      : "waiting";
  const userMessage: LocalMessage = {
    id: makeLocalId("message-user"),
    owner_id: input.ownerId,
    conversation_id: input.conversationId,
    role: "user",
    content: input.text,
    model: null,
    thinking_content: null,
    thinking_seconds: null,
    created_at: now,
    localPending: true,
    localAttachmentFiles: input.attachmentFiles
  };
  const assistantMessage: LocalMessage = {
    id: makeLocalId("message-assistant"),
    owner_id: input.ownerId,
    conversation_id: input.conversationId,
    role: "assistant",
    content: "",
    model: likelyGeneration ? input.model : null,
    thinking_content: null,
    thinking_seconds: null,
    created_at: new Date(Date.now() + 1).toISOString(),
    localStatus,
    localPending: true,
    thinkingActive: input.thinkingMode
  };
  const task: LocalTask | null =
    !input.thinkingMode && likelyGeneration
      ? {
          id: makeLocalId("task"),
          owner_id: input.ownerId,
          project_id: input.projectId,
          conversation_id: input.conversationId,
          message_id: assistantMessage.id,
          status: "pending",
          model: input.model,
          thinking_mode: input.thinkingMode,
          prompt: input.text,
          input_refs: {
            referenceElementIds: input.referenceElementIds,
            attachmentCount: input.attachmentFiles.length
          },
          provider: "laozhang",
          provider_request_id: null,
          estimated_seconds:
            IMAGE_MODELS[input.model as keyof typeof IMAGE_MODELS]?.estimatedSeconds ?? 120,
          error_code: null,
          error_message: null,
          result_asset_id: null,
          started_at: null,
          finished_at: null,
          created_at: now,
          updated_at: now,
          localPending: true
        }
      : null;

  return {
    id: makeLocalId("turn"),
    conversationId: input.conversationId,
    userMessage,
    assistantMessage,
    task
  };
}

function reassignOptimisticTurnConversation(
  turn: OptimisticTurn,
  conversationId: string
): OptimisticTurn {
  return {
    ...turn,
    conversationId,
    userMessage: {
      ...turn.userMessage,
      conversation_id: conversationId
    },
    assistantMessage: {
      ...turn.assistantMessage,
      conversation_id: conversationId
    },
    task: turn.task
      ? {
          ...turn.task,
          conversation_id: conversationId
        }
      : null
  };
}

function patchOptimisticTurnFromResponse(
  turn: OptimisticTurn,
  response: MessageTurnResponse
): OptimisticTurn {
  return {
    ...turn,
    conversationId: response.userMessage.conversation_id,
    userMessage: {
      ...response.userMessage,
      localAttachmentFiles: turn.userMessage.localAttachmentFiles
    },
    assistantMessage: response.assistantMessage
      ? {
          ...response.assistantMessage,
          localStatus: response.task ? "generation" : undefined,
          localPending: false,
          thinkingActive: false
        }
      : {
          ...turn.assistantMessage,
          localStatus: undefined,
          localPending: false,
          thinkingActive: false
        },
    task: response.task ? { ...response.task, localPending: false } : null
  };
}

function patchOptimisticTurnFromEvent(
  turn: OptimisticTurn,
  streamEvent: MessageTurnStreamEvent
): OptimisticTurn {
  if (streamEvent.type === "turn-created") {
    const nextUserMessage = streamEvent.userMessage
      ? {
          ...streamEvent.userMessage,
          localAttachmentFiles: turn.userMessage.localAttachmentFiles
        }
      : turn.userMessage;
    const nextAssistantMessage = streamEvent.assistantMessage
      ? {
          ...streamEvent.assistantMessage,
          localStatus: turn.assistantMessage.localStatus,
          localPending: true,
          thinkingActive: turn.assistantMessage.thinkingActive
        }
      : turn.assistantMessage;

    return {
      ...turn,
      conversationId: nextUserMessage.conversation_id,
      userMessage: nextUserMessage,
      assistantMessage: nextAssistantMessage,
      task: turn.task
        ? {
            ...turn.task,
            conversation_id: nextUserMessage.conversation_id,
            message_id: nextAssistantMessage.id
          }
        : null
    };
  }

  if (streamEvent.type === "thinking-started") {
    return {
      ...turn,
      assistantMessage: {
        ...turn.assistantMessage,
        localStatus: "thinking",
        thinkingActive: true,
        localPending: true
      }
    };
  }

  if (streamEvent.type === "thinking-delta") {
    const thinkingContent =
      streamEvent.thinkingContent ?? (streamEvent.thinking_content as unknown);

    return {
      ...turn,
      assistantMessage: {
        ...turn.assistantMessage,
        thinking_content:
          thinkingContent === undefined
            ? turn.assistantMessage.thinking_content
            : serializeVisibleThinkingContent(thinkingContent),
        localStatus: "thinking",
        thinkingActive: true,
        localPending: true
      }
    };
  }

  if (streamEvent.type === "thinking-done") {
    const thinkingContent =
      streamEvent.thinkingContent ?? (streamEvent.thinking_content as unknown);
    const thinkingSeconds =
      streamEvent.thinkingSeconds ?? (streamEvent.thinking_seconds as unknown);

    return {
      ...turn,
      assistantMessage: {
        ...turn.assistantMessage,
        thinking_content:
          thinkingContent === undefined
            ? turn.assistantMessage.thinking_content
            : serializeVisibleThinkingContent(thinkingContent),
        thinking_seconds:
          typeof thinkingSeconds === "number"
            ? thinkingSeconds
            : turn.assistantMessage.thinking_seconds,
        localStatus: turn.task ? "generation" : "waiting",
        thinkingActive: false
      }
    };
  }

  if (streamEvent.type === "task-created" && streamEvent.task) {
    return {
      ...turn,
      assistantMessage: {
        ...turn.assistantMessage,
        id: streamEvent.task.message_id,
        conversation_id: streamEvent.task.conversation_id,
        model: streamEvent.task.model,
        localStatus: "generation",
        localPending: true,
        thinkingActive: false
      },
      task: {
        ...streamEvent.task,
        localPending: false
      }
    };
  }

  if (
    (streamEvent.type === "text-delta" || streamEvent.type === "clarify-delta") &&
    typeof streamEvent.content === "string"
  ) {
    return {
      ...turn,
      assistantMessage: {
        ...turn.assistantMessage,
        content: streamEvent.content,
        localStatus: undefined,
        localPending: true,
        thinkingActive: false
      }
    };
  }

  if (
    (streamEvent.type === "text-done" || streamEvent.type === "clarify-done") &&
    (streamEvent.assistantMessage || typeof streamEvent.content === "string")
  ) {
    return {
      ...turn,
      assistantMessage: {
        ...(streamEvent.assistantMessage ?? turn.assistantMessage),
        content:
          typeof streamEvent.content === "string"
            ? streamEvent.content
            : (streamEvent.assistantMessage?.content ?? turn.assistantMessage.content),
        localStatus: undefined,
        localPending: false,
        thinkingActive: false
      },
      task: turn.task?.localPending ? null : turn.task
    };
  }

  if (streamEvent.type === "error") {
    return markOptimisticTurnError(
      turn,
      streamEvent.message ?? "请求失败，请重试"
    );
  }

  if (streamEvent.type === "done") {
    return {
      ...turn,
      assistantMessage: {
        ...turn.assistantMessage,
        localPending: false,
        thinkingActive: false
      },
      task: turn.task?.localPending
        ? {
            ...turn.task,
            localPending: false
          }
        : turn.task
    };
  }

  return turn;
}

function markOptimisticTurnCanceled(turn: OptimisticTurn): OptimisticTurn {
  return {
    ...turn,
    assistantMessage: {
      ...turn.assistantMessage,
      content: "已取消",
      localStatus: undefined,
      localPending: false,
      thinkingActive: false
    },
    task: turn.task
      ? {
          ...turn.task,
          status: "canceled",
          finished_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
          localPending: false
        }
      : null
  };
}

function markOptimisticTurnError(turn: OptimisticTurn, message: string): OptimisticTurn {
  return {
    ...turn,
    assistantMessage: {
      ...turn.assistantMessage,
      content: "",
      localStatus: "error",
      localError: message,
      localPending: false,
      thinkingActive: false
    },
    task: turn.task
      ? {
          ...turn.task,
          status: "failed",
          error_message: message,
          updated_at: new Date().toISOString(),
          localPending: false
        }
      : null
  };
}

function isLikelyGenerationRequest(
  text: string,
  attachmentCount: number,
  referenceCount: number
) {
  const normalized = text.trim().toLowerCase();

  if (!normalized) {
    return false;
  }

  if (/不(要|用).*(生成|出图|画图|绘图|图片)|别.*(生成|出图|画图|绘图|图片)/.test(normalized)) {
    return false;
  }

  if (attachmentCount > 0 || referenceCount > 0) {
    return /(生成|出图|画|绘|做|制作|设计|改|修改|换|放到|变成|海报|主图|封面|插画|头像|图片|图像|照片|视觉|banner)/.test(
      normalized
    );
  }

  return /(生成|出图|画一|画个|画张|绘制|做一|制作|设计|海报|主图|封面|插画|头像|图片|图像|照片|视觉|banner)/.test(
    normalized
  );
}

function makeLocalId(prefix: string) {
  const suffix =
    typeof crypto !== "undefined" && "randomUUID" in crypto
      ? crypto.randomUUID()
      : `${Date.now()}-${Math.random().toString(16).slice(2)}`;

  return `local-${prefix}-${suffix}`;
}

function makeLocalConversation({
  id,
  ownerId,
  projectId,
  thinkingMode
}: {
  id: string;
  ownerId: string;
  projectId: string;
  thinkingMode: boolean;
}): ConversationRow {
  const now = new Date().toISOString();

  return {
    id,
    owner_id: ownerId,
    project_id: projectId,
    title: null,
    thinking_mode: thinkingMode,
    created_at: now,
    updated_at: now
  };
}

function serializeVisibleThinkingContent(value: unknown) {
  return typeof value === "string" ? value : JSON.stringify(value);
}

function LocalFilePreview({
  file,
  onPreview
}: {
  file: File;
  onPreview: (preview: { url: string; fileName: string }) => void;
}) {
  const url = useMemo(() => URL.createObjectURL(file), [file]);

  useEffect(() => () => URL.revokeObjectURL(url), [url]);

  return (
    <button
      type="button"
      onClick={() => onPreview({ url, fileName: file.name })}
      className="h-16 w-16 overflow-hidden rounded-lg border border-[var(--line)] opacity-80"
      title="查看附件"
    >
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={url} alt={file.name} className="h-full w-full object-cover" />
    </button>
  );
}

function MessageBubble({
  message,
  task,
  attachments,
  asset,
  downloadUrl,
  downloadName,
  onRetry,
  onPreview,
  onDownload
}: {
  message: LocalMessage;
  task?: GenerationTaskRow;
  attachments?: ConversationAttachment[];
  asset?: GeneratedAssetRow;
  downloadUrl?: string;
  downloadName?: string;
  onRetry: (taskId: string) => void;
  onPreview: (preview: { url: string; fileName: string }) => void;
  onDownload: (url: string, fileName: string) => void;
}) {
  const isUser = message.role === "user";
  const active = task?.status === "pending" || task?.status === "running";
  const thinkingActive =
    message.thinkingActive || message.localStatus === "thinking";
  const [thinkingCollapsed, setThinkingCollapsed] = useState(false);
  const modelLabel = task ? IMAGE_MODELS[task.model as keyof typeof IMAGE_MODELS]?.label : null;
  const fileName = downloadName ?? `${asset?.name ?? "generated"}.png`;
  const thinking = message.thinking_content
    ? parseThinkingContent(message.thinking_content)
    : null;
  const thinkingOpen = Boolean(thinkingActive || message.thinking_content) && !thinkingCollapsed;

  // User messages are right-aligned chat bubbles, optionally with attachment thumbnails.
  if (isUser) {
    return (
      <div className="flex flex-col items-end gap-2">
        {message.localAttachmentFiles && message.localAttachmentFiles.length > 0 ? (
          <div className="flex max-w-[82%] flex-wrap justify-end gap-2">
            {message.localAttachmentFiles.map((file) => (
              <LocalFilePreview
                key={`${file.name}-${file.size}-${file.lastModified}`}
                file={file}
                onPreview={onPreview}
              />
            ))}
          </div>
        ) : null}
        {attachments && attachments.length > 0 ? (
          <div className="flex max-w-[82%] flex-wrap justify-end gap-2">
            {attachments.map((attachment) => (
              <button
                key={attachment.id}
                type="button"
                onClick={() =>
                  onPreview({ url: attachment.signedUrl, fileName: "attachment" })
                }
                className="h-16 w-16 overflow-hidden rounded-lg border border-[var(--line)]"
                title="查看附件"
              >
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={attachment.signedUrl}
                  alt="附件"
                  className="h-full w-full object-cover"
                />
              </button>
            ))}
          </div>
        ) : null}
        {message.content ? (
          <div className="min-w-0 max-w-[82%] break-words whitespace-pre-wrap rounded-2xl bg-[var(--background)] px-4 py-2.5 text-sm leading-6 [overflow-wrap:anywhere]">
            {message.content}
          </div>
        ) : null}
      </div>
    );
  }

  return (
    <div className="space-y-2.5 text-sm leading-6">
      {thinking || thinkingActive ? (
        <div className="rounded-lg bg-[var(--background)]">
          <button
            type="button"
            onClick={() => setThinkingCollapsed((value) => !value)}
            className="flex w-full items-center gap-1 px-3 py-2 text-left text-xs text-[var(--muted)]"
          >
            {thinkingOpen ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
            {thinkingActive ? (
              <>
                <Loader2 className="animate-spin" size={13} />
                思考中...
              </>
            ) : (
              <>思考 {message.thinking_seconds ?? 0} 秒</>
            )}
          </button>
          {thinkingOpen ? (
            <div className="px-3 pb-2 text-xs leading-5 text-[var(--muted)]">
              {thinkingActive && !thinking ? (
                <p>正在整理创作目标、约束和执行步骤。</p>
              ) : null}
              {thinking?.summary ? (
                <p className="whitespace-pre-wrap">{thinking.summary}</p>
              ) : null}
              {thinking?.steps.length ? (
                <ul className="mt-1 list-disc space-y-0.5 pl-4">
                  {thinking.steps.map((step, index) => (
                    <li key={index}>{step}</li>
                  ))}
                </ul>
              ) : null}
            </div>
          ) : null}
        </div>
      ) : null}

      {message.localStatus === "error" ? (
        <div className="space-y-2 rounded-xl bg-[var(--danger-soft-bg)] p-3 text-[var(--danger)]">
          <p>{message.localError ?? "请求失败，请重试"}</p>
        </div>
      ) : active ? (
        <div className="rounded-xl border border-dashed border-[var(--line)] bg-[var(--background)] p-4">
          <div className="flex items-center gap-3">
            <div className="flex h-16 w-16 shrink-0 items-center justify-center rounded-lg bg-[var(--surface-muted)] text-[var(--muted)]">
              <Loader2 className="animate-spin text-[var(--accent)]" size={18} />
            </div>
            <div className="min-w-0">
              <p className="truncate font-medium text-[var(--ink)]">
                {modelLabel ? `使用 ${modelLabel} 生成图片...` : "生成中"}
              </p>
              <p className="mt-0.5 text-xs text-[var(--muted)]">生成中</p>
            </div>
          </div>
        </div>
      ) : task?.status === "failed" ? (
        <div className="space-y-2 rounded-xl bg-[var(--danger-soft-bg)] p-3 text-[var(--danger)]">
          <p>{generationErrorText(task.error_code)}</p>
          <button
            type="button"
            onClick={() => onRetry(task.id)}
            className="flex items-center gap-1.5 rounded-md bg-[var(--ink)] px-3 py-1.5 text-xs text-white"
          >
            <RefreshCw size={13} />
            重试
          </button>
        </div>
      ) : task?.status === "canceled" ? (
        <p className="text-[var(--muted)]">已取消</p>
      ) : message.localStatus === "generation" ? (
        <div className="space-y-2 rounded-xl border border-dashed border-[var(--line)] bg-[var(--background)] p-4 text-[var(--muted)]">
          <div className="flex items-center gap-2">
            <Loader2 className="animate-spin text-[var(--accent)]" size={16} />
            准备生成图片...
          </div>
        </div>
      ) : message.localStatus === "waiting" && !message.content ? (
        <div className="flex items-center gap-2 rounded-xl bg-[var(--background)] px-3 py-2 text-[var(--muted)]">
          <Loader2 className="animate-spin" size={15} />
          Lovart 正在回复...
        </div>
      ) : (
        <>
          {modelLabel ? (
            <div className="flex items-center gap-1.5 text-xs text-[var(--muted)]">
              <Eye size={13} />
              {modelLabel}
            </div>
          ) : null}
          {downloadUrl && asset?.name ? (
            <p className="font-medium text-[var(--ink)]">{asset.name}</p>
          ) : null}
          {downloadUrl ? (
            <div className="group relative overflow-hidden rounded-xl border border-[var(--line)]">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={downloadUrl}
                alt={asset?.name ?? "生成图片"}
                onClick={() => onPreview({ url: downloadUrl, fileName })}
                className="w-full cursor-zoom-in object-cover"
              />
              <button
                type="button"
                title="下载"
                onClick={() => onDownload(downloadUrl, fileName)}
                className="absolute bottom-3 right-3 flex h-9 w-9 items-center justify-center rounded-full bg-black/45 text-white opacity-0 backdrop-blur transition group-hover:opacity-100"
              >
                <Download size={16} />
              </button>
            </div>
          ) : null}
          {message.content ? <AssistantMessageRenderer content={message.content} /> : null}
        </>
      )}
    </div>
  );
}
