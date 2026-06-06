import { readFileSync } from "fs";
import { describe, expect, it } from "vitest";
import { createAiSdkTextAgentRunner } from "@/lib/agents/ai-sdk-runner";
import { parseAgentJson } from "@/lib/agents/fallbacks";
import { buildIntentUserPrompt, INTENT_SYSTEM_PROMPT } from "@/lib/agents/prompts";
import { intentSchema } from "@/lib/agents/schemas";

const runSmoke = process.env.RUN_TEXT_MODEL_SMOKE === "1";
const maybeIt = runSmoke ? it : it.skip;

describe("text Agent real model smoke", () => {
  maybeIt(
    "classifies a simple drawing request through the AI SDK adapter",
    async () => {
      loadEnvFile(".env");
      const runner = createAiSdkTextAgentRunner();

      expect(runner).not.toBeNull();

      const raw = await runner!({
        agent: "intent",
        system: INTENT_SYSTEM_PROMPT,
        user: buildIntentUserPrompt({
          text: "帮我生成一张电商促销海报",
          attachmentPaths: [],
          referenceElementIds: []
        }),
        schema: intentSchema
      });
      const parsed = parseAgentJson(raw, intentSchema);

      expect(parsed.intent).toBe("drawing");
      expect(parsed.imagePromptDraft.length).toBeGreaterThan(0);
    },
    30_000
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
