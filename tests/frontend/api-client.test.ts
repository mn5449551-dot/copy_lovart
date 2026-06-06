import { describe, expect, it } from "vitest";
import {
  ApiClientError,
  batchRestoreProjects,
  cancelTask,
  createCanvasElement,
  createBlankProject,
  createMessage,
  createMessageStream,
  createProjectFromMessage,
  createProjectFromMessageStream,
  deleteCanvasElement,
  deleteProject,
  getAssetDownload,
  getProjectActiveTask,
  getProject,
  getTask,
  listProjectAssets,
  listProjects,
  listRecentProjects,
  patchCanvasElement,
  renameProject,
  restoreProject,
  retryTask,
  signAttachmentUpload,
  updateProjectBackground,
  uploadAttachmentFile,
  watchTaskStream
} from "@/lib/frontend/api-client";

describe("frontend API client", () => {
  it("maps project, message, task, and upload requests to backend routes", async () => {
    const calls: Array<{ url: string; init: RequestInit | undefined }> = [];
    const fetcher = async (url: string | URL | Request, init?: RequestInit) => {
      calls.push({ url: String(url), init });
      return new Response(JSON.stringify(responseFor(String(url), init)), {
        status: statusFor(String(url), init),
        headers: { "content-type": "application/json" }
      });
    };

    await expect(listRecentProjects(fetcher)).resolves.toEqual({
      items: [{ id: "project-a" }],
      nextCursor: null
    });
    await expect(listProjects({ limit: 2, cursor: "cursor-a" }, fetcher)).resolves.toEqual({
      items: [{ id: "project-b" }],
      nextCursor: null
    });
    await expect(createBlankProject(fetcher)).resolves.toMatchObject({
      id: "project-new"
    });
    await expect(
      createProjectFromMessage(
        {
          text: "生成海报",
          attachmentPaths: ["owner-a/attachments/a.png"],
          referenceElementIds: [],
          model: "gpt-image-2-vip",
          thinkingMode: true
        },
        fetcher
      )
    ).resolves.toMatchObject({ project: { id: "project-from-message" } });
    await expect(getProject("project-a", fetcher)).resolves.toMatchObject({
      project: { id: "project-a" }
    });
    await expect(renameProject("project-a", "New title", fetcher)).resolves.toMatchObject({
      title: "New title"
    });
    await expect(updateProjectBackground("project-a", "#ffffff", fetcher)).resolves.toMatchObject({
      canvas_background: "#ffffff"
    });
    await expect(deleteProject("project-a", fetcher)).resolves.toMatchObject({
      restoreExpiresAt: "2026-06-05T10:00:05.000Z"
    });
    await expect(restoreProject("project-a", fetcher)).resolves.toMatchObject({
      deleted_at: null
    });
    await expect(
      createMessage(
        "conversation-a",
        {
          text: "继续聊天",
          attachmentPaths: [],
          referenceElementIds: [],
          model: "gpt-image-2-vip",
          thinkingMode: false
        },
        fetcher
      )
    ).resolves.toMatchObject({ userMessage: { content: "继续聊天" } });
    await expect(getTask("task-a", fetcher)).resolves.toMatchObject({
      id: "task-a"
    });
    await expect(cancelTask("task-a", fetcher)).resolves.toMatchObject({
      status: "canceled"
    });
    await expect(retryTask("task-a", fetcher)).resolves.toMatchObject({
      task: { status: "pending" }
    });
    await expect(
      signAttachmentUpload(
        {
          fileName: "brief.png",
          mimeType: "image/png",
          fileSize: 1024
        },
        fetcher
      )
    ).resolves.toMatchObject({ bucket: "attachments" });
    await expect(getAssetDownload("asset-a", fetcher)).resolves.toMatchObject({
      assetId: "asset-a",
      signedUrl: "https://storage.example/generated.png"
    });
    await expect(listProjectAssets("project-a", fetcher)).resolves.toEqual([
      { id: "asset-a" }
    ]);
    await expect(
      createCanvasElement(
        "project-a",
        { assetId: "asset-a", x: 10, y: 20, width: 300, height: 200, zIndex: 2 },
        fetcher
      )
    ).resolves.toMatchObject({ id: "element-a", asset_id: "asset-a" });
    await expect(getProjectActiveTask("project-a", fetcher)).resolves.toBeNull();
    await expect(
      patchCanvasElement(
        "element-a",
        { x: 15, y: 25, width: 320, height: 210, zIndex: 3 },
        fetcher
      )
    ).resolves.toMatchObject({ id: "element-a", x: 15 });
    await expect(deleteCanvasElement("element-a", fetcher)).resolves.toEqual({
      deletedId: "element-a"
    });

    expect(calls.map((call) => [call.url, call.init?.method ?? "GET"])).toEqual([
      ["/api/projects/recent", "GET"],
      ["/api/projects?limit=2&cursor=cursor-a", "GET"],
      ["/api/projects", "POST"],
      ["/api/projects/from-message", "POST"],
      ["/api/projects/project-a", "GET"],
      ["/api/projects/project-a", "PATCH"],
      ["/api/projects/project-a", "PATCH"],
      ["/api/projects/project-a", "DELETE"],
      ["/api/projects/project-a/restore", "POST"],
      ["/api/conversations/conversation-a/messages", "POST"],
      ["/api/tasks/task-a", "GET"],
      ["/api/tasks/task-a/cancel", "POST"],
      ["/api/tasks/task-a/retry", "POST"],
      ["/api/uploads/sign", "POST"],
      ["/api/assets/asset-a/download", "GET"],
      ["/api/projects/project-a/assets", "GET"],
      ["/api/projects/project-a/elements", "POST"],
      ["/api/projects/project-a/tasks", "GET"],
      ["/api/elements/element-a", "PATCH"],
      ["/api/elements/element-a", "DELETE"]
    ]);
  });

  it("streams message turn events from the stream transport", async () => {
    const calls: Array<{ url: string; init: RequestInit | undefined }> = [];
    const events: string[] = [];
    const userMessage = {
      id: "message-user",
      role: "user",
      content: "生成海报"
    };
    const assistantMessage = {
      id: "message-assistant",
      role: "assistant",
      content: ""
    };
    const task = {
      id: "task-stream",
      message_id: "message-assistant",
      status: "pending",
      model: "gpt-image-2-vip",
      estimated_seconds: 120
    };
    const fetcher = async (url: string | URL | Request, init?: RequestInit) => {
      calls.push({ url: String(url), init });
      return new Response(
        [
          `event: turn-created\ndata: ${JSON.stringify({ userMessage, assistantMessage })}\n\n`,
          "event: thinking-started\ndata: {}\n\n",
          `event: thinking-delta\ndata: ${JSON.stringify({
            thinkingContent: { summary: "明确电商海报方向", steps: [] }
          })}\n\n`,
          `event: thinking-done\ndata: ${JSON.stringify({
            thinkingContent: { summary: "明确电商海报方向", steps: ["构图", "生成"] },
            thinkingSeconds: 2
          })}\n\n`,
          `event: task-created\ndata: ${JSON.stringify({ task })}\n\n`,
          "event: done\ndata: {}\n\n"
        ].join(""),
        { status: 200, headers: { "content-type": "text/event-stream" } }
      );
    };

    await expect(
      createMessageStream(
        "conversation-a",
        {
          text: "生成海报",
          attachmentPaths: [],
          referenceElementIds: [],
          model: "gpt-image-2-vip",
          thinkingMode: true
        },
        {
          onEvent: (event) => events.push(event.type)
        },
        fetcher
      )
    ).resolves.toMatchObject({
      userMessage,
      assistantMessage: {
        ...assistantMessage,
        thinking_seconds: 2
      },
      task
    });

    expect(calls.map((call) => [call.url, call.init?.method])).toEqual([
      ["/api/conversations/conversation-a/messages?stream=1", "POST"]
    ]);
    expect(events).toEqual([
      "turn-created",
      "thinking-started",
      "thinking-delta",
      "thinking-done",
      "task-created",
      "done"
    ]);
  });

  it("merges accumulated text deltas into the streamed assistant message", async () => {
    const userMessage = {
      id: "message-user",
      role: "user",
      content: "先分析"
    };
    const assistantMessage = {
      id: "message-assistant",
      role: "assistant",
      content: ""
    };
    const fetcher = async () =>
      new Response(
        [
          `event: turn-created\ndata: ${JSON.stringify({ userMessage, assistantMessage })}\n\n`,
          `event: text-delta\ndata: ${JSON.stringify({ content: "可以，" })}\n\n`,
          `event: text-delta\ndata: ${JSON.stringify({ content: "可以，我先分析。" })}\n\n`,
          `event: text-done\ndata: ${JSON.stringify({
            assistantMessage: {
              ...assistantMessage,
              content: "可以，我先分析。"
            }
          })}\n\n`,
          "event: done\ndata: {}\n\n"
        ].join(""),
        { status: 200, headers: { "content-type": "text/event-stream" } }
      );

    await expect(
      createMessageStream(
        "conversation-a",
        {
          text: "先分析",
          attachmentPaths: [],
          referenceElementIds: [],
          model: "gpt-image-2-vip",
          thinkingMode: false
        },
        undefined,
        fetcher
      )
    ).resolves.toMatchObject({
      assistantMessage: {
        content: "可以，我先分析。"
      }
    });
  });

  it("uses the stream error status from SSE error events", async () => {
    const fetcher = async () =>
      new Response(
        [
          `event: error\ndata: ${JSON.stringify({
            code: "task_in_progress",
            message: "当前有生成任务进行中",
            status: 409
          })}\n\n`,
          "event: done\ndata: {}\n\n"
        ].join(""),
        { status: 200, headers: { "content-type": "text/event-stream" } }
      );

    await expect(
      createMessageStream(
        "conversation-a",
        {
          text: "生成海报",
          attachmentPaths: [],
          referenceElementIds: [],
          model: "gpt-image-2-vip",
          thinkingMode: false
        },
        undefined,
        fetcher
      )
    ).rejects.toMatchObject({
      code: "task_in_progress",
      status: 409
    });
  });

  it("watches generation task updates from the task stream", async () => {
    const events: string[] = [];
    const task = {
      id: "task-stream",
      project_id: "project-stream",
      conversation_id: "conversation-stream",
      message_id: "message-assistant",
      status: "pending",
      model: "gpt-image-2-vip",
      estimated_seconds: 120
    };
    const fetcher = async (url: string | URL | Request, init?: RequestInit) => {
      expect([String(url), init?.method]).toEqual([
        "/api/tasks/task-stream/events",
        "GET"
      ]);
      return new Response(
        [
          `event: task-updated\ndata: ${JSON.stringify({ task })}\n\n`,
          `event: task-updated\ndata: ${JSON.stringify({
            task: { ...task, status: "succeeded", result_asset_id: "asset-a" }
          })}\n\n`,
          "event: done\ndata: {}\n\n"
        ].join(""),
        { status: 200, headers: { "content-type": "text/event-stream" } }
      );
    };

    await expect(
      watchTaskStream(
        "task-stream",
        {
          onEvent: (event) => events.push(event.type)
        },
        fetcher
      )
    ).resolves.toMatchObject({
      status: "succeeded",
      result_asset_id: "asset-a"
    });
    expect(events).toEqual(["task-updated", "task-updated", "done"]);
  });

  it("streams project creation events with the project payload available on turn-created", async () => {
    const calls: Array<{ url: string; init: RequestInit | undefined }> = [];
    const events: Array<{
      type: string;
      projectId?: string;
      conversationId?: string;
      userMessageId?: string;
      assistantMessageId?: string;
    }> = [];
    const project = {
      id: "project-stream",
      owner_id: "owner-a",
      title: "Untitled"
    };
    const conversation = {
      id: "conversation-stream",
      owner_id: "owner-a",
      project_id: "project-stream"
    };
    const userMessage = {
      id: "message-user",
      conversation_id: "conversation-stream",
      role: "user",
      content: "生成海报"
    };
    const assistantMessage = {
      id: "message-assistant",
      conversation_id: "conversation-stream",
      role: "assistant",
      content: ""
    };
    const task = {
      id: "task-stream",
      project_id: "project-stream",
      conversation_id: "conversation-stream",
      message_id: "message-assistant",
      status: "pending",
      model: "gpt-image-2-vip",
      estimated_seconds: 120
    };
    const fetcher = async (url: string | URL | Request, init?: RequestInit) => {
      calls.push({ url: String(url), init });
      return new Response(
        [
          `event: turn-created\ndata: ${JSON.stringify({
            project,
            conversation,
            userMessage,
            assistantMessage
          })}\n\n`,
          `event: task-created\ndata: ${JSON.stringify({ task })}\n\n`,
          "event: done\ndata: {}\n\n"
        ].join(""),
        { status: 200, headers: { "content-type": "text/event-stream" } }
      );
    };

    await expect(
      createProjectFromMessageStream(
        {
          text: "生成海报",
          attachmentPaths: [],
          referenceElementIds: [],
          model: "gpt-image-2-vip",
          thinkingMode: false
        },
        {
          onEvent: (event) =>
            events.push({
              type: event.type,
              projectId: event.project?.id,
              conversationId: event.conversation?.id,
              userMessageId: event.userMessage?.id,
              assistantMessageId: event.assistantMessage?.id
            })
        },
        fetcher
      )
    ).resolves.toMatchObject({
      project,
      conversation,
      userMessage,
      assistantMessage,
      task
    });

    expect(calls.map((call) => [call.url, call.init?.method])).toEqual([
      ["/api/projects/from-message?stream=1", "POST"]
    ]);
    expect(events[0]).toEqual({
      type: "turn-created",
      projectId: "project-stream",
      conversationId: "conversation-stream",
      userMessageId: "message-user",
      assistantMessageId: "message-assistant"
    });
  });

  it("falls back to the JSON message turn response when stream is unavailable", async () => {
    const fetcher = async () =>
      new Response(
        JSON.stringify({
          userMessage: { id: "message-user", role: "user", content: "继续聊天" },
          assistantMessage: {
            id: "message-assistant",
            role: "assistant",
            content: "可以，我来帮你梳理。"
          },
          task: null
        }),
        { status: 201, headers: { "content-type": "application/json" } }
      );

    await expect(
      createMessageStream(
        "conversation-a",
        {
          text: "继续聊天",
          attachmentPaths: [],
          referenceElementIds: [],
          model: "gpt-image-2-vip",
          thinkingMode: false
        },
        undefined,
        fetcher
      )
    ).resolves.toMatchObject({
      userMessage: { content: "继续聊天" },
      assistantMessage: { content: "可以，我来帮你梳理。" },
      task: null
    });
  });

  it("throws stable client errors from backend error payloads", async () => {
    const fetcher = async () =>
      new Response(
        JSON.stringify({
          error: {
            code: "task_in_progress",
            message: "A generation task is already in progress"
          }
        }),
        { status: 409, headers: { "content-type": "application/json" } }
      );

    await expect(createBlankProject(fetcher)).rejects.toEqual(
      new ApiClientError(
        "task_in_progress",
        "A generation task is already in progress",
        409
      )
    );
  });

  it("returns restored project rows from batch restore responses", async () => {
    const fetcher = async (url: string | URL | Request, init?: RequestInit) => {
      expect(String(url)).toBe("/api/projects/batch-restore");
      expect(init?.method).toBe("POST");
      expect(JSON.parse(String(init?.body))).toEqual({ ids: ["project-a"] });

      return new Response(
        JSON.stringify({
          restoredIds: ["project-a"],
          restoredProjects: [
            {
              id: "project-a",
              title: "Recovered",
              deleted_at: null
            }
          ]
        }),
        { status: 200, headers: { "content-type": "application/json" } }
      );
    };

    await expect(batchRestoreProjects(["project-a"], fetcher)).resolves.toMatchObject({
      restoredIds: ["project-a"],
      restoredProjects: [{ id: "project-a", deleted_at: null }]
    });
  });

  it("signs and uploads one attachment before returning its storage path", async () => {
    const calls: Array<{ url: string; init: RequestInit | undefined }> = [];
    const file = new File(["png"], "brief.png", { type: "image/png" });
    const fetcher = async (url: string | URL | Request, init?: RequestInit) => {
      calls.push({ url: String(url), init });

      if (String(url) === "/api/uploads/sign") {
        return new Response(
          JSON.stringify({
            path: "owner-a/attachments/brief.png",
            signedUrl: "https://storage.example/upload"
          }),
          { status: 201, headers: { "content-type": "application/json" } }
        );
      }

      return new Response("", { status: 200 });
    };

    await expect(uploadAttachmentFile(file, fetcher)).resolves.toBe(
      "owner-a/attachments/brief.png"
    );
    expect(calls.map((call) => [call.url, call.init?.method])).toEqual([
      ["/api/uploads/sign", "POST"],
      ["https://storage.example/upload", "PUT"]
    ]);
    expect(calls[1].init?.headers).toMatchObject({ "content-type": "image/png" });
  });
});

function responseFor(url: string, init?: RequestInit) {
  if (url === "/api/projects/recent") {
    return { items: [{ id: "project-a" }], nextCursor: null };
  }

  if (url === "/api/projects?limit=2&cursor=cursor-a") {
    return { items: [{ id: "project-b" }], nextCursor: null };
  }

  if (url === "/api/projects" && init?.method === "POST") {
    return { id: "project-new" };
  }

  if (url === "/api/projects/from-message") {
    return { project: { id: "project-from-message" } };
  }

  if (url === "/api/projects/project-a" && !init?.method) {
    return { project: { id: "project-a" }, conversations: [], canvasElements: [] };
  }

  if (url === "/api/projects/project-a" && init?.method === "PATCH") {
    const body = JSON.parse(String(init.body ?? "{}"));
    return {
      id: "project-a",
      title: body.title ?? "New title",
      canvas_background: body.canvasBackground ?? "#f5f5f5"
    };
  }

  if (url === "/api/projects/project-a" && init?.method === "DELETE") {
    return { project: { id: "project-a" }, restoreExpiresAt: "2026-06-05T10:00:05.000Z" };
  }

  if (url === "/api/projects/project-a/restore") {
    return { id: "project-a", deleted_at: null };
  }

  if (url === "/api/projects/project-a/tasks") {
    return null;
  }

  if (url === "/api/conversations/conversation-a/messages") {
    return { userMessage: { content: "继续聊天" }, assistantMessage: null, task: null };
  }

  if (url === "/api/tasks/task-a" && !init?.method) {
    return { id: "task-a", status: "pending" };
  }

  if (url === "/api/tasks/task-a/cancel") {
    return { id: "task-a", status: "canceled" };
  }

  if (url === "/api/tasks/task-a/retry") {
    return { task: { id: "task-b", status: "pending" } };
  }

  if (url === "/api/uploads/sign") {
    return { bucket: "attachments", path: "owner-a/attachments/brief.png" };
  }

  if (url === "/api/assets/asset-a/download") {
    return {
      assetId: "asset-a",
      fileName: "asset-a.png",
      signedUrl: "https://storage.example/generated.png",
      expiresIn: 60
    };
  }

  if (url === "/api/projects/project-a/assets") {
    return [{ id: "asset-a" }];
  }

  if (url === "/api/projects/project-a/elements") {
    return { id: "element-a", asset_id: "asset-a", x: 10, y: 20 };
  }

  if (url === "/api/elements/element-a" && init?.method === "PATCH") {
    return { id: "element-a", x: 15, y: 25 };
  }

  if (url === "/api/elements/element-a" && init?.method === "DELETE") {
    return { deletedId: "element-a" };
  }

  return { ok: true };
}

function statusFor(url: string, init?: RequestInit) {
  return url === "/api/projects/from-message" || init?.method === "POST" ? 201 : 200;
}
