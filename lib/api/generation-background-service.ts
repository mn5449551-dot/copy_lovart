import type { GenerateImageResult } from "@/lib/image-provider/results";
import { IMAGE_MODELS, type ImageModelId } from "@/lib/image-provider/models";
import { ImageProviderError } from "@/lib/image-provider/provider";
import type {
  ReferenceImageInput,
  SuggestedImageParams
} from "@/lib/image-provider/request-mapping";
import type { CanvasElementRow, GenerationTaskRow, LovartRepository } from "./types";
import { getGenerationTask } from "./tasks-service";
import { runResultAgent } from "@/lib/agents/runners";
import type { TextAgentRunner } from "@/lib/agents/types";
import { generationErrorText } from "./generation-error-text";

const ATTACHMENTS_BUCKET = "attachments";
const GENERATED_BUCKET = "generated";
const REFERENCE_URL_EXPIRES_IN = 600;
const REFERENCE_MIME_BY_EXTENSION: Record<string, ReferenceImageInput["mimeType"]> = {
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  png: "image/png",
  webp: "image/webp"
};

export type ImageGeneratorInput = {
  model: ImageModelId;
  prompt: string;
  referenceImages: ReferenceImageInput[];
  suggestedParams?: SuggestedImageParams;
};

export type ImageGenerator = (input: ImageGeneratorInput) => Promise<GenerateImageResult>;

export type StoredGeneratedImage = {
  storagePath: string;
  mimeType: "image/jpeg" | "image/png" | "image/webp";
  width: number;
  height: number;
  fileSize: number;
};

export type GeneratedImageStorage = {
  storeGeneratedImage(input: {
    ownerId: string;
    projectId: string;
    taskId: string;
    result: GenerateImageResult;
  }): Promise<StoredGeneratedImage>;
  deleteGeneratedImage?(storagePath: string): Promise<void>;
};

export type ExecuteGenerationTaskOptions = {
  imageGenerator: ImageGenerator;
  storage: GeneratedImageStorage;
  textRunner?: TextAgentRunner;
  now?: () => Date;
};

export async function executeGenerationTask(
  repository: LovartRepository,
  ownerId: string,
  taskId: string,
  options: ExecuteGenerationTaskOptions
) {
  const now = options.now ?? (() => new Date());
  const task = await getGenerationTask(repository, ownerId, taskId, {
    requireActiveProject: false
  });

  if (task.status !== "pending") {
    return { status: "ignored" as const, task };
  }

  const started = await repository.updateGenerationTaskIfStatus(
    ownerId,
    task.id,
    "pending",
    {
      status: "running",
      started_at: now().toISOString(),
      error_code: null,
      error_message: null,
      finished_at: null
    }
  );

  if (!started) {
    return ignored(repository, ownerId, task.id);
  }

  let stored: StoredGeneratedImage | null = null;
  let asset: Awaited<ReturnType<LovartRepository["createGeneratedAsset"]>> | null = null;
  let element: CanvasElementRow | null = null;
  let committed = false;

  try {
    const model = IMAGE_MODELS[started.model as ImageModelId];
    const referenceLimit = model?.referenceImageLimit ?? 0;
    const resolvedReferences = await resolveReferenceImages(
      repository,
      ownerId,
      started.input_refs,
      referenceLimit
    );
    const result = await options.imageGenerator({
      model: started.model as ImageModelId,
      prompt: started.prompt,
      referenceImages: resolvedReferences.references,
      suggestedParams: getSuggestedParams(started.input_refs)
    });
    const latest = await repository.findGenerationTaskByOwner(ownerId, started.id);

    if (!latest || latest.status !== "running") {
      return ignored(repository, ownerId, started.id);
    }

    stored = await options.storage.storeGeneratedImage({
      ownerId,
      projectId: started.project_id,
      taskId: started.id,
      result
    });
    const stillRunning = await repository.findGenerationTaskByOwner(ownerId, started.id);

    if (!stillRunning || stillRunning.status !== "running") {
      await cleanupGeneratedProduct(repository, options.storage, ownerId, {
        stored,
        asset,
        element
      });
      return ignored(repository, ownerId, started.id);
    }

    asset = await repository.createGeneratedAsset({
      owner_id: ownerId,
      project_id: started.project_id,
      task_id: started.id,
      name: getAssetName(started),
      storage_path: stored.storagePath,
      mime_type: stored.mimeType,
      width: stored.width,
      height: stored.height,
      file_size: stored.fileSize
    });
    const existingElements = await repository.listCanvasElements(
      ownerId,
      started.project_id
    );
    const placement = computeElementPlacement(
      existingElements,
      stored.width,
      stored.height
    );

    element = await repository.createCanvasElement({
      owner_id: ownerId,
      project_id: started.project_id,
      asset_id: asset.id,
      x: placement.x,
      y: placement.y,
      width: placement.width,
      height: placement.height,
      z_index: placement.zIndex
    });

    const resultMessage = await composeResultMessage({
      started,
      asset,
      ignoredReferenceCount: resolvedReferences.ignoredCount,
      referenceLimit,
      textRunner: options.textRunner
    });
    const readyToFinalize = await repository.findGenerationTaskByOwner(ownerId, started.id);

    if (!readyToFinalize || readyToFinalize.status !== "running") {
      await cleanupGeneratedProduct(repository, options.storage, ownerId, {
        stored,
        asset,
        element
      });
      return ignored(repository, ownerId, started.id);
    }

    // A "succeeded" task means the assistant result is already readable by
    // pollers. Write the message before the final CAS, then compensate below if
    // the CAS loses to a cancel/timeout.
    await repository.updateMessage(ownerId, started.message_id, {
      content: resultMessage,
      model: started.model
    });

    const succeeded = await repository.updateGenerationTaskIfStatus(
      ownerId,
      started.id,
      "running",
      {
        status: "succeeded",
        provider_request_id: getProviderRequestId(result),
        result_asset_id: asset.id,
        error_code: null,
        error_message: null,
        finished_at: now().toISOString()
      }
    );

    if (!succeeded) {
      // The task left "running" (user cancel or timeout) after we created the
      // asset/element. Compensate so a late result leaves no canvas product, then
      // reconcile the assistant placeholder with the task's REAL terminal state —
      // never a blind "已取消", which would clobber a "生成超时" timeout message.
      await cleanupGeneratedProduct(repository, options.storage, ownerId, {
        stored,
        asset,
        element
      });
      const terminal = await repository.findGenerationTaskByOwner(ownerId, started.id);
      await repository.updateMessage(ownerId, started.message_id, {
        content:
          terminal?.status === "failed"
            ? generationErrorText(terminal.error_code)
            : "已取消",
        model: null
      });
      return ignored(repository, ownerId, started.id);
    }

    committed = true;
    await repository.updateProject(ownerId, started.project_id, {
      cover_asset_id: asset.id
    });

    return { status: "succeeded" as const, task: succeeded, asset };
  } catch (error) {
    if (!committed) {
      await cleanupGeneratedProduct(repository, options.storage, ownerId, {
        stored,
        asset,
        element
      });
    }

    const errorCode = getErrorCode(error);
    const failed = await repository.updateGenerationTaskIfStatus(
      ownerId,
      started.id,
      "running",
      {
        status: "failed",
        error_code: errorCode,
        error_message: getErrorMessage(error),
        finished_at: now().toISOString()
      }
    );

    if (!failed) {
      return ignored(repository, ownerId, started.id);
    }

    await repository.updateMessage(ownerId, started.message_id, {
      content: generationErrorText(errorCode),
      model: null
    });
    // A failed generation still counts as project activity for ordering.
    await repository.touchProject(ownerId, started.project_id);

    return { status: "failed" as const, task: failed };
  }
}

// Build the success message shown in chat: Result Agent说明 + 可继续修改方向，
// and a notice about reference images dropped by the model's referenceImageLimit.
async function composeResultMessage(input: {
  started: GenerationTaskRow;
  asset: { name: string; width: number; height: number };
  ignoredReferenceCount: number;
  referenceLimit: number;
  textRunner?: TextAgentRunner;
}) {
  const userText = getUserText(input.started.input_refs);
  const result = await runResultAgent(
    {
      userMessage: userText,
      generationPrompt: input.started.prompt,
      selectedImageModel: input.started.model,
      generatedAsset: {
        name: input.asset.name,
        width: input.asset.width,
        height: input.asset.height
      }
    },
    input.textRunner
  );

  const lines = [result.message.trim()];
  const suggestions = result.suggestions
    .map((suggestion) => suggestion.trim())
    .filter(Boolean);

  if (suggestions.length > 0) {
    lines.push("", "你可以继续：", ...suggestions.map((suggestion) => `· ${suggestion}`));
  }

  if (input.ignoredReferenceCount > 0) {
    lines.push(
      "",
      `注：当前模型最多使用 ${input.referenceLimit} 张参考图，已忽略其余 ${input.ignoredReferenceCount} 张。`
    );
  }

  return lines.join("\n");
}

async function cleanupGeneratedProduct(
  repository: LovartRepository,
  storage: GeneratedImageStorage,
  ownerId: string,
  created: {
    stored: StoredGeneratedImage | null;
    asset: { id: string } | null;
    element: { id: string } | null;
  }
) {
  if (created.element) {
    await repository.deleteCanvasElement(ownerId, created.element.id).catch(() => {
      // Best-effort compensation; preserve the original task failure/cancel state.
    });
  }

  if (created.asset) {
    await repository.deleteGeneratedAsset(ownerId, created.asset.id).catch(() => {
      // Best-effort compensation; preserve the original task failure/cancel state.
    });
  }

  if (created.stored && storage.deleteGeneratedImage) {
    await storage.deleteGeneratedImage(created.stored.storagePath).catch(() => {
      // Best-effort compensation; preserve the original task failure/cancel state.
    });
  }
}

// Resolve attachments first, then referenced canvas-element assets (each in its
// stored order), to signed download URLs. Clip to the model's referenceImageLimit
// and report how many were dropped. See models-api.md §5.3.
async function resolveReferenceImages(
  repository: LovartRepository,
  ownerId: string,
  inputRefs: Record<string, unknown>,
  limit: number
): Promise<{ references: ReferenceImageInput[]; ignoredCount: number; totalCount: number }> {
  const attachmentPaths = stringArray(inputRefs.attachments);
  // Use the asset-id snapshot taken at submit time so a reference survives the
  // user deleting the canvas element before generation runs. Fall back to the
  // element ids for tasks created before this snapshot existed.
  const referenceAssetIds = stringArray(inputRefs.referenceAssetIds);
  const legacyElementIds = stringArray(inputRefs.referenceElementIds);
  const ordered: Array<{ bucket: string; path: string; mimeType: ReferenceImageInput["mimeType"] }> =
    [];

  for (const path of attachmentPaths) {
    const mimeType = REFERENCE_MIME_BY_EXTENSION[extensionOf(path)];

    if (mimeType) {
      ordered.push({ bucket: ATTACHMENTS_BUCKET, path, mimeType });
    }
  }

  const assetIds =
    referenceAssetIds.length > 0
      ? referenceAssetIds
      : await resolveLegacyAssetIds(repository, ownerId, legacyElementIds);

  for (const assetId of assetIds) {
    const asset = await repository.findGeneratedAssetByOwner(ownerId, assetId);
    const mimeType = asset ? referenceMime(asset.mime_type) : undefined;

    if (asset && mimeType) {
      ordered.push({ bucket: GENERATED_BUCKET, path: asset.storage_path, mimeType });
    }
  }

  const totalCount = ordered.length;
  const used = limit > 0 ? ordered.slice(0, limit) : [];
  const references: ReferenceImageInput[] = [];

  for (const item of used) {
    const signedUrl = await repository.createSignedDownloadUrl(
      item.bucket,
      item.path,
      REFERENCE_URL_EXPIRES_IN
    );
    references.push({ signedUrl, mimeType: item.mimeType });
  }

  return {
    references,
    ignoredCount: Math.max(0, totalCount - references.length),
    totalCount
  };
}

async function resolveLegacyAssetIds(
  repository: LovartRepository,
  ownerId: string,
  elementIds: string[]
) {
  const assetIds: string[] = [];

  for (const elementId of elementIds) {
    const element = await repository.findCanvasElementByOwner(ownerId, elementId);

    if (element) {
      assetIds.push(element.asset_id);
    }
  }

  return assetIds;
}

function stringArray(value: unknown): string[] {
  if (!Array.isArray(value)) {
    return [];
  }

  return value.filter((item): item is string => typeof item === "string");
}

function extensionOf(value: string) {
  return value.toLowerCase().split(".").pop() ?? "";
}

function referenceMime(mimeType: string): ReferenceImageInput["mimeType"] | undefined {
  if (mimeType === "image/jpeg" || mimeType === "image/png" || mimeType === "image/webp") {
    return mimeType;
  }

  return undefined;
}

function getUserText(inputRefs: Record<string, unknown>) {
  const value = inputRefs.userText;
  return typeof value === "string" ? value : "";
}

async function ignored(repository: LovartRepository, ownerId: string, taskId: string) {
  return {
    status: "ignored" as const,
    task: await repository.findGenerationTaskByOwner(ownerId, taskId)
  };
}

function getSuggestedParams(inputRefs: Record<string, unknown>) {
  const params = inputRefs.modelParams;

  if (!params || typeof params !== "object" || Array.isArray(params)) {
    return undefined;
  }

  return params as SuggestedImageParams;
}

function getAssetName(task: GenerationTaskRow) {
  const assetName = task.input_refs.assetName;

  if (typeof assetName === "string" && assetName.trim()) {
    return assetName.trim();
  }

  return "生成图片";
}

function getProviderRequestId(result: GenerateImageResult) {
  const raw = result.raw;

  if (typeof raw !== "object" || raw === null) {
    return null;
  }

  const id = (raw as Record<string, unknown>).id;
  return typeof id === "string" ? id : null;
}

function getErrorCode(error: unknown) {
  if (error instanceof ImageProviderError) {
    return error.code;
  }

  if (error instanceof Error && error.message === "provider_output_empty") {
    return "provider_output_empty";
  }

  return "provider_error";
}

function getErrorMessage(error: unknown) {
  if (error instanceof Error && error.message) {
    return error.message;
  }

  return "Image generation failed";
}

const MAX_DISPLAY_EDGE = 640;
const ELEMENT_GAP = 48;
const ROW_MAX_RIGHT = 2400;

// Place a newly generated image on the shared canvas:
// - first image is centered on the world origin (the client recenters the view on it),
// - later images flow left-to-right beside existing elements without overlapping,
//   wrapping to a new row once the current row gets too wide.
// Display size keeps the asset ratio but caps the longest edge so it does not fill the canvas.
export function computeElementPlacement(
  existing: CanvasElementRow[],
  naturalWidth: number,
  naturalHeight: number
) {
  const longest = Math.max(naturalWidth, naturalHeight, 1);
  const scale = Math.min(1, MAX_DISPLAY_EDGE / longest);
  const width = Math.max(1, Math.round(naturalWidth * scale));
  const height = Math.max(1, Math.round(naturalHeight * scale));
  const zIndex = existing.reduce((max, element) => Math.max(max, element.z_index), -1) + 1;

  if (existing.length === 0) {
    return { x: Math.round(-width / 2), y: Math.round(-height / 2), width, height, zIndex };
  }

  const minTop = Math.min(...existing.map((element) => element.y));
  const maxRight = Math.max(...existing.map((element) => element.x + element.width));

  if (maxRight + ELEMENT_GAP > ROW_MAX_RIGHT) {
    const maxBottom = Math.max(...existing.map((element) => element.y + element.height));
    return { x: 0, y: maxBottom + ELEMENT_GAP, width, height, zIndex };
  }

  return { x: maxRight + ELEMENT_GAP, y: minTop, width, height, zIndex };
}
