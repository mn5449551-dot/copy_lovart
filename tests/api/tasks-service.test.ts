import { describe, expect, it } from "vitest";
import { ApiError } from "@/lib/api/errors";
import { createConversation } from "@/lib/api/conversations-service";
import { createMessageTurn } from "@/lib/api/message-turn-service";
import { createBlankProject, deleteProject } from "@/lib/api/projects-service";
import {
  cancelGenerationTask,
  getGenerationTask,
  getProjectActiveTask,
  retryGenerationTask
} from "@/lib/api/tasks-service";
import { InMemoryLovartRepository } from "@/lib/api/test-repository";
import type { PlannerAgentRunner, TextAgentRunner } from "@/lib/agents/types";

// Phase 19 — the Planner is the sole LLM routing path. A drawing turn is driven by
// a planner generate_image tool call producing the locked snapshot prompt.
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
    params: { size: "2048x2048", aspectRatio: "", imageSize: "" },
    primaryReferenceElementId: null,
    reasonCode: "explicit_draw"
  }
});

describe("generation task service", () => {
  it("polls and cancels owned generation tasks", async () => {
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
      { textRunner: drawingRunner, plannerRunner: plannerDrawRunner }
    );

    await expect(
      getGenerationTask(repository, "owner-a", turn.task!.id)
    ).resolves.toMatchObject({ id: turn.task!.id, status: "pending" });
    await expect(getGenerationTask(repository, "owner-b", turn.task!.id)).rejects.toMatchObject({
      code: "not_found",
      status: 404
    });

    const canceled = await cancelGenerationTask(repository, "owner-a", turn.task!.id);

    expect(canceled).toMatchObject({
      id: turn.task!.id,
      status: "canceled",
      error_code: "user_canceled"
    });

    // The empty assistant placeholder must resolve to the canceled copy.
    const messages = await repository.listMessages("owner-a", conversation.id);
    expect(messages.at(-1)?.content).toBe("已取消");
  });

  it("recovers a stuck running task as failed and releases the project lock", async () => {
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
      { textRunner: drawingRunner, plannerRunner: plannerDrawRunner }
    );

    await repository.updateGenerationTask("owner-a", turn.task!.id, {
      status: "running",
      started_at: new Date(Date.now() - 10 * 60 * 1000).toISOString()
    });

    const active = await getProjectActiveTask(repository, "owner-a", project.id);

    expect(active).toBeNull();
    await expect(
      getGenerationTask(repository, "owner-a", turn.task!.id)
    ).resolves.toMatchObject({ status: "failed", error_code: "timeout" });

    const messages = await repository.listMessages("owner-a", conversation.id);
    expect(messages.at(-1)?.content).toBe("生成超时，请重试");
  });

  it("returns a fresh active task without recovering it", async () => {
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
      { textRunner: drawingRunner, plannerRunner: plannerDrawRunner }
    );

    const active = await getProjectActiveTask(repository, "owner-a", project.id);
    expect(active).toMatchObject({ id: turn.task!.id, status: "pending" });
  });

  it("rejects cancel/retry once the parent project is soft-deleted", async () => {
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
      { textRunner: drawingRunner, plannerRunner: plannerDrawRunner }
    );

    await deleteProject(repository, "owner-a", project.id);

    await expect(
      getGenerationTask(repository, "owner-a", turn.task!.id)
    ).rejects.toMatchObject({ code: "not_found", status: 404 });
    await expect(
      cancelGenerationTask(repository, "owner-a", turn.task!.id)
    ).rejects.toMatchObject({ code: "not_found", status: 404 });
    await expect(
      retryGenerationTask(repository, "owner-a", turn.task!.id)
    ).rejects.toMatchObject({ code: "not_found", status: 404 });
  });

  it("does not overwrite a terminal task when cancel loses the status CAS", async () => {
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
      { textRunner: drawingRunner, plannerRunner: plannerDrawRunner }
    );
    const taskId = turn.task!.id;
    const originalUpdate = repository.updateGenerationTask.bind(repository);
    const originalCas = repository.updateGenerationTaskIfStatus.bind(repository);
    let injectedRace = false;

    async function injectTerminalRace() {
      if (injectedRace) {
        return;
      }

      injectedRace = true;
      await originalUpdate("owner-a", taskId, {
        status: "failed",
        error_code: "timeout",
        error_message: "Generation timed out",
        finished_at: "2026-06-05T10:10:00.000Z"
      });
      await repository.updateMessage("owner-a", turn.assistantMessage!.id, {
        content: "生成超时，请重试",
        model: null
      });
    }

    repository.updateGenerationTask = async (owner, id, patch) => {
      if (id === taskId && patch.status === "canceled") {
        await injectTerminalRace();
      }

      return originalUpdate(owner, id, patch);
    };
    repository.updateGenerationTaskIfStatus = async (owner, id, expected, patch) => {
      if (id === taskId && patch.status === "canceled") {
        await injectTerminalRace();
      }

      return originalCas(owner, id, expected, patch);
    };

    const result = await cancelGenerationTask(
      repository,
      "owner-a",
      taskId,
      new Date("2026-06-05T10:11:00.000Z")
    );

    expect(result).toMatchObject({ status: "failed", error_code: "timeout" });
    await expect(
      getGenerationTask(repository, "owner-a", taskId)
    ).resolves.toMatchObject({ status: "failed", error_code: "timeout" });

    const messages = await repository.listMessages("owner-a", conversation.id);
    expect(messages.at(-1)?.content).toBe("生成超时，请重试");
  });

  it("retries failed tasks from the original locked snapshot", async () => {
    const repository = new InMemoryLovartRepository();
    const project = await createBlankProject(repository, "owner-a");
    const conversation = await createConversation(repository, "owner-a", project.id, {});
    const asset = await repository.createGeneratedAsset({
      owner_id: "owner-a",
      project_id: project.id,
      task_id: null,
      name: "Retry reference",
      storage_path: "owner-a/generated/retry-reference.png",
      mime_type: "image/png",
      width: 512,
      height: 512,
      file_size: 2048
    });
    const element = await repository.createCanvasElement({
      owner_id: "owner-a",
      project_id: project.id,
      asset_id: asset.id,
      x: 0,
      y: 0,
      width: 512,
      height: 512,
      z_index: 0
    });
    const turn = await createMessageTurn(
      repository,
      "owner-a",
      conversation.id,
      {
        text: "生成海报",
        attachmentPaths: ["owner-a/attachments/a.png"],
        referenceElementIds: [element.id],
        model: "gpt-image-2-vip",
        thinkingMode: true
      },
      { textRunner: drawingRunner, plannerRunner: plannerDrawRunner }
    );
    await repository.updateGenerationTask("owner-a", turn.task!.id, {
      status: "failed",
      error_code: "provider_error",
      error_message: "first attempt failed",
      finished_at: "2026-06-05T10:00:00.000Z"
    });

    const retry = await retryGenerationTask(repository, "owner-a", turn.task!.id);

    expect(retry.originalTask.id).toBe(turn.task!.id);
    expect(retry.task).toMatchObject({
      status: "pending",
      model: "gpt-image-2-vip",
      thinking_mode: true,
      prompt: "锁定的生成 prompt",
      provider: "laozhang",
      estimated_seconds: 120,
      input_refs: turn.task!.input_refs
    });
    expect(retry.task.id).not.toBe(turn.task!.id);
    expect(retry.assistantMessage).toMatchObject({
      role: "assistant",
      content: ""
    });
    expect(retry.task.message_id).toBe(retry.assistantMessage.id);
  });

  it("resolves the retry assistant placeholder if the retry task loses the active-task race", async () => {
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
      { textRunner: drawingRunner, plannerRunner: plannerDrawRunner }
    );
    await repository.updateGenerationTask("owner-a", turn.task!.id, {
      status: "failed",
      error_code: "provider_error",
      error_message: "first attempt failed",
      finished_at: "2026-06-05T10:00:00.000Z"
    });
    repository.createGenerationTask = async () => {
      throw new ApiError("task_in_progress", "A generation task is already in progress", 409);
    };

    await expect(
      retryGenerationTask(repository, "owner-a", turn.task!.id)
    ).rejects.toMatchObject({ code: "task_in_progress", status: 409 });

    const messages = await repository.listMessages("owner-a", conversation.id);
    expect(messages.at(-1)).toMatchObject({
      role: "assistant",
      content: "当前有生成任务进行中，请稍后再试"
    });
  });
});
