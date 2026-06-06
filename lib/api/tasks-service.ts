import { badRequest, conflict, notFound } from "./errors";
import { assertProjectActive } from "./guards";
import { generationErrorText } from "./generation-error-text";
import type { GenerationTaskRow, LovartRepository } from "./types";

// A task stuck in pending/running past this window is treated as timed out so the
// project-level lock cannot stay held forever (tech-design: running-timeout
// recovery). Generous vs the ~120s estimates and 180s provider timeout.
const STUCK_TASK_MS = 5 * 60 * 1000;

// Opportunistic recovery: the canvas polls this endpoint while a task is active,
// so failing a stuck task here releases the lock without needing a separate cron.
export async function getProjectActiveTask(
  repository: LovartRepository,
  ownerId: string,
  projectId: string,
  now: Date = new Date()
): Promise<GenerationTaskRow | null> {
  const task = await repository.findActiveGenerationTaskByProject(ownerId, projectId);

  if (!task) {
    return null;
  }

  const since = task.started_at ?? task.created_at;

  if (now.getTime() - new Date(since).getTime() <= STUCK_TASK_MS) {
    return task;
  }

  const failed = await repository.updateGenerationTaskIfStatus(
    ownerId,
    task.id,
    task.status,
    {
      status: "failed",
      error_code: "timeout",
      error_message: "Generation timed out",
      finished_at: now.toISOString()
    }
  );

  if (!failed) {
    return repository.findActiveGenerationTaskByProject(ownerId, projectId);
  }

  await repository.updateMessage(ownerId, task.message_id, {
    content: generationErrorText("timeout"),
    model: null
  });

  return null;
}

export async function getGenerationTask(
  repository: LovartRepository,
  ownerId: string,
  taskId: string,
  options: { requireActiveProject?: boolean } = {}
) {
  const task = await repository.findGenerationTaskByOwner(ownerId, taskId);

  if (!task) {
    throw notFound();
  }

  if (options.requireActiveProject !== false) {
    await assertProjectActive(repository, ownerId, task.project_id);
  }

  return task;
}

export async function cancelGenerationTask(
  repository: LovartRepository,
  ownerId: string,
  taskId: string,
  now = new Date()
) {
  const task = await getGenerationTask(repository, ownerId, taskId);
  await assertProjectActive(repository, ownerId, task.project_id);

  // Cancel via a status-guarded CAS, not a blind write: between our read and the
  // write the background worker can commit running -> succeeded (asset + element +
  // success message already created). A non-CAS write would flip that back to
  // canceled and clobber the success copy, leaving a "canceled" task that still
  // owns a live asset/element/cover. Loop to follow a pending -> running handoff.
  let current: GenerationTaskRow | null = task;

  while (current && ["pending", "running"].includes(current.status)) {
    const canceled = await repository.updateGenerationTaskIfStatus(
      ownerId,
      current.id,
      current.status,
      {
        status: "canceled",
        error_code: "user_canceled",
        error_message: "Generation was canceled by the user",
        finished_at: now.toISOString()
      }
    );

    if (canceled) {
      // Own the assistant placeholder copy so a cancel still resolves the empty
      // bubble even when the worker never reaches its compensation path.
      await repository.updateMessage(ownerId, canceled.message_id, {
        content: "已取消",
        model: null
      });

      return canceled;
    }

    // Lost the CAS — re-read and either follow the status change or, if the task
    // is already terminal (a concurrent succeed/timeout won), return it untouched.
    current = await repository.findGenerationTaskByOwner(ownerId, taskId);
  }

  if (!current) {
    throw notFound();
  }

  return current;
}

export async function retryGenerationTask(
  repository: LovartRepository,
  ownerId: string,
  taskId: string
) {
  const originalTask = await getGenerationTask(repository, ownerId, taskId);
  await assertProjectActive(repository, ownerId, originalTask.project_id);

  if (originalTask.status !== "failed") {
    throw badRequest("invalid_retry_state", "Only failed tasks can be retried");
  }

  const activeTask = await repository.findActiveGenerationTaskByProject(
    ownerId,
    originalTask.project_id
  );

  if (activeTask) {
    throw conflict("task_in_progress", "A generation task is already in progress");
  }

  const assistantMessage = await repository.createMessage({
    owner_id: ownerId,
    conversation_id: originalTask.conversation_id,
    role: "assistant",
    content: "",
    model: null,
    thinking_content: null,
    thinking_seconds: null
  });
  let task: GenerationTaskRow;

  try {
    task = await repository.createGenerationTask({
      owner_id: ownerId,
      project_id: originalTask.project_id,
      conversation_id: originalTask.conversation_id,
      message_id: assistantMessage.id,
      status: "pending",
      model: originalTask.model,
      thinking_mode: originalTask.thinking_mode,
      prompt: originalTask.prompt,
      input_refs: originalTask.input_refs,
      provider: originalTask.provider,
      estimated_seconds: originalTask.estimated_seconds
    });
  } catch (error) {
    if (error instanceof Error && "code" in error && error.code === "task_in_progress") {
      await repository.updateMessage(ownerId, assistantMessage.id, {
        content: "当前有生成任务进行中，请稍后再试"
      });
    }

    throw error;
  }

  return {
    originalTask,
    assistantMessage,
    task
  };
}
