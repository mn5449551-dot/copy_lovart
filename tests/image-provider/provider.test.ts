import { describe, expect, it } from "vitest";
import { generateImageWithProvider } from "@/lib/image-provider/provider";

describe("image provider wrapper", () => {
  it("calls LaoZhang Images API with injected fetch and normalizes output", async () => {
    const calls: Array<{ url: string; init: RequestInit }> = [];
    const fetcher = async (url: string, init: RequestInit) => {
      calls.push({ url, init });
      return new Response(
        JSON.stringify({ data: [{ url: "https://example.com/generated.png" }] }),
        { status: 200, headers: { "content-type": "application/json" } }
      );
    };

    const result = await generateImageWithProvider(
      {
        apiKey: "test-key",
        baseUrl: "https://api.example.test/v1",
        geminiBaseUrl: "https://api.example.test/v1beta",
        fetcher
      },
      {
        model: "gpt-image-2-vip",
        prompt: "生成产品图",
        referenceImages: [],
        suggestedParams: { size: "1024x1024" }
      }
    );

    expect(result).toMatchObject({
      kind: "url",
      url: "https://example.com/generated.png"
    });
    expect(calls[0].url).toBe("https://api.example.test/v1/images/generations");
    expect(calls[0].init.headers).toMatchObject({
      Authorization: "Bearer test-key",
      "Content-Type": "application/json"
    });
  });

  it("sends GPT image edits as multipart with reference images fetched to blobs", async () => {
    const calls: Array<{ url: string; init: RequestInit }> = [];
    const referenceUrls: string[] = [];
    const fetcher = async (url: string, init: RequestInit) => {
      calls.push({ url, init });
      return new Response(
        JSON.stringify({ data: [{ b64_json: "edited" }] }),
        { status: 200, headers: { "content-type": "application/json" } }
      );
    };
    const referenceFetcher = async (url: string) => {
      referenceUrls.push(url);
      return new Response(new Uint8Array([1, 2, 3]), {
        status: 200,
        headers: { "content-type": "image/png" }
      });
    };

    const result = await generateImageWithProvider(
      {
        apiKey: "test-key",
        baseUrl: "https://api.example.test/v1",
        geminiBaseUrl: "https://api.example.test/v1beta",
        fetcher,
        referenceFetcher
      },
      {
        model: "gpt-image-2-vip",
        prompt: "基于参考图重绘",
        referenceImages: [
          { signedUrl: "https://signed.example/ref.png", mimeType: "image/png" }
        ],
        suggestedParams: { size: "2048x2048" }
      }
    );

    expect(result).toMatchObject({ kind: "base64", base64: "edited" });
    expect(calls[0].url).toBe("https://api.example.test/v1/images/edits");
    expect(referenceUrls).toEqual(["https://signed.example/ref.png"]);
    // Multipart requests must not set an explicit JSON content type.
    expect(calls[0].init.headers).toMatchObject({ Authorization: "Bearer test-key" });
    expect((calls[0].init.headers as Record<string, string>)["Content-Type"]).toBeUndefined();
    expect(calls[0].init.body).toBeInstanceOf(FormData);
  });

  it("fails with attachment_invalid when a reference image cannot be downloaded", async () => {
    const fetcher = async () =>
      new Response(JSON.stringify({ data: [{ b64_json: "x" }] }), { status: 200 });
    const referenceFetcher = async () => new Response("not found", { status: 404 });

    await expect(
      generateImageWithProvider(
        {
          apiKey: "test-key",
          baseUrl: "https://api.example.test/v1",
          geminiBaseUrl: "https://api.example.test/v1beta",
          fetcher,
          referenceFetcher
        },
        {
          model: "gpt-image-2-vip",
          prompt: "基于参考图重绘",
          referenceImages: [
            { signedUrl: "https://signed.example/ref.png", mimeType: "image/png" }
          ],
          suggestedParams: {}
        }
      )
    ).rejects.toMatchObject({ code: "attachment_invalid" });
  });

  it("aborts reference image downloads with the provider timeout", async () => {
    const referenceFetcher = async (_url: string, init?: RequestInit) =>
      new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener("abort", () => {
          reject(new DOMException("aborted", "AbortError"));
        });
      });

    const outcome = await Promise.race([
      generateImageWithProvider(
        {
          apiKey: "test-key",
          baseUrl: "https://api.example.test/v1",
          geminiBaseUrl: "https://api.example.test/v1beta",
          fetcher: async () => {
            throw new Error("provider call should not start before references resolve");
          },
          referenceFetcher,
          timeoutMs: 5
        },
        {
          model: "gpt-image-2-vip",
          prompt: "基于参考图重绘",
          referenceImages: [
            { signedUrl: "https://signed.example/ref.png", mimeType: "image/png" }
          ],
          suggestedParams: {}
        }
      ).catch((error: unknown) => (error as { code?: string }).code),
      new Promise((resolve) => setTimeout(() => resolve("still-pending"), 80))
    ]);

    expect(outcome).toBe("timeout");
  });

  it("maps non-2xx provider responses to stable errors", async () => {
    let calls = 0;
    const fetcher = async () => {
      calls += 1;
      return new Response(JSON.stringify({ error: { code: "rate_limit" } }), { status: 429 });
    };

    await expect(
      generateImageWithProvider(
        {
          apiKey: "test-key",
          baseUrl: "https://api.example.test/v1",
          geminiBaseUrl: "https://api.example.test/v1beta",
          fetcher
        },
        {
          model: "gpt-image-2-vip",
          prompt: "生成产品图",
          referenceImages: [],
          suggestedParams: {}
        }
      )
    ).rejects.toMatchObject({
      code: "rate_limited"
    });
    // 4xx must not auto-retry.
    expect(calls).toBe(1);
  });

  it("retries once on a 5xx and succeeds", async () => {
    let calls = 0;
    const fetcher = async () => {
      calls += 1;

      if (calls === 1) {
        return new Response("upstream error", { status: 503 });
      }

      return new Response(JSON.stringify({ data: [{ b64_json: "ok" }] }), {
        status: 200,
        headers: { "content-type": "application/json" }
      });
    };

    const result = await generateImageWithProvider(
      {
        apiKey: "test-key",
        baseUrl: "https://api.example.test/v1",
        geminiBaseUrl: "https://api.example.test/v1beta",
        fetcher
      },
      {
        model: "gpt-image-2-vip",
        prompt: "生成产品图",
        referenceImages: [],
        suggestedParams: {}
      }
    );

    expect(result).toMatchObject({ kind: "base64", base64: "ok" });
    expect(calls).toBe(2);
  });

  it("retries once on a network failure and then surfaces provider_error", async () => {
    let calls = 0;
    const fetcher = async () => {
      calls += 1;
      throw new TypeError("network down");
    };

    await expect(
      generateImageWithProvider(
        {
          apiKey: "test-key",
          baseUrl: "https://api.example.test/v1",
          geminiBaseUrl: "https://api.example.test/v1beta",
          fetcher
        },
        {
          model: "gpt-image-2-vip",
          prompt: "生成产品图",
          referenceImages: [],
          suggestedParams: {}
        }
      )
    ).rejects.toMatchObject({ code: "provider_error" });
    expect(calls).toBe(2);
  });
});
