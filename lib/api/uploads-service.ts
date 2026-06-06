import { randomUUID } from "crypto";
import { badRequest, requireString } from "./errors";
import type { LovartRepository } from "./types";

const ATTACHMENT_BUCKET = "attachments";
const SIGNED_UPLOAD_EXPIRES_IN = 60;
const MAX_ATTACHMENT_BYTES = 10 * 1024 * 1024;
const MIME_EXTENSIONS = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp"
} as const;

export async function signAttachmentUpload(
  repository: LovartRepository,
  ownerId: string,
  input: { fileName?: unknown; mimeType?: unknown; fileSize?: unknown }
) {
  const mimeType = requireString(
    input.mimeType,
    "invalid_upload_type",
    "Upload mime type is required"
  );

  if (!isAllowedMimeType(mimeType)) {
    throw badRequest("invalid_upload_type", "Unsupported upload mime type");
  }

  const fileSize = Number(input.fileSize);

  if (!Number.isFinite(fileSize) || fileSize <= 0 || fileSize > MAX_ATTACHMENT_BYTES) {
    throw badRequest("invalid_upload_size", "Upload size must be 10MB or less");
  }

  const baseName = normalizeBaseName(input.fileName);
  const path = `${ownerId}/attachments/${randomUUID()}-${baseName}.${MIME_EXTENSIONS[mimeType]}`;
  const signedUrl = await repository.createSignedUploadUrl(ATTACHMENT_BUCKET, path);

  return {
    bucket: ATTACHMENT_BUCKET,
    path,
    signedUrl,
    expiresIn: SIGNED_UPLOAD_EXPIRES_IN
  };
}

function isAllowedMimeType(value: string): value is keyof typeof MIME_EXTENSIONS {
  return value in MIME_EXTENSIONS;
}

function normalizeBaseName(fileName: unknown) {
  const raw = typeof fileName === "string" ? fileName : "upload";
  const withoutPath = raw.split(/[\\/]/).pop() ?? "upload";
  const withoutExtension = withoutPath.replace(/\.[^.]+$/, "");
  const slug = withoutExtension
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");

  return slug || "upload";
}
