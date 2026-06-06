import { readFileSync } from "fs";
import { describe, expect, it } from "vitest";
import { generateImageWithProvider } from "@/lib/image-provider/provider";

const runSmoke = process.env.RUN_IMAGE_PROVIDER_SMOKE === "1";
const maybeIt = runSmoke ? it : it.skip;

describe("image Provider real model smoke", () => {
  maybeIt(
    "generates one image through the default LaoZhang image model",
    async () => {
      loadEnvFile(".env");
      const apiKey = process.env.LAOZHANG_API_KEY;
      const baseUrl = process.env.LAOZHANG_BASE_URL;
      const geminiBaseUrl = process.env.LAOZHANG_GEMINI_BASE_URL;

      expect(apiKey).toBeTruthy();
      expect(baseUrl).toBeTruthy();
      expect(geminiBaseUrl).toBeTruthy();

      const result = await generateImageWithProvider(
        {
          apiKey: apiKey!,
          baseUrl: baseUrl!,
          geminiBaseUrl: geminiBaseUrl!
        },
        {
          model: "gpt-image-2-vip",
          prompt: "生成一张极简几何图形测试图，纯色背景，单个蓝色圆形",
          referenceImages: [],
          suggestedParams: { size: "1024x1024" }
        }
      );

      expect(["url", "base64"]).toContain(result.kind);
    },
    180_000
  );
});

function loadEnvFile(path: string) {
  for (const line of readFileSync(path, "utf8").split(/\r?\n/)) {
    const trimmed = line.trim();

    if (!trimmed || trimmed.startsWith("#") || !trimmed.includes("=")) {
      continue;
    }

    const [key, ...rest] = trimmed.split("=");
    process.env[key.trim()] ??= rest.join("=").trim().replace(/^["']|["']$/g, "");
  }
}
