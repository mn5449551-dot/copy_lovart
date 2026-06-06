import { describe, expect, it } from "vitest";
import { createConversation } from "@/lib/api/conversations-service";
import { executeGenerationTask } from "@/lib/api/generation-background-service";
import { createMessageTurn } from "@/lib/api/message-turn-service";
import { createBlankProject } from "@/lib/api/projects-service";
import { getGenerationTask } from "@/lib/api/tasks-service";
import { InMemoryLovartRepository } from "@/lib/api/test-repository";
import { ImageProviderError } from "@/lib/image-provider/provider";
import type { PlannerAgentRunner, TextAgentRunner } from "@/lib/agents/types";
import type {
  GeneratedImageStorage,
  ImageGenerator
} from "@/lib/api/generation-background-service";

// Phase 19 — the Planner is the sole LLM routing path. A drawing turn is driven by
// a planner generate_image tool call producing the locked snapshot prompt; the
// textRunner is still used by the Thinking/Result/Title agents.
const drawingRunner: TextAgentRunner = async (request) => {
  if (request.agent === "thinking") {
    return JSON.stringify({
      summary: "我会整理目标，再生成海报。",
      steps: ["确认主体", "补充风格", "生成图片"]
    });
  }

  throw new Error(`unexpected agent ${request.agent}`);
};

const plannerDrawRunner: PlannerAgentRunner = async () => ({
  tool: "generate_image",
  input: {
    prompt: "锁定的生成 prompt",
    assetName: "海报",
    params: { size: "2048x2048", aspectRatio: "1:1", imageSize: "2K" },
    primaryReferenceElementId: null,
    reasonCode: "explicit_draw"
  }
});

describe("generation background service", () => {
  it("executes pending tasks and persists successful generated assets", async () => {
    const repository = new InMemoryLovartRepository();
    const turn = await createDrawingTask(repository);
    const seenInputs: unknown[] = [];
    const imageGenerator: ImageGenerator = async (input) => {
      seenInputs.push(input);
      return {
        kind: "base64",
        base64: "iVBORw0KGgo=",
        mimeType: "image/png",
        raw: { id: "provider-request-1" }
      };
    };

    const result = await executeGenerationTask(repository, "owner-a", turn.task!.id, {
      imageGenerator,
      storage: successfulStorage()
    });

    expect(result.status).toBe("succeeded");
    expect(seenInputs).toMatchObject([
      {
        model: "gpt-image-2-vip",
        prompt: "锁定的生成 prompt",
        suggestedParams: {
          size: "2048x2048",
          aspectRatio: "1:1",
          imageSize: "2K"
        }
      }
    ]);

    const task = await getGenerationTask(repository, "owner-a", turn.task!.id);
    expect(task).toMatchObject({
      status: "succeeded",
      provider_request_id: "provider-request-1",
      error_code: null,
      error_message: null
    });
    expect(task.result_asset_id).toBeTruthy();

    await expect(
      repository.listGeneratedAssets("owner-a", task.project_id)
    ).resolves.toMatchObject([
      {
        id: task.result_asset_id,
        task_id: task.id,
        name: "海报",
        mime_type: "image/png",
        width: 640,
        height: 480
      }
    ]);
    await expect(
      repository.listCanvasElements("owner-a", task.project_id)
    ).resolves.toMatchObject([
      {
        asset_id: task.result_asset_id,
        x: -320,
        y: -240,
        width: 640,
        height: 480,
        z_index: 0
      }
    ]);

    const messages = await repository.listMessages("owner-a", task.conversation_id);
    expect(messages.at(-1)).toMatchObject({
      id: turn.assistantMessage!.id,
      role: "assistant",
      model: "gpt-image-2-vip",
      // No textRunner passed here, so the Result Agent fallback说明 + 建议 is composed.
      content:
        "已生成完成，可继续描述想调整的方向。\n\n你可以继续：\n· 调整背景\n· 改变风格\n· 继续细化"
    });

    await expect(
      repository.findProjectByOwner("owner-a", task.project_id)
    ).resolves.toMatchObject({
      cover_asset_id: task.result_asset_id
    });
  });

  it("marks running tasks failed when the image provider fails", async () => {
    const repository = new InMemoryLovartRepository();
    const turn = await createDrawingTask(repository);

    const result = await executeGenerationTask(repository, "owner-a", turn.task!.id, {
      imageGenerator: async () => {
        throw new ImageProviderError("provider_error", "Image provider request failed", true);
      },
      storage: successfulStorage()
    });

    expect(result.status).toBe("failed");
    await expect(
      getGenerationTask(repository, "owner-a", turn.task!.id)
    ).resolves.toMatchObject({
      status: "failed",
      error_code: "provider_error",
      error_message: "Image provider request failed",
      result_asset_id: null
    });
    await expect(
      repository.listGeneratedAssets("owner-a", turn.task!.project_id)
    ).resolves.toHaveLength(0);
  });

  it("writes Result Agent说明 + 建议 into the success message when a runner is available", async () => {
    const repository = new InMemoryLovartRepository();
    const turn = await createDrawingTask(repository);
    const resultRunner: TextAgentRunner = async (request) => {
      if (request.agent === "result") {
        return JSON.stringify({
          message: "已生成一张高级电商主图，主体居中、背景留白充足。",
          suggestions: ["调整背景颜色", "增加促销文字"]
        });
      }

      throw new Error(`unexpected agent ${request.agent}`);
    };

    await executeGenerationTask(repository, "owner-a", turn.task!.id, {
      imageGenerator: async () => ({
        kind: "base64",
        base64: "iVBORw0KGgo=",
        mimeType: "image/png",
        raw: { id: "provider-request-1" }
      }),
      storage: successfulStorage(),
      textRunner: resultRunner
    });

    const task = await getGenerationTask(repository, "owner-a", turn.task!.id);
    const messages = await repository.listMessages("owner-a", task.conversation_id);
    expect(messages.at(-1)?.content).toBe(
      "已生成一张高级电商主图，主体居中、背景留白充足。\n\n你可以继续：\n· 调整背景颜色\n· 增加促销文字"
    );
  });

  it("writes the assistant success message before committing succeeded", async () => {
    const repository = new InMemoryLovartRepository();
    const turn = await createDrawingTask(repository);
    const taskId = turn.task!.id;
    const originalCas = repository.updateGenerationTaskIfStatus.bind(repository);
    let contentBeforeSucceededCas: string | undefined;

    repository.updateGenerationTaskIfStatus = async (owner, id, expected, patch) => {
      if (id === taskId && patch.status === "succeeded") {
        const messages = await repository.listMessages(owner, turn.task!.conversation_id);
        contentBeforeSucceededCas = messages.find(
          (message) => message.id === turn.assistantMessage!.id
        )?.content;
      }

      return originalCas(owner, id, expected, patch);
    };

    const result = await executeGenerationTask(repository, "owner-a", taskId, {
      imageGenerator: async () => ({
        kind: "base64",
        base64: "iVBORw0KGgo=",
        mimeType: "image/png",
        raw: {}
      }),
      storage: successfulStorage()
    });

    expect(result.status).toBe("succeeded");
    expect(contentBeforeSucceededCas).toContain("已生成完成，可继续描述想调整的方向。");
  });

  it("resolves attachments + references, clips to the model limit, and notes ignored refs", async () => {
    const repository = new InMemoryLovartRepository();
    const project = await createBlankProject(repository, "owner-a");
    const conversation = await createConversation(repository, "owner-a", project.id, {});
    const asset = await repository.createGeneratedAsset({
      owner_id: "owner-a",
      project_id: project.id,
      task_id: null,
      name: "参考图",
      storage_path: "owner-a/proj/generated/ref.png",
      mime_type: "image/png",
      width: 100,
      height: 100,
      file_size: 10
    });
    const element = await repository.createCanvasElement({
      owner_id: "owner-a",
      project_id: project.id,
      asset_id: asset.id,
      x: 0,
      y: 0,
      width: 100,
      height: 100,
      z_index: 0
    });
    const turn = await createMessageTurn(
      repository,
      "owner-a",
      conversation.id,
      {
        text: "基于参考图重绘",
        attachmentPaths: ["owner-a/attachments/a.png"],
        referenceElementIds: [element.id],
        model: "gpt-image-2-vip",
        thinkingMode: false
      },
      { textRunner: drawingRunner, plannerRunner: plannerDrawRunner }
    );
    const seen: Array<{ referenceImages: unknown[] }> = [];

    await executeGenerationTask(repository, "owner-a", turn.task!.id, {
      imageGenerator: async (input) => {
        seen.push({ referenceImages: input.referenceImages });
        return {
          kind: "base64",
          base64: "iVBORw0KGgo=",
          mimeType: "image/png",
          raw: {}
        };
      },
      storage: successfulStorage()
    });

    // gpt-image-2-vip referenceImageLimit = 1, attachments come first.
    expect(seen[0].referenceImages).toEqual([
      { signedUrl: "memory://attachments/owner-a/attachments/a.png", mimeType: "image/png" }
    ]);

    const task = await getGenerationTask(repository, "owner-a", turn.task!.id);
    const messages = await repository.listMessages("owner-a", task.conversation_id);
    expect(messages.at(-1)?.content).toContain(
      "注：当前模型最多使用 1 张参考图，已忽略其余 1 张。"
    );
  });

  it("keeps a reference image even if the element is deleted before generation", async () => {
    const repository = new InMemoryLovartRepository();
    const project = await createBlankProject(repository, "owner-a");
    const conversation = await createConversation(repository, "owner-a", project.id, {});
    const asset = await repository.createGeneratedAsset({
      owner_id: "owner-a",
      project_id: project.id,
      task_id: null,
      name: "参考图",
      storage_path: "owner-a/proj/generated/ref.png",
      mime_type: "image/png",
      width: 100,
      height: 100,
      file_size: 10
    });
    const element = await repository.createCanvasElement({
      owner_id: "owner-a",
      project_id: project.id,
      asset_id: asset.id,
      x: 0,
      y: 0,
      width: 100,
      height: 100,
      z_index: 0
    });
    const turn = await createMessageTurn(
      repository,
      "owner-a",
      conversation.id,
      {
        text: "基于参考图重绘",
        attachmentPaths: [],
        referenceElementIds: [element.id],
        model: "gpt-image-2-vip",
        thinkingMode: false
      },
      { textRunner: drawingRunner, plannerRunner: plannerDrawRunner }
    );

    // Delete the referenced element AFTER submitting (asset snapshot must survive).
    await repository.deleteCanvasElement("owner-a", element.id);

    const seen: Array<{ referenceImages: unknown[] }> = [];
    await executeGenerationTask(repository, "owner-a", turn.task!.id, {
      imageGenerator: async (input) => {
        seen.push({ referenceImages: input.referenceImages });
        return { kind: "base64", base64: "iVBORw0KGgo=", mimeType: "image/png", raw: {} };
      },
      storage: successfulStorage()
    });

    expect(seen[0].referenceImages).toEqual([
      { signedUrl: "memory://generated/owner-a/proj/generated/ref.png", mimeType: "image/png" }
    ]);
  });

  it("maps known provider error codes to the PRD failure copy", async () => {
    const repository = new InMemoryLovartRepository();
    const turn = await createDrawingTask(repository);

    await executeGenerationTask(repository, "owner-a", turn.task!.id, {
      imageGenerator: async () => {
        throw new ImageProviderError("rate_limited", "rate limited", false);
      },
      storage: successfulStorage()
    });

    const task = await getGenerationTask(repository, "owner-a", turn.task!.id);
    const messages = await repository.listMessages("owner-a", task.conversation_id);
    expect(messages.at(-1)?.content).toBe("请求过多，请稍后重试");
  });

  it("removes the asset + element when canceled after they were created", async () => {
    const repository = new InMemoryLovartRepository();
    const turn = await createDrawingTask(repository);
    const taskId = turn.task!.id;
    const projectId = turn.task!.project_id;
    const originalCreateElement = repository.createCanvasElement.bind(repository);

    // Simulate a cancel landing in the window between element creation and the
    // final running -> succeeded CAS.
    repository.createCanvasElement = async (input) => {
      await repository.updateGenerationTask("owner-a", taskId, {
        status: "canceled",
        error_code: "user_canceled",
        error_message: "Generation was canceled by the user",
        finished_at: "2026-06-05T10:02:00.000Z"
      });
      return originalCreateElement(input);
    };

    const result = await executeGenerationTask(repository, "owner-a", taskId, {
      imageGenerator: async () => ({
        kind: "base64",
        base64: "iVBORw0KGgo=",
        mimeType: "image/png",
        raw: {}
      }),
      storage: successfulStorage()
    });

    expect(result.status).toBe("ignored");
    await expect(
      getGenerationTask(repository, "owner-a", taskId)
    ).resolves.toMatchObject({ status: "canceled", result_asset_id: null });
    await expect(
      repository.listGeneratedAssets("owner-a", projectId)
    ).resolves.toHaveLength(0);
    await expect(
      repository.listCanvasElements("owner-a", projectId)
    ).resolves.toHaveLength(0);
  });

  it("removes stored bytes when a task is canceled after storage upload", async () => {
    const repository = new InMemoryLovartRepository();
    const turn = await createDrawingTask(repository);
    const taskId = turn.task!.id;
    const storage = trackableStorage(async () => {
      await repository.updateGenerationTask("owner-a", taskId, {
        status: "canceled",
        error_code: "user_canceled",
        error_message: "Generation was canceled by the user",
        finished_at: "2026-06-05T10:02:00.000Z"
      });
    });

    const result = await executeGenerationTask(repository, "owner-a", taskId, {
      imageGenerator: async () => ({
        kind: "base64",
        base64: "iVBORw0KGgo=",
        mimeType: "image/png",
        raw: {}
      }),
      storage
    });

    expect(result.status).toBe("ignored");
    expect(storage.deletedPaths).toEqual([
      `${turn.task!.owner_id}/${turn.task!.project_id}/generated/${taskId}.png`
    ]);
    await expect(
      repository.listGeneratedAssets("owner-a", turn.task!.project_id)
    ).resolves.toHaveLength(0);
  });

  it("compensates asset, element, and storage when post-persistence work fails", async () => {
    const repository = new InMemoryLovartRepository();
    const turn = await createDrawingTask(repository);
    const originalUpdateMessage = repository.updateMessage.bind(repository);
    let failResultMessage = false;

    repository.updateMessage = async (owner, messageId, patch) => {
      if (failResultMessage && messageId === turn.assistantMessage!.id && patch.model) {
        throw new Error("message update failed");
      }

      return originalUpdateMessage(owner, messageId, patch);
    };
    const storage = trackableStorage();
    failResultMessage = true;

    const result = await executeGenerationTask(repository, "owner-a", turn.task!.id, {
      imageGenerator: async () => ({
        kind: "base64",
        base64: "iVBORw0KGgo=",
        mimeType: "image/png",
        raw: {}
      }),
      storage
    });

    expect(result.status).toBe("failed");
    expect(storage.deletedPaths).toEqual([
      `${turn.task!.owner_id}/${turn.task!.project_id}/generated/${turn.task!.id}.png`
    ]);
    await expect(
      repository.listGeneratedAssets("owner-a", turn.task!.project_id)
    ).resolves.toHaveLength(0);
    await expect(
      repository.listCanvasElements("owner-a", turn.task!.project_id)
    ).resolves.toHaveLength(0);
  });

  it("labels the bubble with the timeout copy when finalize loses the CAS to a timeout", async () => {
    const repository = new InMemoryLovartRepository();
    const turn = await createDrawingTask(repository);
    const taskId = turn.task!.id;
    const projectId = turn.task!.project_id;
    const originalCas = repository.updateGenerationTaskIfStatus.bind(repository);

    // Flip the task to failed/timeout exactly at the running -> succeeded CAS, so
    // the CAS loses and we land in the compensation path. It must NOT label the
    // bubble "已取消" — the task really timed out.
    repository.updateGenerationTaskIfStatus = async (owner, id, expected, patch) => {
      if (id === taskId && patch.status === "succeeded") {
        await repository.updateGenerationTask("owner-a", taskId, {
          status: "failed",
          error_code: "timeout",
          error_message: "Generation timed out",
          finished_at: "2026-06-05T10:10:00.000Z"
        });
      }
      return originalCas(owner, id, expected, patch);
    };

    const result = await executeGenerationTask(repository, "owner-a", taskId, {
      imageGenerator: async () => ({
        kind: "base64",
        base64: "iVBORw0KGgo=",
        mimeType: "image/png",
        raw: {}
      }),
      storage: successfulStorage()
    });

    expect(result.status).toBe("ignored");
    await expect(
      getGenerationTask(repository, "owner-a", taskId)
    ).resolves.toMatchObject({ status: "failed", error_code: "timeout" });

    const messages = await repository.listMessages("owner-a", turn.task!.conversation_id);
    expect(messages.at(-1)?.content).toBe("生成超时，请重试");

    await expect(
      repository.listGeneratedAssets("owner-a", projectId)
    ).resolves.toHaveLength(0);
    await expect(
      repository.listCanvasElements("owner-a", projectId)
    ).resolves.toHaveLength(0);
  });

  it("ignores late provider results after a task is canceled", async () => {
    const repository = new InMemoryLovartRepository();
    const turn = await createDrawingTask(repository);

    const result = await executeGenerationTask(repository, "owner-a", turn.task!.id, {
      imageGenerator: async () => {
        await repository.updateGenerationTask("owner-a", turn.task!.id, {
          status: "canceled",
          error_code: "user_canceled",
          error_message: "Generation was canceled by the user",
          finished_at: "2026-06-05T10:02:00.000Z"
        });

        return {
          kind: "base64",
          base64: "iVBORw0KGgo=",
          mimeType: "image/png",
          raw: { id: "late-provider-request" }
        };
      },
      storage: successfulStorage()
    });

    expect(result.status).toBe("ignored");
    await expect(
      getGenerationTask(repository, "owner-a", turn.task!.id)
    ).resolves.toMatchObject({
      status: "canceled",
      result_asset_id: null
    });
    await expect(
      repository.listGeneratedAssets("owner-a", turn.task!.project_id)
    ).resolves.toHaveLength(0);
    await expect(
      repository.listCanvasElements("owner-a", turn.task!.project_id)
    ).resolves.toHaveLength(0);
  });
});

async function createDrawingTask(repository: InMemoryLovartRepository) {
  const project = await createBlankProject(repository, "owner-a");
  const conversation = await createConversation(repository, "owner-a", project.id, {});

  return createMessageTurn(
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
    { textRunner: drawingRunner, plannerRunner: plannerDrawRunner }
  );
}

function successfulStorage(): GeneratedImageStorage {
  return {
    async storeGeneratedImage(input) {
      return {
        storagePath: `${input.ownerId}/${input.projectId}/generated/${input.taskId}.png`,
        mimeType: "image/png",
        width: 640,
        height: 480,
        fileSize: 2048
      };
    }
  };
}

function trackableStorage(
  afterStore?: () => Promise<void>
): GeneratedImageStorage & {
  deletedPaths: string[];
  deleteGeneratedImage(path: string): Promise<void>;
} {
  const deletedPaths: string[] = [];

  return {
    deletedPaths,
    async storeGeneratedImage(input) {
      const stored = {
        storagePath: `${input.ownerId}/${input.projectId}/generated/${input.taskId}.png`,
        mimeType: "image/png" as const,
        width: 640,
        height: 480,
        fileSize: 2048
      };

      await afterStore?.();
      return stored;
    },
    async deleteGeneratedImage(path) {
      deletedPaths.push(path);
    }
  };
}
