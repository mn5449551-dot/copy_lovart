import { describe, expect, it } from "vitest";
import {
  runChatAgent,
  runImagePromptAgent,
  runIntentAgent,
  runResultAgent,
  runThinkingAgent,
  runTitleAgent
} from "@/lib/agents/runners";
import type { TextAgentRunner } from "@/lib/agents/types";

describe("text Agent runners", () => {
  it("uses model output when structured JSON is valid", async () => {
    const runner: TextAgentRunner = async (request) => {
      if (request.agent === "intent") {
        return JSON.stringify({
          intent: "drawing",
          reason: "valid model result",
          assetName: "海报",
          imagePromptDraft: "生成一张海报"
        });
      }

      throw new Error("unexpected agent");
    };

    await expect(
      runIntentAgent(
        {
          text: "生成海报",
          attachmentPaths: [],
          referenceElementIds: []
        },
        runner
      )
    ).resolves.toMatchObject({
      intent: "drawing",
      reason: "valid model result"
    });
  });

  it("falls back when structured model output is invalid", async () => {
    const runner: TextAgentRunner = async () => "not json";

    await expect(
      runIntentAgent(
        {
          text: "生成海报",
          attachmentPaths: [],
          referenceElementIds: []
        },
        runner
      )
    ).resolves.toMatchObject({
      intent: "drawing",
      reason: "Keyword fallback"
    });
  });

  it("runs thinking, prompt, title, result, and chat Agents with fallback coverage", async () => {
    const runner: TextAgentRunner = async (request) => {
      if (request.agent === "thinking") {
        return JSON.stringify({
          summary: "我会先整理目标。",
          steps: ["识别目标", "整理画面", "给出建议"]
        });
      }

      if (request.agent === "imagePrompt") {
        return JSON.stringify({
          assetName: "主图",
          prompt: "生成一张商业主图",
          negativePrompt: "",
          suggestedParams: {
            size: "2048x2048",
            aspectRatio: "1:1",
            imageSize: "2K"
          },
          referenceInstructions: ""
        });
      }

      if (request.agent === "title") {
        return JSON.stringify({ title: "商业主图" });
      }

      if (request.agent === "result") {
        return JSON.stringify({
          message: "已生成一张商业主图。",
          suggestions: ["换背景", "加留白"]
        });
      }

      if (request.agent === "chat") {
        return "可以，先说说你想要的风格。";
      }

      throw new Error("unknown agent");
    };

    await expect(
      runThinkingAgent({ text: "生成主图", intent: "drawing" }, runner)
    ).resolves.toMatchObject({ steps: ["识别目标", "整理画面", "给出建议"] });

    await expect(
      runImagePromptAgent(
        {
          text: "生成主图",
          selectedImageModel: "gpt-image-2-vip",
          intent: {
            intent: "drawing",
            reason: "test",
            assetName: "主图",
            imagePromptDraft: "生成主图"
          }
        },
        runner
      )
    ).resolves.toMatchObject({ prompt: "生成一张商业主图" });

    await expect(
      runTitleAgent({ target: "project", text: "生成商业主图" }, runner)
    ).resolves.toEqual({ title: "商业主图" });

    await expect(
      runResultAgent(
        {
          userMessage: "生成商业主图",
          generationPrompt: "商业摄影风格",
          selectedImageModel: "gpt-image-2-vip",
          generatedAsset: { name: "主图", width: 1024, height: 1024 }
        },
        runner
      )
    ).resolves.toMatchObject({ message: "已生成一张商业主图。" });

    await expect(
      runChatAgent({ text: "先聊一下", intent: "text" }, runner)
    ).resolves.toBe("可以，先说说你想要的风格。");
  });
});
