import { describe, expect, it } from "vitest";
import { createConversation } from "@/lib/api/conversations-service";
import { createGenerationTaskScheduler } from "@/lib/api/generation-scheduler";
import { createMessageTurn } from "@/lib/api/message-turn-service";
import { createBlankProject } from "@/lib/api/projects-service";
import { getGenerationTask } from "@/lib/api/tasks-service";
import { InMemoryLovartRepository } from "@/lib/api/test-repository";
import type { GeneratedImageStorage, ImageGenerator } from "@/lib/api/generation-background-service";
import type { TextAgentRunner } from "@/lib/agents/types";

const drawingRunner: TextAgentRunner = async (request) => {
  if (request.agent === "intent") {
    return JSON.stringify({
      intent: "drawing",
      reason: "用户要生成图片",
      assetName: "海报",
      imagePromptDraft: "生成海报"
    });
  }

  if (request.agent === "imagePrompt") {
    return JSON.stringify({
      assetName: "海报",
      prompt: "锁定的生成 prompt",
      negativePrompt: "",
      suggestedParams: { size: "2048x2048" },
      referenceInstructions: ""
    });
  }

  throw new Error(`unexpected agent ${request.agent}`);
};

describe("generation task scheduler", () => {
  it("runs generation tasks inside the provided after callback", async () => {
    const repository = new InMemoryLovartRepository();
    const project = await createBlankProject(repository, "owner-a");
    const conversation = await createConversation(repository, "owner-a", project.id, {});
    const turn = await createMessageTurn(
      repository,
      "owner-a",
      conversation.id,
      {
        text: "生成海报",
        attachmentPaths: [],
        referenceElementIds: [],
        model: "gpt-image-2-vip",
        thinkingMode: false
      },
      { textRunner: drawingRunner }
    );
    const callbacks: Array<() => void | Promise<void>> = [];
    const imageGenerator: ImageGenerator = async () => ({
      kind: "base64",
      base64: "iVBORw0KGgo=",
      mimeType: "image/png",
      raw: {}
    });
    const storage: GeneratedImageStorage = {
      async storeGeneratedImage(input) {
        return {
          storagePath: `${input.ownerId}/${input.projectId}/generated/${input.taskId}.png`,
          mimeType: "image/png",
          width: 320,
          height: 240,
          fileSize: 1024
        };
      }
    };
    const schedule = createGenerationTaskScheduler({
      repository,
      imageGenerator,
      storage,
      after: (callback) => callbacks.push(callback)
    });

    schedule({ ownerId: "owner-a", taskId: turn.task!.id });

    expect(callbacks).toHaveLength(1);
    await callbacks[0]();
    await expect(
      getGenerationTask(repository, "owner-a", turn.task!.id)
    ).resolves.toMatchObject({
      status: "succeeded"
    });
  });
});
