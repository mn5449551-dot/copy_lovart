import { describe, expect, it } from "vitest";
import {
  mapProviderError,
  normalizeImageProviderResult
} from "@/lib/image-provider/results";

describe("image provider result normalization", () => {
  it("normalizes Images API URL and base64 responses", () => {
    expect(
      normalizeImageProviderResult({
        data: [{ url: "https://example.com/out.png", revised_prompt: "revised" }]
      })
    ).toMatchObject({
      kind: "url",
      url: "https://example.com/out.png",
      revisedPrompt: "revised"
    });

    expect(
      normalizeImageProviderResult({
        data: [{ b64_json: "abc123" }]
      })
    ).toMatchObject({
      kind: "base64",
      base64: "abc123",
      mimeType: "image/png"
    });
  });

  it("normalizes Gemini native inline image responses", () => {
    expect(
      normalizeImageProviderResult({
        candidates: [
          {
            content: {
              parts: [
                {
                  inlineData: {
                    mimeType: "image/webp",
                    data: "webp-base64"
                  }
                }
              ]
            }
          }
        ]
      })
    ).toMatchObject({
      kind: "base64",
      base64: "webp-base64",
      mimeType: "image/webp"
    });
  });

  it("maps provider failures to stable project codes", () => {
    expect(mapProviderError({ status: 400 })).toMatchObject({ code: "bad_request" });
    expect(mapProviderError({ status: 401 })).toMatchObject({ code: "unauthorized" });
    expect(mapProviderError({ status: 403 })).toMatchObject({ code: "forbidden" });
    expect(mapProviderError({ status: 404 })).toMatchObject({ code: "model_not_found" });
    expect(mapProviderError({ status: 413 })).toMatchObject({ code: "input_too_large" });
    expect(mapProviderError({ status: 429 })).toMatchObject({ code: "rate_limited" });
    expect(mapProviderError({ status: 503 })).toMatchObject({ code: "provider_error" });
    expect(mapProviderError({ timeout: true })).toMatchObject({ code: "timeout" });
  });

  it("detects content-moderation rejections from the response body", () => {
    expect(
      mapProviderError({ status: 400, body: '{"error":{"code":"content_policy_violation"}}' })
    ).toMatchObject({ code: "content_policy" });
    expect(
      mapProviderError({ status: 403, body: "request blocked by safety system" })
    ).toMatchObject({ code: "content_policy" });
    // A plain 400 without moderation markers stays a bad_request.
    expect(mapProviderError({ status: 400, body: "missing prompt" })).toMatchObject({
      code: "bad_request"
    });
  });
});
