import {
  buildImageProviderRequest,
  type BuildImageProviderRequestInput,
  type ReferenceImageInput
} from "./request-mapping";
import { mapProviderError, normalizeImageProviderResult } from "./results";

type Fetcher = (url: string, init: RequestInit) => Promise<Response>;
type ReferenceFetcher = (url: string, init?: RequestInit) => Promise<Response>;

export type ImageProviderConfig = {
  apiKey: string;
  baseUrl: string;
  geminiBaseUrl: string;
  fetcher?: Fetcher;
  // Used to download reference images (by signed URL) into Blobs for multipart
  // image-edit requests. Defaults to global fetch.
  referenceFetcher?: ReferenceFetcher;
  // Per-attempt request timeout. Defaults to REQUEST_TIMEOUT_MS.
  timeoutMs?: number;
};

// Image requests are slow (90–120s). Cap each attempt and, per models-api.md
// §7.2, retry at most once and only for network failures or 5xx — never for 4xx,
// content-policy, or timeouts (to avoid duplicate provider charges).
const REQUEST_TIMEOUT_MS = 180_000;
const MAX_ATTEMPTS = 2;

export class ImageProviderError extends Error {
  readonly code: string;
  readonly retryable: boolean;

  constructor(code: string, message: string, retryable: boolean) {
    super(message);
    this.name = "ImageProviderError";
    this.code = code;
    this.retryable = retryable;
  }
}

export async function generateImageWithProvider(
  config: ImageProviderConfig,
  input: BuildImageProviderRequestInput
) {
  const request = buildImageProviderRequest(input);
  const baseUrl =
    request.provider === "laozhang-gemini-native" ? config.geminiBaseUrl : config.baseUrl;
  const url = `${baseUrl}${request.urlPath}`;
  const fetcher = config.fetcher ?? fetch;
  const timeoutMs = config.timeoutMs ?? REQUEST_TIMEOUT_MS;

  const isMultipartEdit =
    request.provider === "laozhang" &&
    request.endpoint === "images.edits" &&
    request.references.length > 0;

  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt += 1) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);

    try {
      const response = isMultipartEdit
        ? await fetcher(url, {
            method: "POST",
            headers: { Authorization: `Bearer ${config.apiKey}` },
            body: await buildEditFormData(
              request.body,
              request.references,
              config.referenceFetcher ?? ((target, init) => fetch(target, init)),
              controller.signal
            ),
            signal: controller.signal
          })
        : await fetcher(url, {
            method: "POST",
            headers: {
              Authorization: `Bearer ${config.apiKey}`,
              "Content-Type": "application/json"
            },
            body: JSON.stringify(request.body),
            signal: controller.signal
          });

      if (!response.ok) {
        // Retry transient server errors once; map everything else to a stable code.
        if (response.status >= 500 && attempt < MAX_ATTEMPTS) {
          continue;
        }

        const body = await safeReadBody(response);
        const mapped = mapProviderError({ status: response.status, body });
        throw new ImageProviderError(mapped.code, mapped.message, mapped.retryable);
      }

      return normalizeImageProviderResult(await response.json());
    } catch (error) {
      // Errors we've already classified (mapped HTTP errors, attachment_invalid)
      // are terminal.
      if (error instanceof ImageProviderError) {
        throw error;
      }

      // A timeout aborts the request; do not auto-retry it to avoid double charges.
      if (controller.signal.aborted || (error as { name?: string })?.name === "AbortError") {
        const mapped = mapProviderError({ timeout: true });
        throw new ImageProviderError(mapped.code, mapped.message, mapped.retryable);
      }

      // Network failure: retry once, otherwise surface a provider error.
      if (attempt < MAX_ATTEMPTS) {
        continue;
      }

      throw new ImageProviderError(
        "provider_error",
        "Image provider request failed",
        true
      );
    } finally {
      clearTimeout(timer);
    }
  }

  // Unreachable: the loop either returns or throws on the final attempt.
  throw new ImageProviderError("provider_error", "Image provider request failed", true);
}

// GPT-style /images/edits expects multipart with the reference image as a file
// part (a public URL is NOT accepted), so we fetch each signed URL to a Blob
// first. See models-api.md §5.3.
async function buildEditFormData(
  body: Record<string, unknown>,
  references: ReferenceImageInput[],
  referenceFetcher: ReferenceFetcher,
  signal: AbortSignal
) {
  const form = new FormData();

  for (const [key, value] of Object.entries(body)) {
    if (value === undefined || value === null) {
      continue;
    }

    form.append(key, String(value));
  }

  for (const reference of references) {
    const downloaded = await referenceFetcher(reference.signedUrl, { signal });

    if (!downloaded.ok) {
      throw new ImageProviderError(
        "attachment_invalid",
        "Reference image could not be downloaded",
        false
      );
    }

    const blob = await downloaded.blob();
    form.append("image", blob, referenceFileName(reference.mimeType));
  }

  return form;
}

function referenceFileName(mimeType: ReferenceImageInput["mimeType"]) {
  const ext =
    mimeType === "image/jpeg" ? "jpg" : mimeType === "image/webp" ? "webp" : "png";
  return `reference.${ext}`;
}

async function safeReadBody(response: Response) {
  try {
    return await response.text();
  } catch {
    return "";
  }
}
