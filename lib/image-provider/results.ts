export type GenerateImageResult =
  | {
      kind: "url";
      url: string;
      revisedPrompt?: string;
      raw: unknown;
    }
  | {
      kind: "base64";
      base64: string;
      mimeType: string;
      revisedPrompt?: string;
      raw: unknown;
    };

export function normalizeImageProviderResult(raw: unknown): GenerateImageResult {
  const dataItem = getPath(raw, ["data", 0]);
  const url = getString(dataItem, "url");
  const b64 = getString(dataItem, "b64_json");

  if (url) {
    return {
      kind: "url",
      url,
      revisedPrompt: getString(dataItem, "revised_prompt") ?? undefined,
      raw
    };
  }

  if (b64) {
    return {
      kind: "base64",
      base64: b64,
      mimeType: "image/png",
      revisedPrompt: getString(dataItem, "revised_prompt") ?? undefined,
      raw
    };
  }

  const geminiPart = findGeminiImagePart(raw);

  if (geminiPart) {
    return {
      kind: "base64",
      base64: geminiPart.data,
      mimeType: geminiPart.mimeType,
      raw
    };
  }

  const markdownDataUrl = findMarkdownDataUrl(raw);

  if (markdownDataUrl) {
    return {
      kind: "base64",
      base64: markdownDataUrl.base64,
      mimeType: markdownDataUrl.mimeType,
      raw
    };
  }

  throw new Error("provider_output_empty");
}

export function mapProviderError(input: {
  status?: number;
  timeout?: boolean;
  body?: string;
}) {
  if (input.timeout) {
    return { code: "timeout", message: "Generation timed out", retryable: true };
  }

  const status = input.status ?? 500;

  // Content-moderation rejections commonly arrive as 400/403 with a body that
  // names a safety/policy violation. Surface them as a distinct code so the user
  // sees the moderation copy instead of a generic failure.
  if ((status === 400 || status === 403) && isContentPolicyBody(input.body)) {
    return { code: "content_policy", message: "Content was rejected by moderation", retryable: false };
  }

  const code =
    status === 400
      ? "bad_request"
      : status === 401
        ? "unauthorized"
        : status === 403
          ? "forbidden"
          : status === 404
            ? "model_not_found"
            : status === 413
              ? "input_too_large"
              : status === 429
                ? "rate_limited"
                : "provider_error";

  return {
    code,
    message: "Image provider request failed",
    retryable: status >= 500
  };
}

function isContentPolicyBody(body: string | undefined) {
  if (!body) {
    return false;
  }

  return /content[_\s-]?policy|moderation|safety|safety_violations|content_filter|违规|审核|敏感/i.test(
    body
  );
}

function findGeminiImagePart(raw: unknown) {
  const parts = getPath(raw, ["candidates", 0, "content", "parts"]);

  if (!Array.isArray(parts)) {
    return null;
  }

  for (const part of parts) {
    if (typeof part !== "object" || part === null) {
      continue;
    }

    const record = part as Record<string, unknown>;
    const inlineData = (record.inlineData ?? record.inline_data) as
      | Record<string, unknown>
      | undefined;
    const data = inlineData ? getString(inlineData, "data") : null;

    if (data) {
      return {
        data,
        mimeType:
          getString(inlineData, "mimeType") ??
          getString(inlineData, "mime_type") ??
          "image/png"
      };
    }
  }

  return null;
}

function findMarkdownDataUrl(raw: unknown) {
  const content = getPath(raw, ["choices", 0, "message", "content"]);

  if (typeof content !== "string") {
    return null;
  }

  const match = content.match(/data:(image\/[a-z0-9.+-]+);base64,([A-Za-z0-9+/=]+)/);

  if (!match) {
    return null;
  }

  return {
    mimeType: match[1],
    base64: match[2]
  };
}

function getPath(value: unknown, path: Array<string | number>) {
  let current = value;

  for (const key of path) {
    if (typeof current !== "object" || current === null) {
      return null;
    }

    current = (current as Record<string | number, unknown>)[key];
  }

  return current;
}

function getString(value: unknown, key: string) {
  if (typeof value !== "object" || value === null) {
    return null;
  }

  const item = (value as Record<string, unknown>)[key];
  return typeof item === "string" ? item : null;
}
