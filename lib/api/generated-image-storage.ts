import type { SupabaseClient } from "@supabase/supabase-js";
import { ApiError } from "./errors";
import type {
  GeneratedImageStorage,
  StoredGeneratedImage
} from "./generation-background-service";
import type { GenerateImageResult } from "@/lib/image-provider/results";

const GENERATED_BUCKET = "generated";
const MAX_GENERATED_IMAGE_BYTES = 25 * 1024 * 1024;
const MIME_EXTENSIONS: Record<StoredGeneratedImage["mimeType"], string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp"
};

type Fetcher = (url: string) => Promise<Response>;

export type ResolvedGeneratedImageBytes = StoredGeneratedImage & {
  bytes: Uint8Array;
};

export class SupabaseGeneratedImageStorage implements GeneratedImageStorage {
  constructor(
    private readonly supabase: SupabaseClient,
    private readonly options: { fetcher?: Fetcher; now?: () => Date } = {}
  ) {}

  async storeGeneratedImage(input: {
    ownerId: string;
    projectId: string;
    taskId: string;
    result: GenerateImageResult;
  }): Promise<StoredGeneratedImage> {
    const image = await resolveGeneratedImageBytes(input.result, this.options.fetcher);
    const path = [
      input.ownerId,
      input.projectId,
      "generated",
      `${input.taskId}-${timestamp(this.options.now?.() ?? new Date())}.${MIME_EXTENSIONS[image.mimeType]}`
    ].join("/");
    const { error } = await this.supabase.storage
      .from(GENERATED_BUCKET)
      .upload(path, image.bytes, {
        contentType: image.mimeType,
        upsert: false
      });

    if (error) {
      throw storageError();
    }

    return {
      storagePath: path,
      mimeType: image.mimeType,
      width: image.width,
      height: image.height,
      fileSize: image.fileSize
    };
  }

  async deleteGeneratedImage(storagePath: string): Promise<void> {
    const { error } = await this.supabase.storage
      .from(GENERATED_BUCKET)
      .remove([storagePath]);

    if (error) {
      throw storageError();
    }
  }
}

export async function resolveGeneratedImageBytes(
  result: GenerateImageResult,
  fetcher: Fetcher = fetch
): Promise<ResolvedGeneratedImageBytes> {
  if (result.kind === "base64") {
    const dataUrl = result.base64.match(/^data:(image\/[a-z0-9.+-]+);base64,(.+)$/i);
    const mimeType = assertAllowedMimeType(dataUrl?.[1] ?? result.mimeType);
    const bytes = Buffer.from(dataUrl?.[2] ?? result.base64, "base64");
    const dimensions = readImageDimensions(bytes, mimeType);

    return {
      bytes,
      mimeType,
      width: dimensions.width,
      height: dimensions.height,
      fileSize: bytes.byteLength,
      storagePath: ""
    };
  }

  assertSafeGeneratedImageUrl(result.url);
  const response = await fetcher(result.url);

  if (!response.ok) {
    throw new ApiError(
      "generated_image_fetch_failed",
      "Generated image download failed",
      502
    );
  }

  assertAllowedContentLength(response.headers.get("content-length"));
  const mimeType = assertAllowedMimeType(
    response.headers.get("content-type")?.split(";")[0] ?? ""
  );
  const bytes = new Uint8Array(await response.arrayBuffer());

  assertAllowedByteLength(bytes.byteLength);
  const dimensions = readImageDimensions(bytes, mimeType);

  return {
    bytes,
    mimeType,
    width: dimensions.width,
    height: dimensions.height,
    fileSize: bytes.byteLength,
    storagePath: ""
  };
}

function assertSafeGeneratedImageUrl(value: string) {
  let url: URL;

  try {
    url = new URL(value);
  } catch {
    throw invalidGeneratedImageUrl();
  }

  if (url.protocol !== "https:" || isPrivateHostname(url.hostname)) {
    throw invalidGeneratedImageUrl();
  }
}

function isPrivateHostname(hostname: string) {
  const host = hostname.toLowerCase().replace(/^\[|\]$/g, "");

  if (
    host === "localhost" ||
    host.endsWith(".localhost") ||
    host.endsWith(".local")
  ) {
    return true;
  }

  if (host === "::1" || host.startsWith("fc") || host.startsWith("fd") || host.startsWith("fe80:")) {
    return true;
  }

  const ipv4 = host.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);

  if (!ipv4) {
    return false;
  }

  const octets = ipv4.slice(1).map(Number);

  if (octets.some((octet) => octet < 0 || octet > 255)) {
    return true;
  }

  const [a, b] = octets;
  return (
    a === 0 ||
    a === 10 ||
    a === 127 ||
    (a === 100 && b >= 64 && b <= 127) ||
    (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168)
  );
}

function assertAllowedContentLength(value: string | null) {
  if (!value) {
    return;
  }

  const parsed = Number(value);

  if (Number.isFinite(parsed)) {
    assertAllowedByteLength(parsed);
  }
}

function assertAllowedByteLength(byteLength: number) {
  if (byteLength > MAX_GENERATED_IMAGE_BYTES) {
    throw new ApiError("generated_image_too_large", "Generated image is too large", 502);
  }
}

function readImageDimensions(
  bytes: Uint8Array,
  mimeType: StoredGeneratedImage["mimeType"]
) {
  if (mimeType === "image/png") {
    return readPngDimensions(bytes);
  }

  if (mimeType === "image/jpeg") {
    return readJpegDimensions(bytes);
  }

  return readWebpDimensions(bytes);
}

function readPngDimensions(bytes: Uint8Array) {
  if (
    bytes.byteLength < 24 ||
    bytes[0] !== 0x89 ||
    bytes[1] !== 0x50 ||
    bytes[2] !== 0x4e ||
    bytes[3] !== 0x47
  ) {
    throw invalidImage();
  }

  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  return {
    width: view.getUint32(16),
    height: view.getUint32(20)
  };
}

function readJpegDimensions(bytes: Uint8Array) {
  if (bytes.byteLength < 4 || bytes[0] !== 0xff || bytes[1] !== 0xd8) {
    throw invalidImage();
  }

  let offset = 2;

  while (offset < bytes.byteLength) {
    if (bytes[offset] !== 0xff) {
      offset += 1;
      continue;
    }

    const marker = bytes[offset + 1];
    offset += 2;

    if (marker === 0xd9 || marker === 0xda) {
      break;
    }

    const length = (bytes[offset] << 8) + bytes[offset + 1];

    if (isStartOfFrame(marker)) {
      return {
        height: (bytes[offset + 3] << 8) + bytes[offset + 4],
        width: (bytes[offset + 5] << 8) + bytes[offset + 6]
      };
    }

    offset += length;
  }

  throw invalidImage();
}

function readWebpDimensions(bytes: Uint8Array) {
  if (
    bytes.byteLength < 30 ||
    ascii(bytes, 0, 4) !== "RIFF" ||
    ascii(bytes, 8, 4) !== "WEBP"
  ) {
    throw invalidImage();
  }

  const chunk = ascii(bytes, 12, 4);

  if (chunk === "VP8X") {
    return {
      width: readUint24(bytes, 24) + 1,
      height: readUint24(bytes, 27) + 1
    };
  }

  if (chunk === "VP8 " && bytes.byteLength >= 30) {
    return {
      width: ((bytes[27] << 8) | bytes[26]) & 0x3fff,
      height: ((bytes[29] << 8) | bytes[28]) & 0x3fff
    };
  }

  if (chunk === "VP8L" && bytes.byteLength >= 25) {
    const b0 = bytes[21];
    const b1 = bytes[22];
    const b2 = bytes[23];
    const b3 = bytes[24];

    return {
      width: 1 + (((b1 & 0x3f) << 8) | b0),
      height: 1 + ((b3 << 6) | (b2 >> 2) | ((b1 & 0xc0) << 6))
    };
  }

  throw invalidImage();
}

function assertAllowedMimeType(value: string): StoredGeneratedImage["mimeType"] {
  if (value === "image/png" || value === "image/jpeg" || value === "image/webp") {
    return value;
  }

  throw new ApiError("invalid_generated_image_type", "Unsupported generated image type", 400);
}

function isStartOfFrame(marker: number) {
  return (
    marker === 0xc0 ||
    marker === 0xc1 ||
    marker === 0xc2 ||
    marker === 0xc3 ||
    marker === 0xc5 ||
    marker === 0xc6 ||
    marker === 0xc7 ||
    marker === 0xc9 ||
    marker === 0xca ||
    marker === 0xcb ||
    marker === 0xcd ||
    marker === 0xce ||
    marker === 0xcf
  );
}

function ascii(bytes: Uint8Array, offset: number, length: number) {
  return String.fromCharCode(...bytes.slice(offset, offset + length));
}

function readUint24(bytes: Uint8Array, offset: number) {
  return bytes[offset] | (bytes[offset + 1] << 8) | (bytes[offset + 2] << 16);
}

function timestamp(date: Date) {
  return date.toISOString().replace(/\D/g, "").slice(0, 14);
}

function invalidImage() {
  return new ApiError("invalid_generated_image", "Generated image metadata is invalid", 400);
}

function invalidGeneratedImageUrl() {
  return new ApiError("invalid_generated_image_url", "Generated image URL is not allowed", 502);
}

function storageError() {
  return new ApiError("storage_error", "Storage operation failed", 500);
}
