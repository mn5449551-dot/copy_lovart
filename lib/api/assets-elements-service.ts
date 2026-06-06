import { badRequest, notFound, requireString } from "./errors";
import type { CanvasElementRow, LovartRepository } from "./types";

const GENERATED_BUCKET = "generated";
// 1 hour: long enough that canvas images stay valid during a working session;
// the client re-signs before expiry (see downloadsQuery refetchInterval).
const SIGNED_DOWNLOAD_EXPIRES_IN = 3600;
const MIME_EXTENSIONS: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp"
};

export async function listProjectAssets(
  repository: LovartRepository,
  ownerId: string,
  projectId: string
) {
  await findOwnedProject(repository, ownerId, projectId);

  return repository.listGeneratedAssets(ownerId, projectId);
}

export async function getAssetDownload(
  repository: LovartRepository,
  ownerId: string,
  assetId: string
) {
  const asset = await repository.findGeneratedAssetByOwner(ownerId, assetId);

  if (!asset) {
    throw notFound();
  }

  const project = await findOwnedProject(repository, ownerId, asset.project_id);
  const extension = MIME_EXTENSIONS[asset.mime_type] ?? "png";
  const baseName = `${sanitizeFilenamePart(project.title)}_${sanitizeFilenamePart(asset.name)}`;

  // PRD: "若重名则追加序号". Disambiguate assets in the same project that share a
  // name by their creation order (first keeps the plain name, later ones get _2, _3…).
  const projectAssets = await repository.listGeneratedAssets(ownerId, asset.project_id);
  const sameName = projectAssets
    .filter((item) => item.name === asset.name)
    .sort((a, b) => a.created_at.localeCompare(b.created_at));
  const duplicateIndex = sameName.findIndex((item) => item.id === asset.id);
  const suffix = duplicateIndex > 0 ? `_${duplicateIndex + 1}` : "";

  return {
    assetId: asset.id,
    fileName: `${baseName}${suffix}.${extension}`,
    signedUrl: await repository.createSignedDownloadUrl(
      GENERATED_BUCKET,
      asset.storage_path,
      SIGNED_DOWNLOAD_EXPIRES_IN
    ),
    expiresIn: SIGNED_DOWNLOAD_EXPIRES_IN
  };
}

export async function createCanvasElementFromAsset(
  repository: LovartRepository,
  ownerId: string,
  projectId: string,
  input: {
    assetId?: unknown;
    x?: unknown;
    y?: unknown;
    width?: unknown;
    height?: unknown;
    zIndex?: unknown;
  }
) {
  await findOwnedProject(repository, ownerId, projectId);

  const assetId = requireString(input.assetId, "invalid_asset", "Asset is required");
  const asset = await repository.findGeneratedAssetByOwner(ownerId, assetId);

  if (!asset || asset.project_id !== projectId) {
    throw notFound();
  }

  const element = await repository.createCanvasElement({
    owner_id: ownerId,
    project_id: projectId,
    asset_id: asset.id,
    x: numberOrDefault(input.x, 0, "invalid_geometry"),
    y: numberOrDefault(input.y, 0, "invalid_geometry"),
    width: positiveNumberOrDefault(input.width, asset.width, "invalid_geometry"),
    height: positiveNumberOrDefault(input.height, asset.height, "invalid_geometry"),
    z_index: integerOrDefault(input.zIndex, 0, "invalid_z_index")
  });

  await repository.touchProject(ownerId, projectId);
  return element;
}

export async function updateCanvasElement(
  repository: LovartRepository,
  ownerId: string,
  elementId: string,
  input: {
    x?: unknown;
    y?: unknown;
    width?: unknown;
    height?: unknown;
    zIndex?: unknown;
  }
) {
  const element = await repository.findCanvasElementByOwner(ownerId, elementId);

  if (!element) {
    throw notFound();
  }

  await findOwnedProject(repository, ownerId, element.project_id);

  const patch: Partial<Pick<CanvasElementRow, "x" | "y" | "width" | "height" | "z_index">> =
    {};

  if ("x" in input) {
    patch.x = numberOrDefault(input.x, 0, "invalid_geometry");
  }

  if ("y" in input) {
    patch.y = numberOrDefault(input.y, 0, "invalid_geometry");
  }

  if ("width" in input) {
    patch.width = positiveNumberOrDefault(input.width, 0, "invalid_geometry");
  }

  if ("height" in input) {
    patch.height = positiveNumberOrDefault(input.height, 0, "invalid_geometry");
  }

  if ("zIndex" in input) {
    patch.z_index = integerOrDefault(input.zIndex, 0, "invalid_z_index");
  }

  if (Object.keys(patch).length === 0) {
    throw badRequest("invalid_patch", "At least one canvas field is required");
  }

  const updated = await repository.updateCanvasElement(ownerId, elementId, patch);

  if (!updated) {
    throw notFound();
  }

  await repository.touchProject(ownerId, element.project_id);
  return updated;
}

export async function deleteCanvasElement(
  repository: LovartRepository,
  ownerId: string,
  elementId: string
) {
  const element = await repository.findCanvasElementByOwner(ownerId, elementId);

  if (!element) {
    throw notFound();
  }

  await findOwnedProject(repository, ownerId, element.project_id);

  await repository.deleteCanvasElement(ownerId, elementId);
  await repository.touchProject(ownerId, element.project_id);

  return { deletedId: elementId };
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

function numberOrDefault(value: unknown, defaultValue: number, code: string) {
  if (value === undefined) {
    return defaultValue;
  }

  const number = Number(value);

  if (!Number.isFinite(number)) {
    throw badRequest(code, "Canvas geometry must be numeric");
  }

  return number;
}

function positiveNumberOrDefault(value: unknown, defaultValue: number, code: string) {
  const number = numberOrDefault(value, defaultValue, code);

  if (number <= 0) {
    throw badRequest(code, "Canvas dimensions must be positive");
  }

  return number;
}

function integerOrDefault(value: unknown, defaultValue: number, code: string) {
  const number = numberOrDefault(value, defaultValue, code);

  if (!Number.isInteger(number)) {
    throw badRequest(code, "Canvas z-index must be an integer");
  }

  return number;
}

// Build one path-safe filename segment. PRD requires special characters to be
// replaced with underscores while keeping readable (incl. non-ASCII) names.
function sanitizeFilenamePart(value: string) {
  return (
    value
      .trim()
      .replace(/[\\/:*?"<>|]+/g, "_")
      .replace(/\s+/g, "_")
      .replace(/_+/g, "_")
      .replace(/^_+|_+$/g, "") || "untitled"
  );
}
