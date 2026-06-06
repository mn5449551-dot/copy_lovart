import { badRequest, gone, notFound, requireString } from "./errors";
import { isEnabledImageModel } from "@/lib/image-provider/models";
import type {
  GenerationTaskRow,
  LovartRepository,
  ProjectListOptions,
  ProjectRow
} from "./types";

export const DEFAULT_MODEL = "gpt-image-2-vip";
export const DEFAULT_BACKGROUND = "#F5F5F5";
const RESTORE_WINDOW_MS = 5_000;

export async function listProjects(
  repository: LovartRepository,
  ownerId: string,
  options: ProjectListOptions
 ) {
  return repository.listProjects(ownerId, {
    limit: clampLimit(options.limit ?? 20, 1, 50),
    cursor: options.cursor ?? null
  });
}

export async function listRecentProjects(repository: LovartRepository, ownerId: string) {
  return repository.listProjects(ownerId, {
    limit: 4,
    cursor: null
  });
}

export async function createBlankProject(repository: LovartRepository, ownerId: string) {
  return repository.createProject({
    owner_id: ownerId,
    title: "Untitled",
    canvas_background: DEFAULT_BACKGROUND,
    selected_model: DEFAULT_MODEL
  });
}

export async function getProjectDetail(
  repository: LovartRepository,
  ownerId: string,
  projectId: string
) {
  const project = await findOwnedProject(repository, ownerId, projectId);
  const [conversations, canvasElements] = await Promise.all([
    repository.listConversations(ownerId, project.id),
    repository.listCanvasElements(ownerId, project.id)
  ]);

  return {
    project,
    conversations,
    canvasElements
  };
}

export async function updateProject(
  repository: LovartRepository,
  ownerId: string,
  projectId: string,
  input: { title?: unknown; canvasBackground?: unknown; selectedModel?: unknown }
) {
  await findOwnedProject(repository, ownerId, projectId);

  const patch: Partial<
    Pick<ProjectRow, "title" | "canvas_background" | "selected_model">
  > = {};

  if ("title" in input) {
    const title = requireString(input.title, "invalid_title", "Title is required");

    if (title.length > 50) {
      throw badRequest("invalid_title", "Title must be 50 characters or fewer");
    }

    patch.title = title;
  }

  if ("canvasBackground" in input) {
    const background = requireString(
      input.canvasBackground,
      "invalid_canvas_background",
      "Canvas background is required"
    );

    if (!/^#[0-9A-Fa-f]{6}$/.test(background)) {
      throw badRequest(
        "invalid_canvas_background",
        "Canvas background must be a hex color"
      );
    }

    patch.canvas_background = background;
  }

  if ("selectedModel" in input) {
    const model = requireString(input.selectedModel, "invalid_model", "Model is required");

    if (!isEnabledImageModel(model)) {
      throw badRequest("model_unavailable", "当前模型暂不可用，请切换模型后重试");
    }

    patch.selected_model = model;
  }

  if (Object.keys(patch).length === 0) {
    throw badRequest("invalid_patch", "At least one project field is required");
  }

  const updated = await repository.updateProject(ownerId, projectId, patch);

  if (!updated) {
    throw notFound();
  }

  return updated;
}

export async function deleteProject(
  repository: LovartRepository,
  ownerId: string,
  projectId: string,
  now = new Date()
) {
  await findOwnedProject(repository, ownerId, projectId);
  const activeTask = await repository.findActiveGenerationTaskByProject(ownerId, projectId);
  const updated = await repository.updateProject(ownerId, projectId, {
    deleted_at: now.toISOString()
  });

  if (!updated) {
    throw notFound();
  }

  await cancelActiveTaskForDeletedProject(repository, ownerId, projectId, now, activeTask);

  return updated;
}

export async function restoreProject(
  repository: LovartRepository,
  ownerId: string,
  projectId: string,
  now = new Date()
) {
  const project = await repository.findProjectByOwner(ownerId, projectId, {
    includeDeleted: true
  });

  if (!project) {
    throw notFound();
  }

  if (!project.deleted_at) {
    return project;
  }

  if (now.getTime() - new Date(project.deleted_at).getTime() > RESTORE_WINDOW_MS) {
    throw gone("restore_expired", "Restore window has expired");
  }

  const restored = await repository.updateProject(ownerId, projectId, {
    deleted_at: null
  });

  if (!restored) {
    throw notFound();
  }

  return restored;
}

export async function batchDeleteProjects(
  repository: LovartRepository,
  ownerId: string,
  ids: string[],
  now = new Date()
) {
  const deletedIds: string[] = [];

  for (const id of uniqueIds(ids)) {
    const project = await repository.findProjectByOwner(ownerId, id);

    if (project) {
      const activeTask = await repository.findActiveGenerationTaskByProject(ownerId, id);
      await repository.updateProject(ownerId, id, { deleted_at: now.toISOString() });
      await cancelActiveTaskForDeletedProject(repository, ownerId, id, now, activeTask);
      deletedIds.push(id);
    }
  }

  return { deletedIds };
}

export async function batchRestoreProjects(
  repository: LovartRepository,
  ownerId: string,
  ids: string[],
  now = new Date()
) {
  const restoredIds: string[] = [];
  const restoredProjects: ProjectRow[] = [];

  for (const id of uniqueIds(ids)) {
    try {
      const restored = await restoreProject(repository, ownerId, id, now);
      restoredIds.push(restored.id);
      restoredProjects.push(restored);
    } catch (error) {
      if (error instanceof Error && "code" in error && error.code === "not_found") {
        continue;
      }

      throw error;
    }
  }

  return { restoredIds, restoredProjects };
}

async function findOwnedProject(
  repository: LovartRepository,
  ownerId: string,
  projectId: string
) {
  const project = await repository.findProjectByOwner(ownerId, projectId);

  if (!project) {
    throw notFound();
  }

  return project;
}

function clampLimit(value: number, min: number, max: number) {
  if (!Number.isFinite(value)) {
    return min;
  }

  return Math.min(max, Math.max(min, Math.trunc(value)));
}

function uniqueIds(ids: string[]) {
  return [...new Set(ids.filter((id) => typeof id === "string" && id.length > 0))];
}

async function cancelActiveTaskForDeletedProject(
  repository: LovartRepository,
  ownerId: string,
  projectId: string,
  now: Date,
  preloadedActiveTask?: GenerationTaskRow | null
) {
  const activeTask =
    preloadedActiveTask ??
    (await repository.findActiveGenerationTaskByProject(ownerId, projectId));

  if (!activeTask) {
    return;
  }

  const canceled = await repository.updateGenerationTaskIfStatus(
    ownerId,
    activeTask.id,
    activeTask.status,
    {
      status: "canceled",
      error_code: "project_deleted",
      error_message: "Project was deleted while generation was active.",
      finished_at: now.toISOString()
    }
  );

  if (canceled) {
    await repository.updateMessage(ownerId, canceled.message_id, {
      content: "已取消",
      model: null
    });
    return;
  }

  const latest = await repository.findGenerationTaskByOwner(ownerId, activeTask.id);

  if (latest?.status === "canceled" && latest.error_code === "project_deleted") {
    await repository.updateMessage(ownerId, latest.message_id, {
      content: "已取消",
      model: null
    });
  }
}
