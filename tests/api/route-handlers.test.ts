import { describe, expect, it } from "vitest";
import { InMemoryLovartRepository } from "@/lib/api/test-repository";
import {
  handleBatchDeleteProjects,
  handleBatchRestoreProjects,
  handleCancelGenerationTask,
  handleCreateBlankProject,
  handleCreateCanvasElement,
  handleCreateMessage,
  handleCreateProjectFromMessage,
  handleDeleteCanvasElement,
  handleGetAssetDownload,
  handleGetProjectActiveTask,
  handleGetGenerationTask,
  handleListProjectAssets,
  handleListMessages,
  handleListProjects,
  handlePatchCanvasElement,
  handlePatchProject,
  handleRetryGenerationTask,
  handleSignAttachmentUpload,
  handleWatchGenerationTask
} from "@/lib/api/route-handlers";
import { createConversation } from "@/lib/api/conversations-service";
import { createBlankProject } from "@/lib/api/projects-service";
import type { PlannerAgentRunner, TextAgentRunner } from "@/lib/agents/types";

const ownerId = "owner-a";

describe("API route handlers", () => {
  it("returns project list and create responses with stable JSON payloads", async () => {
    const repository = new InMemoryLovartRepository();

    const createResponse = await handleCreateBlankProject({ repository, ownerId });
    expect(createResponse.status).toBe(201);

    const created = await createResponse.json();
    expect(created.title).toBe("Untitled");

    const listResponse = await handleListProjects(
      { repository, ownerId },
      new Request("http://localhost/api/projects?limit=1")
    );

    expect(listResponse.status).toBe(200);
    await expect(listResponse.json()).resolves.toMatchObject({
      items: [{ id: created.id }],
      nextCursor: null
    });
  });

  it("handles home drawing submissions by creating pending task snapshots", async () => {
    const repository = new InMemoryLovartRepository();
    const scheduledTaskIds: string[] = [];

    const response = await handleCreateProjectFromMessage(
      {
        repository,
        ownerId,
        scheduleGenerationTask: ({ taskId }) => scheduledTaskIds.push(taskId)
      },
      jsonRequest("http://localhost/api/projects/from-message", {
        text: "生成一张活动海报",
        attachmentPaths: [],
        referenceElementIds: [],
        model: "gpt-image-2-vip",
        thinkingMode: false
      })
    );

    expect(response.status).toBe(201);
    const body = await response.json();
    expect(body).toMatchObject({
      project: { owner_id: ownerId },
      conversation: { owner_id: ownerId },
      userMessage: { content: "生成一张活动海报" },
      assistantMessage: { content: "" },
      task: {
        status: "pending",
        model: "gpt-image-2-vip",
        prompt: "生成一张活动海报"
      }
    });
    expect(scheduledTaskIds).toEqual([body.task.id]);
  });

  it("streams progressive project creation events when stream mode is requested", async () => {
    const repository = new InMemoryLovartRepository();
    const scheduledTaskIds: string[] = [];

    const response = await handleCreateProjectFromMessage(
      {
        repository,
        ownerId,
        scheduleGenerationTask: ({ taskId }) => scheduledTaskIds.push(taskId)
      },
      jsonRequest("http://localhost/api/projects/from-message?stream=1", {
        text: "生成一张活动海报",
        attachmentPaths: [],
        referenceElementIds: [],
        model: "gpt-image-2-vip",
        thinkingMode: false
      })
    );

    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toContain("text/event-stream");

    const events = parseSseEvents(await response.text());
    expect(events.map((event) => event.event)).toEqual([
      "turn-created",
      "task-created",
      "done"
    ]);
    expect(events[0].data).toMatchObject({
      project: { owner_id: ownerId },
      conversation: { owner_id: ownerId },
      userMessage: { content: "生成一张活动海报" },
      assistantMessage: { role: "assistant", content: "" }
    });
    expect(events[1].data).toMatchObject({
      task: {
        status: "pending",
        model: "gpt-image-2-vip",
        estimated_seconds: 120
      }
    });
    expect(events[1].data.task).not.toHaveProperty("input_refs");
    expect(JSON.stringify(events)).not.toContain("signedUrl");
    expect(JSON.stringify(events)).not.toContain("base64");
    expect(JSON.stringify(events)).not.toContain("provider_request_id");
    expect(scheduledTaskIds).toEqual([events[1].data.task.id]);
  });

  it("streams normalized errors without leaking internal payloads", async () => {
    const repository = new InMemoryLovartRepository();

    const response = await handleCreateProjectFromMessage(
      {
        repository,
        ownerId
      },
      jsonRequest("http://localhost/api/projects/from-message?stream=1", {
        text: "生成一张活动海报",
        attachmentPaths: [],
        referenceElementIds: [],
        model: "gpt-image-1.5",
        thinkingMode: false
      })
    );

    expect(response.status).toBe(200);
    const events = parseSseEvents(await response.text());
    expect(events.map((event) => event.event)).toEqual(["error", "done"]);
    expect(events[0].data).toEqual({
      code: "model_unavailable",
      message: "当前模型暂不可用，请切换模型后重试",
      status: 400
    });
    expect(JSON.stringify(events)).not.toContain("apiKey");
    expect(JSON.stringify(events)).not.toContain("base64");
  });

  it("streams conversation message text completion events", async () => {
    const repository = new InMemoryLovartRepository();
    const project = await createBlankProject(repository, ownerId);
    const conversation = await createConversation(repository, ownerId, project.id, {});
    const plannerRunner: PlannerAgentRunner = async () => ({
      tool: "reply",
      input: { text: "可以，我先帮你分析风格。", reasonCode: "chat" }
    });

    const response = await handleCreateMessage(
      {
        repository,
        ownerId,
        plannerRunner
      },
      conversation.id,
      jsonRequest(`http://localhost/api/conversations/${conversation.id}/messages?stream=1`, {
        text: "不要出图，先分析风格",
        attachmentPaths: [],
        referenceElementIds: [],
        model: "gpt-image-2-vip",
        thinkingMode: false
      })
    );

    expect(response.status).toBe(200);
    const events = parseSseEvents(await response.text());
    expect(events.map((event) => event.event)).toEqual([
      "turn-created",
      "text-delta",
      "text-delta",
      "text-done",
      "done"
    ]);
    expect(events[2].data).toMatchObject({
      content: "可以，我先帮你分析风格。"
    });
    expect(events[3].data).toMatchObject({
      assistantMessage: {
        content: "可以，我先帮你分析风格。",
        model: null
      }
    });
  });

  it("streams generation task updates until the task reaches a terminal state", async () => {
    const repository = new InMemoryLovartRepository();
    const project = await createBlankProject(repository, ownerId);
    const conversation = await createConversation(repository, ownerId, project.id, {});
    const assistant = await repository.createMessage({
      owner_id: ownerId,
      conversation_id: conversation.id,
      role: "assistant",
      content: "",
      model: null,
      thinking_content: null,
      thinking_seconds: null
    });
    const task = await repository.createGenerationTask({
      owner_id: ownerId,
      project_id: project.id,
      conversation_id: conversation.id,
      message_id: assistant.id,
      status: "pending",
      model: "gpt-image-2-vip",
      thinking_mode: false,
      prompt: "生成海报",
      input_refs: { secret: "internal" },
      provider: "laozhang",
      estimated_seconds: 120
    });

    let taskLookupCount = 0;
    const streamingRepository = Object.create(repository) as InMemoryLovartRepository;
    streamingRepository.findGenerationTaskByOwner = async (lookupOwnerId, lookupTaskId) => {
      taskLookupCount += 1;

      if (taskLookupCount === 2) {
        await repository.updateGenerationTask(ownerId, task.id, {
          status: "running",
          provider_request_id: "provider-secret",
          started_at: new Date().toISOString()
        });
      } else if (taskLookupCount >= 3) {
        await repository.updateGenerationTask(ownerId, task.id, {
          status: "succeeded",
          result_asset_id: "asset-a",
          finished_at: new Date().toISOString()
        });
      }

      return repository.findGenerationTaskByOwner(lookupOwnerId, lookupTaskId);
    };

    const response = await handleWatchGenerationTask(
      { repository: streamingRepository, ownerId },
      task.id,
      new Request(`http://localhost/api/tasks/${task.id}/events`),
      { pollIntervalMs: 1, timeoutMs: 100 }
    );

    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toContain("text/event-stream");

    const events = parseSseEvents(await response.text());
    expect(events.map((event) => event.event)).toEqual([
      "task-updated",
      "task-updated",
      "task-updated",
      "done"
    ]);
    expect(events.slice(0, 3).map((event) => event.data.task.status)).toEqual([
      "pending",
      "running",
      "succeeded"
    ]);
    expect(events[2].data.task).toMatchObject({
      id: task.id,
      result_asset_id: "asset-a"
    });
    expect(JSON.stringify(events)).not.toContain("input_refs");
    expect(JSON.stringify(events)).not.toContain("provider_request_id");
    expect(JSON.stringify(events)).not.toContain("provider-secret");
    expect(JSON.stringify(events)).not.toContain("signedUrl");
    expect(JSON.stringify(events)).not.toContain("base64");
  });

  it("returns Untitled immediately and derives the project title in the background", async () => {
    const repository = new InMemoryLovartRepository();
    const runner: TextAgentRunner = async (request) => {
      if (request.agent === "title") {
        return JSON.stringify({ title: "活动海报方案" });
      }

      throw new Error("use fallback");
    };
    const background: Array<() => void | Promise<void>> = [];

    const response = await handleCreateProjectFromMessage(
      {
        repository,
        ownerId,
        textRunner: runner,
        runInBackground: (callback) => background.push(callback)
      },
      jsonRequest("http://localhost/api/projects/from-message", {
        text: "帮我整理这张活动海报",
        attachmentPaths: [],
        referenceElementIds: [],
        model: "gpt-image-2-vip",
        thinkingMode: false
      })
    );

    const body = await response.json();
    // Placeholder title returned synchronously; derivation scheduled, not awaited.
    expect(body.project.title).toBe("Untitled");
    expect(background).toHaveLength(1);

    await background[0]();

    const stored = await repository.findProjectByOwner(ownerId, body.project.id);
    expect(stored?.title).toBe("活动海报方案");
  });

  it("maps patch, batch delete, batch restore, and message skeleton route payloads", async () => {
    const repository = new InMemoryLovartRepository();
    const scheduledTaskIds: string[] = [];
    const project = await createBlankProject(repository, ownerId);
    const conversation = await createConversation(repository, ownerId, project.id, {});

    const patchResponse = await handlePatchProject(
      { repository, ownerId },
      project.id,
      jsonRequest(`http://localhost/api/projects/${project.id}`, {
        title: "  Launch Board  "
      })
    );

    expect(patchResponse.status).toBe(200);
    await expect(patchResponse.json()).resolves.toMatchObject({
      title: "Launch Board"
    });

    const messageResponse = await handleCreateMessage(
      {
        repository,
        ownerId,
        scheduleGenerationTask: ({ taskId }) => scheduledTaskIds.push(taskId)
      },
      conversation.id,
      jsonRequest(`http://localhost/api/conversations/${conversation.id}/messages`, {
        text: "make it brighter",
        attachmentPaths: [],
        referenceElementIds: [],
        model: "gpt-image-2-vip",
        thinkingMode: true
      })
    );

    expect(messageResponse.status).toBe(201);
    await expect(messageResponse.json()).resolves.toMatchObject({
      userMessage: { content: "make it brighter" },
      assistantMessage: {
        role: "assistant",
        content: "我在，请描述你希望如何处理这张图片。"
      },
      task: null
    });
    expect(scheduledTaskIds).toEqual([]);

    const listMessagesResponse = await handleListMessages(
      { repository, ownerId },
      conversation.id
    );
    await expect(listMessagesResponse.json()).resolves.toHaveLength(2);

    const deleteResponse = await handleBatchDeleteProjects(
      { repository, ownerId },
      jsonRequest("http://localhost/api/projects/batch-delete", {
        ids: [project.id, project.id]
      })
    );

    expect(deleteResponse.status).toBe(200);
    await expect(deleteResponse.json()).resolves.toEqual({
      deletedIds: [project.id]
    });

    const restoreResponse = await handleBatchRestoreProjects(
      { repository, ownerId },
      jsonRequest("http://localhost/api/projects/batch-restore", {
        ids: [project.id, project.id]
      })
    );

    expect(restoreResponse.status).toBe(200);
    await expect(restoreResponse.json()).resolves.toMatchObject({
      restoredIds: [project.id],
      restoredProjects: [
        {
          id: project.id,
          deleted_at: null
        }
      ]
    });
  });

  it("maps upload, generated asset, and canvas element route payloads", async () => {
    const repository = new InMemoryLovartRepository();
    const project = await createBlankProject(repository, ownerId);
    const asset = await repository.createGeneratedAsset({
      owner_id: ownerId,
      project_id: project.id,
      task_id: null,
      name: "Route asset",
      storage_path: `${ownerId}/generated/route-asset.png`,
      mime_type: "image/png",
      width: 640,
      height: 480,
      file_size: 2048
    });

    const uploadResponse = await handleSignAttachmentUpload(
      { repository, ownerId },
      jsonRequest("http://localhost/api/uploads/sign", {
        fileName: "route.png",
        mimeType: "image/png",
        fileSize: 1024
      })
    );
    expect(uploadResponse.status).toBe(201);
    await expect(uploadResponse.json()).resolves.toMatchObject({
      bucket: "attachments",
      expiresIn: 60
    });

    const assetsResponse = await handleListProjectAssets(
      { repository, ownerId },
      project.id
    );
    expect(assetsResponse.status).toBe(200);
    await expect(assetsResponse.json()).resolves.toMatchObject([{ id: asset.id }]);

    const downloadResponse = await handleGetAssetDownload(
      { repository, ownerId },
      asset.id
    );
    expect(downloadResponse.status).toBe(200);
    await expect(downloadResponse.json()).resolves.toMatchObject({
      assetId: asset.id,
      fileName: "Untitled_Route_asset.png"
    });

    const createElementResponse = await handleCreateCanvasElement(
      { repository, ownerId },
      project.id,
      jsonRequest(`http://localhost/api/projects/${project.id}/elements`, {
        assetId: asset.id,
        x: 10,
        y: 20
      })
    );
    expect(createElementResponse.status).toBe(201);
    const element = await createElementResponse.json();
    expect(element).toMatchObject({ asset_id: asset.id, x: 10, y: 20 });

    const patchElementResponse = await handlePatchCanvasElement(
      { repository, ownerId },
      element.id,
      jsonRequest(`http://localhost/api/elements/${element.id}`, {
        width: 320,
        height: 240,
        zIndex: 8
      })
    );
    expect(patchElementResponse.status).toBe(200);
    await expect(patchElementResponse.json()).resolves.toMatchObject({
      width: 320,
      height: 240,
      z_index: 8
    });

    const deleteElementResponse = await handleDeleteCanvasElement(
      { repository, ownerId },
      element.id
    );
    expect(deleteElementResponse.status).toBe(200);
    await expect(deleteElementResponse.json()).resolves.toEqual({
      deletedId: element.id
    });

    await expect(handleListProjectAssets({ repository, ownerId }, project.id).then((r) => r.json())).resolves.toMatchObject([{ id: asset.id }]);
  });

  it("maps generation task polling, cancel, and retry payloads", async () => {
    const repository = new InMemoryLovartRepository();
    const scheduledTaskIds: string[] = [];

    const createResponse = await handleCreateProjectFromMessage(
      { repository, ownerId },
      jsonRequest("http://localhost/api/projects/from-message", {
        text: "生成一张海报",
        attachmentPaths: [],
        referenceElementIds: [],
        model: "gpt-image-2-vip",
        thinkingMode: true
      })
    );
    const created = await createResponse.json();

    const getResponse = await handleGetGenerationTask(
      { repository, ownerId },
      created.task.id
    );
    expect(getResponse.status).toBe(200);
    await expect(getResponse.json()).resolves.toMatchObject({
      id: created.task.id,
      status: "pending"
    });

    const cancelResponse = await handleCancelGenerationTask(
      { repository, ownerId },
      created.task.id
    );
    expect(cancelResponse.status).toBe(200);
    await expect(cancelResponse.json()).resolves.toMatchObject({
      id: created.task.id,
      status: "canceled",
      error_code: "user_canceled"
    });

    const failedTurn = await handleCreateProjectFromMessage(
      { repository, ownerId },
      jsonRequest("http://localhost/api/projects/from-message", {
        text: "生成另一张海报",
        attachmentPaths: [],
        referenceElementIds: [],
        model: "gpt-image-2-vip",
        thinkingMode: false
      })
    ).then((response) => response.json());

    await repository.updateGenerationTask(ownerId, failedTurn.task.id, {
      status: "failed",
      error_code: "provider_error",
      error_message: "Provider failed",
      finished_at: new Date("2026-06-05T10:00:00.000Z").toISOString()
    });

    const retryResponse = await handleRetryGenerationTask(
      {
        repository,
        ownerId,
        scheduleGenerationTask: ({ taskId }) => scheduledTaskIds.push(taskId)
      },
      failedTurn.task.id
    );
    expect(retryResponse.status).toBe(201);
    const retry = await retryResponse.json();
    expect(retry.originalTask.id).toBe(failedTurn.task.id);
    expect(retry.assistantMessage.content).toBe("");
    expect(retry.task).toMatchObject({
      status: "pending",
      model: failedTurn.task.model,
      prompt: failedTurn.task.prompt,
      input_refs: failedTurn.task.input_refs
    });
    expect(scheduledTaskIds).toEqual([retry.task.id]);
  });

  it("returns active project task for project-level lock checks", async () => {
    const repository = new InMemoryLovartRepository();
    const createResponse = await handleCreateProjectFromMessage(
      {
        repository,
        ownerId
      },
      jsonRequest("http://localhost/api/projects/from-message", {
        text: "再生成一张活动海报",
        attachmentPaths: [],
        referenceElementIds: [],
        model: "gpt-image-2-vip",
        thinkingMode: false
      })
    );
    const created = await createResponse.json();

    const activeTaskResponse = await handleGetProjectActiveTask(
      { repository, ownerId },
      created.project.id
    );
    expect(activeTaskResponse.status).toBe(200);
    const activeTask = await activeTaskResponse.json();
    expect(activeTask).toMatchObject({
      id: created.task.id,
      status: "pending"
    });
  });

  it("returns null when no project task is running", async () => {
    const repository = new InMemoryLovartRepository();
    const project = await createBlankProject(repository, ownerId);

    const response = await handleGetProjectActiveTask({ repository, ownerId }, project.id);
    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toBeNull();
  });
});

function jsonRequest(url: string, body: unknown) {
  return new Request(url, {
    method: "POST",
    body: JSON.stringify(body),
    headers: {
      "content-type": "application/json"
    }
  });
}

function parseSseEvents(text: string) {
  return text
    .trim()
    .split(/\n\n+/)
    .filter(Boolean)
    .map((chunk) => {
      const eventLine = chunk
        .split("\n")
        .find((line) => line.startsWith("event: "));
      const dataLine = chunk
        .split("\n")
        .find((line) => line.startsWith("data: "));

      return {
        event: eventLine?.slice("event: ".length),
        data: dataLine ? JSON.parse(dataLine.slice("data: ".length)) : null
      };
    });
}
