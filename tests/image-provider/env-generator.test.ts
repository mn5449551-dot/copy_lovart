import { afterEach, describe, expect, it } from "vitest";
import { createEnvImageGenerator } from "@/lib/image-provider/env-generator";

const originalEnv = { ...process.env };

describe("environment image generator", () => {
  afterEach(() => {
    process.env = { ...originalEnv };
  });

  it("fails with a stable error when provider env is missing", async () => {
    delete process.env.LAOZHANG_API_KEY;
    delete process.env.LAOZHANG_BASE_URL;
    delete process.env.LAOZHANG_GEMINI_BASE_URL;

    await expect(
      createEnvImageGenerator()({
        model: "gpt-image-2-vip",
        prompt: "生成测试图",
        referenceImages: [],
        suggestedParams: {}
      })
    ).rejects.toMatchObject({
      code: "provider_unconfigured"
    });
  });

  it("uses LaoZhang provider env without exposing keys to the caller", async () => {
    const calls: Array<{ url: string; init: RequestInit }> = [];
    process.env.LAOZHANG_API_KEY = "test-key";
    process.env.LAOZHANG_BASE_URL = "https://api.example.test/v1";
    process.env.LAOZHANG_GEMINI_BASE_URL = "https://api.example.test/v1beta";

    const generator = createEnvImageGenerator(async (url, init) => {
      calls.push({ url, init });
      return new Response(JSON.stringify({ data: [{ url: "https://example.test/a.png" }] }), {
        status: 200
      });
    });

    await expect(
      generator({
        model: "gpt-image-2-vip",
        prompt: "生成测试图",
        referenceImages: [],
        suggestedParams: {}
      })
    ).resolves.toMatchObject({ kind: "url" });
    expect(calls[0].url).toBe("https://api.example.test/v1/images/generations");
    expect(calls[0].init.headers).toMatchObject({
      Authorization: "Bearer test-key"
    });
  });
});
