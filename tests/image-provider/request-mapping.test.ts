import { describe, expect, it } from "vitest";
import { buildImageProviderRequest } from "@/lib/image-provider/request-mapping";

const refs = [
  { signedUrl: "https://example.com/a.png", mimeType: "image/png" as const },
  { signedUrl: "https://example.com/b.png", mimeType: "image/png" as const }
];

describe("image provider request mapping", () => {
  it("builds whitelisted GPT Image 2 text-to-image requests", () => {
    const request = buildImageProviderRequest({
      model: "gpt-image-2-vip",
      prompt: "生成一张产品图",
      referenceImages: [],
      suggestedParams: {
        size: "bad-size",
        aspectRatio: "16:9",
        imageSize: "4K",
        quality: "hd"
      }
    });

    expect(request).toMatchObject({
      provider: "laozhang",
      endpoint: "images.generations",
      urlPath: "/images/generations"
    });
    expect(request.body).toEqual({
      model: "gpt-image-2-vip",
      prompt: "生成一张产品图",
      size: "2048x2048",
      n: 1,
      stream: false
    });
  });

  it("clips GPT Image 2 references to one image for edits", () => {
    const request = buildImageProviderRequest({
      model: "gpt-image-2-vip",
      prompt: "换背景",
      referenceImages: refs,
      suggestedParams: { size: "1536x1024" }
    });

    expect(request.endpoint).toBe("images.edits");
    expect(request.references).toHaveLength(1);
    expect(request.references[0].signedUrl).toBe("https://example.com/a.png");
    expect(request.body).toMatchObject({
      model: "gpt-image-2-vip",
      prompt: "换背景",
      size: "1536x1024"
    });
  });

  it("builds Gemini native requests with aspect ratio and image size whitelists", () => {
    const request = buildImageProviderRequest({
      model: "gemini-3-pro-image-preview",
      prompt: "生成海报",
      referenceImages: refs,
      suggestedParams: {
        size: "2048x2048",
        aspectRatio: "bad-ratio",
        imageSize: "4K"
      }
    });

    expect(request).toMatchObject({
      provider: "laozhang-gemini-native",
      endpoint: "generateContent",
      urlPath: "/models/gemini-3-pro-image-preview:generateContent"
    });
    expect(request.references).toHaveLength(2);
    expect(request.body).toMatchObject({
      contents: [
        {
          parts: [
            { text: "生成海报" },
            {
              fileData: {
                fileUri: "https://example.com/a.png",
                mimeType: "image/png"
              }
            },
            {
              fileData: {
                fileUri: "https://example.com/b.png",
                mimeType: "image/png"
              }
            }
          ]
        }
      ],
      generationConfig: {
        responseModalities: ["IMAGE"],
        imageConfig: {
          aspectRatio: "1:1",
          imageSize: "4K"
        }
      }
    });
  });
});
