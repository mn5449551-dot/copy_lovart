import { describe, expect, it } from "vitest";
import { createConversation } from "@/lib/api/conversations-service";
import {
  createMessageTurn,
  createProjectFromMessageTurn,
  deriveProjectTitle
} from "@/lib/api/message-turn-service";
import { createBlankProject, deleteProject } from "@/lib/api/projects-service";
import { InMemoryLovartRepository } from "@/lib/api/test-repository";
import type { PlannerAgentRunner, TextAgentRunner } from "@/lib/agents/types";

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((promiseResolve, promiseReject) => {
    resolve = promiseResolve;
    reject = promiseReject;
  });

  return { promise, resolve, reject };
}

describe("message turn service", () => {
  it("rejects a disabled model with a readable 400", async () => {
    const repository = new InMemoryLovartRepository();

    await expect(
      createProjectFromMessageTurn(repository, "owner-a", {
        text: "生成海报",
        attachmentPaths: [],
        referenceElementIds: [],
        model: "gpt-image-1.5",
        thinkingMode: false
      })
    ).rejects.toMatchObject({ code: "model_unavailable", status: 400 });
  });

  it("rejects sending into a conversation whose project was soft-deleted", async () => {
    const repository = new InMemoryLovartRepository();
    const project = await createBlankProject(repository, "owner-a");
    const conversation = await createConversation(repository, "owner-a", project.id, {});

    await deleteProject(repository, "owner-a", project.id);

    await expect(
      createMessageTurn(repository, "owner-a", conversation.id, {
        text: "继续生成",
        attachmentPaths: [],
        referenceElementIds: [],
        model: "gpt-image-2-vip",
        thinkingMode: false
      })
    ).rejects.toMatchObject({ code: "not_found", status: 404 });
  });

  it("creates user and assistant messages for text turns without generation tasks", async () => {
    const repository = new InMemoryLovartRepository();
    const project = await createBlankProject(repository, "owner-a");
    const conversation = await createConversation(repository, "owner-a", project.id, {});
    const plannerRunner: PlannerAgentRunner = async () => ({
      tool: "reply",
      input: { text: "可以，先聊聊你的设计方向。", reasonCode: "chat" }
    });

    const result = await createMessageTurn(
      repository,
      "owner-a",
      conversation.id,
      {
        text: "先聊一下风格",
        attachmentPaths: [],
        referenceElementIds: [],
        model: "gpt-image-2-vip",
        thinkingMode: false
      },
      { plannerRunner }
    );

    expect(result.userMessage).toMatchObject({
      role: "user",
      content: "先聊一下风格"
    });
    expect(result.assistantMessage).toMatchObject({
      role: "assistant",
      content: "可以，先聊聊你的设计方向。",
      model: null,
      thinking_content: null
    });
    expect(result.task).toBeNull();
  });

  it("stores thinking content before clarify/text assistant replies", async () => {
    const repository = new InMemoryLovartRepository();
    const project = await createBlankProject(repository, "owner-a");
    const conversation = await createConversation(repository, "owner-a", project.id, {});
    // thinking mode → the Planner decides first, then the Thinking Agent runs with
    // the DERIVED intent (clarify here) so the plan matches the clarify reply.
    const plannerRunner: PlannerAgentRunner = async () => ({
      tool: "reply",
      input: { text: "你希望我如何处理这张图片？", reasonCode: "reference_only" }
    });
    const runner: TextAgentRunner = async (request) => {
      if (request.agent === "thinking") {
        return JSON.stringify({
          summary: "我会先确认处理目标。",
          steps: ["确认目标", "整理素材", "再继续"]
        });
      }

      throw new Error(`unexpected agent ${request.agent}`);
    };

    const result = await createMessageTurn(
      repository,
      "owner-a",
      conversation.id,
      {
        text: "",
        attachmentPaths: ["owner-a/attachments/a.png"],
        referenceElementIds: [],
        model: "gpt-image-2-vip",
        thinkingMode: true
      },
      { textRunner: runner, plannerRunner }
    );

    expect(result.assistantMessage?.content).toBe("你希望我如何处理这张图片？");
    expect(JSON.parse(result.assistantMessage?.thinking_content ?? "{}")).toEqual({
      summary: "我会先确认处理目标。",
      steps: ["确认目标", "整理素材", "再继续"]
    });
    expect(result.assistantMessage?.thinking_seconds).toBeGreaterThanOrEqual(0);
    expect(result.task).toBeNull();
  });

  it("asks for brand details instead of creating a task for underspecified logo requests in thinking mode", async () => {
    const repository = new InMemoryLovartRepository();
    const project = await createBlankProject(repository, "owner-a");
    const conversation = await createConversation(repository, "owner-a", project.id, {});
    const events: Array<{ type: string; payload: unknown }> = [];
    const runner: TextAgentRunner = async (request) => {
      if (request.agent === "intent") {
        return JSON.stringify({
          intent: "clarify",
          reason: "缺少品牌名称、行业和风格信息",
          assetName: "",
          imagePromptDraft: ""
        });
      }

      if (request.agent === "thinking") {
        return JSON.stringify({
          summary: "我会先确认品牌信息，再继续规划 Logo 方向。",
          steps: ["确认品牌信息", "确认风格调性", "确认使用场景"]
        });
      }

      if (request.agent === "chat") {
        throw new Error("force fallback chat");
      }

      throw new Error(`unexpected agent ${request.agent}`);
    };

    const result = await createMessageTurn(
      repository,
      "owner-a",
      conversation.id,
      {
        text: "我要设计logo",
        attachmentPaths: [],
        referenceElementIds: [],
        model: "gpt-image-2-vip",
        thinkingMode: true
      },
      {
        textRunner: runner,
        onEvent: (event: { type: string; payload: unknown }) => {
          events.push(event);
        }
      }
    );

    expect(result.task).toBeNull();
    expect(result.assistantMessage?.content).toContain("品牌名称");
    expect(result.assistantMessage?.content).toContain("行业");
    expect(result.assistantMessage?.content).toContain("风格");
    expect(result.assistantMessage?.content).toContain("使用场景");
    expect(JSON.parse(result.assistantMessage?.thinking_content ?? "{}")).toEqual({
      summary: "我会先确认品牌信息，再继续规划 Logo 方向。",
      steps: ["确认品牌信息", "确认风格调性", "确认使用场景"]
    });
    expect(events.map((event) => event.type)).toEqual([
      "turn-created",
      "thinking-started",
      "thinking-done",
      "clarify-done"
    ]);
  });

  it("streams accumulated thinking and reply deltas when requested", async () => {
    const repository = new InMemoryLovartRepository();
    const project = await createBlankProject(repository, "owner-a");
    const conversation = await createConversation(repository, "owner-a", project.id, {});
    const events: Array<{ type: string; payload: Record<string, unknown> }> = [];
    const runner: TextAgentRunner = async (request) => {
      if (request.agent === "thinking") {
        return JSON.stringify({
          summary: "我会先确认电商主图的商品、平台尺寸和核心卖点。",
          steps: ["确认商品", "确认平台尺寸", "确认核心卖点"]
        });
      }

      throw new Error(`unexpected agent ${request.agent}`);
    };
    const plannerRunner: PlannerAgentRunner = async () => ({
      tool: "reply",
      input: {
        text: "可以，请先告诉我主推商品和平台尺寸。",
        reasonCode: "missing_info"
      }
    });

    await createMessageTurn(
      repository,
      "owner-a",
      conversation.id,
      {
        text: "做一张电商主图",
        attachmentPaths: [],
        referenceElementIds: [],
        model: "gpt-image-2-vip",
        thinkingMode: true
      },
      {
        textRunner: runner,
        plannerRunner,
        streamDeltas: true,
        onEvent: (event) => {
          events.push(event as { type: string; payload: Record<string, unknown> });
        }
      }
    );

    expect(events.map((event) => event.type)).toEqual([
      "turn-created",
      "thinking-started",
      "thinking-delta",
      "thinking-delta",
      "thinking-delta",
      "thinking-delta",
      "thinking-done",
      "clarify-delta",
      "clarify-delta",
      "clarify-done"
    ]);
    expect(events.filter((event) => event.type === "thinking-delta").at(-1)?.payload).toMatchObject({
      thinkingContent: {
        summary: "我会先确认电商主图的商品、平台尺寸和核心卖点。",
        steps: ["确认商品", "确认平台尺寸", "确认核心卖点"]
      }
    });
    expect(events.filter((event) => event.type === "clarify-delta").at(-1)?.payload).toMatchObject({
      content: "可以，请先告诉我主推商品和平台尺寸。"
    });
  });

  it("creates assistant placeholders and locked task snapshots for drawing turns", async () => {
    const repository = new InMemoryLovartRepository();
    const project = await createBlankProject(repository, "owner-a");
    const conversation = await createConversation(repository, "owner-a", project.id, {});
    const asset = await repository.createGeneratedAsset({
      owner_id: "owner-a",
      project_id: project.id,
      task_id: null,
      name: "Reference asset",
      storage_path: "owner-a/generated/reference.png",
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
    const plannerRunner: PlannerAgentRunner = async () => ({
      tool: "generate_image",
      input: {
        prompt: "生成一张高转化促销海报，主体清晰，留白充足。",
        assetName: "促销海报",
        params: { size: "2048x2048", aspectRatio: "", imageSize: "" },
        primaryReferenceElementId: element.id,
        reasonCode: "explicit_draw"
      }
    });

    const result = await createMessageTurn(
      repository,
      "owner-a",
      conversation.id,
      {
        text: "生成促销海报",
        attachmentPaths: ["owner-a/attachments/a.png"],
        referenceElementIds: [element.id],
        model: "gpt-image-2-vip",
        thinkingMode: false
      },
      { plannerRunner }
    );

    expect(result.assistantMessage).toMatchObject({
      role: "assistant",
      content: "",
      model: null
    });
    expect(result.task).toMatchObject({
      status: "pending",
      model: "gpt-image-2-vip",
      thinking_mode: false,
      prompt: "生成一张高转化促销海报，主体清晰，留白充足。",
      provider: "laozhang",
      estimated_seconds: 120,
      message_id: result.assistantMessage?.id
    });
    expect(result.task?.input_refs).toMatchObject({
      userText: "生成促销海报",
      attachments: ["owner-a/attachments/a.png"],
      referenceElementIds: [element.id],
      referenceAssetIds: [asset.id],
      modelParams: {
        size: "2048x2048",
        aspectRatio: "",
        imageSize: ""
      },
      assetName: "促销海报",
      negativePrompt: "",
      referenceInstructions: "",
      planner: {
        source: "planner",
        reasonCode: "explicit_draw",
        overrodeModel: false,
        primaryReferenceElementId: element.id
      }
    });
  });

  it("emits progressive drawing events after the placeholder is created", async () => {
    const repository = new InMemoryLovartRepository();
    const project = await createBlankProject(repository, "owner-a");
    const conversation = await createConversation(repository, "owner-a", project.id, {});
    const events: Array<{ type: string; payload: unknown }> = [];
    const runner: TextAgentRunner = async (request) => {
      if (request.agent === "intent") {
        return JSON.stringify({
          intent: "drawing",
          reason: "用户要生成图片",
          assetName: "小猫",
          imagePromptDraft: "生成一只小猫"
        });
      }

      if (request.agent === "thinking") {
        return JSON.stringify({
          summary: "我会整理小猫主体和画面风格。",
          steps: ["确认主体", "补充风格", "生成图片"]
        });
      }

      if (request.agent === "imagePrompt") {
        return JSON.stringify({
          assetName: "小猫",
          prompt: "生成一只柔和光线下的小猫。",
          negativePrompt: "",
          suggestedParams: {
            size: "2048x2048",
            aspectRatio: "1:1",
            imageSize: "2K"
          },
          referenceInstructions: ""
        });
      }

      throw new Error(`unexpected agent ${request.agent}`);
    };

    const result = await createMessageTurn(
      repository,
      "owner-a",
      conversation.id,
      {
        text: "给我画一只小猫",
        attachmentPaths: [],
        referenceElementIds: [],
        model: "gpt-image-2-vip",
        thinkingMode: true
      },
      {
        textRunner: runner,
        onEvent: (event: { type: string; payload: unknown }) => {
          events.push(event);
        }
      }
    );

    expect(events.map((event) => event.type)).toEqual([
      "turn-created",
      "thinking-started",
      "thinking-done",
      "task-created"
    ]);
    expect(events[0].payload).toMatchObject({
      userMessage: { id: result.userMessage.id, content: "给我画一只小猫" },
      assistantMessage: { id: result.assistantMessage?.id, content: "" }
    });
    expect(events[2].payload).toMatchObject({
      assistantMessageId: result.assistantMessage?.id,
      thinkingContent: {
        summary: "我会整理小猫主体和画面风格。",
        steps: ["确认主体", "补充风格", "生成图片"]
      }
    });
    expect(events[3].payload).toMatchObject({
      task: {
        id: result.task?.id,
        status: "pending",
        model: "gpt-image-2-vip",
        estimated_seconds: 120
      }
    });
    expect(JSON.stringify(events)).not.toContain("input_refs");
  });

  it("keeps a created generation task returnable when event delivery fails", async () => {
    const repository = new InMemoryLovartRepository();
    const project = await createBlankProject(repository, "owner-a");
    const conversation = await createConversation(repository, "owner-a", project.id, {});

    const result = await createMessageTurn(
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
      {
        onEvent: (event) => {
          if (event.type === "task-created") {
            throw new Error("client stream closed");
          }
        }
      }
    );

    expect(result.task).toMatchObject({
      status: "pending",
      prompt: "生成海报"
    });
    await expect(
      repository.findGenerationTaskByOwner("owner-a", result.task!.id)
    ).resolves.toMatchObject({ status: "pending" });
  });

  it("emits thinking-started before a slow Planner returns", async () => {
    const repository = new InMemoryLovartRepository();
    const project = await createBlankProject(repository, "owner-a");
    const conversation = await createConversation(repository, "owner-a", project.id, {});
    const events: Array<{ type: string; payload: unknown }> = [];
    const plannerStarted = deferred<void>();
    const plannerResponse = deferred<{ tool: "reply"; input: { text: string; reasonCode: string } }>();
    const plannerRunner: PlannerAgentRunner = async () => {
      plannerStarted.resolve();
      return plannerResponse.promise;
    };
    const runner: TextAgentRunner = async (request) => {
      if (request.agent === "thinking") {
        return JSON.stringify({
          summary: "我会先整理用户要讨论的设计方向。",
          steps: ["理解目标", "整理建议", "回复用户"]
        });
      }

      throw new Error(`unexpected agent ${request.agent}`);
    };

    const turnPromise = createMessageTurn(
      repository,
      "owner-a",
      conversation.id,
      {
        text: "先帮我分析这个风格",
        attachmentPaths: [],
        referenceElementIds: [],
        model: "gpt-image-2-vip",
        thinkingMode: true
      },
      {
        textRunner: runner,
        plannerRunner,
        onEvent: (event: { type: string; payload: unknown }) => {
          events.push(event);
        }
      }
    );

    await plannerStarted.promise;

    let timingError: unknown;
    try {
      // thinking-started is emitted up front (before the Planner); thinking-done is
      // produced only AFTER the decision, so it has not fired yet.
      expect(events.map((event) => event.type)).toEqual([
        "turn-created",
        "thinking-started"
      ]);
    } catch (error) {
      timingError = error;
    } finally {
      plannerResponse.resolve({
        tool: "reply",
        input: { text: "可以，我先帮你分析设计方向。", reasonCode: "chat" }
      });
    }

    await turnPromise;

    if (timingError) {
      throw timingError;
    }
  });

  it("emits text and clarify completion events for non-drawing turns", async () => {
    const repository = new InMemoryLovartRepository();
    const project = await createBlankProject(repository, "owner-a");
    const conversation = await createConversation(repository, "owner-a", project.id, {});
    const events: Array<{ type: string; payload: unknown }> = [];
    // Attachment-only, no text → the adjudicator overrides any proposal into a
    // clarify reply (source=adjudicator → clarify-done).
    const plannerRunner: PlannerAgentRunner = async () => ({
      tool: "reply",
      input: { text: "你希望我如何处理这张图片？", reasonCode: "reference_only" }
    });

    await createMessageTurn(
      repository,
      "owner-a",
      conversation.id,
      {
        text: "",
        attachmentPaths: ["owner-a/attachments/a.png"],
        referenceElementIds: [],
        model: "gpt-image-2-vip",
        thinkingMode: false
      },
      {
        plannerRunner,
        onEvent: (event: { type: string; payload: unknown }) => {
          events.push(event);
        }
      }
    );

    expect(events.map((event) => event.type)).toEqual([
      "turn-created",
      "clarify-done"
    ]);
    expect(events.at(-1)?.payload).toMatchObject({
      assistantMessage: {
        content: "你希望我如何处理这张图片？",
        model: null
      }
    });
  });

  it("runs the Thinking Agent with the decided intent so the plan matches a generate decision (A7)", async () => {
    const repository = new InMemoryLovartRepository();
    const project = await createBlankProject(repository, "owner-a");
    const conversation = await createConversation(repository, "owner-a", project.id, {});
    let thinkingIntent = "";
    // The Planner decides FIRST; the Thinking Agent then runs with the derived
    // intent ("drawing") so the visible plan describes generation, not clarify.
    const plannerRunner: PlannerAgentRunner = async () => ({
      tool: "generate_image",
      input: {
        prompt: "生成一张商品主体清晰、留白充足的电商主图。",
        assetName: "电商主图",
        params: { size: "2048x2048", aspectRatio: "1:1", imageSize: "2K" },
        primaryReferenceElementId: null,
        reasonCode: "explicit_draw"
      }
    });
    const runner: TextAgentRunner = async (request) => {
      if (request.agent === "thinking") {
        thinkingIntent = request.user;
        return JSON.stringify({
          summary: "我会突出商品主体，并预留标题和卖点区域。",
          steps: ["明确商品主体", "规划留白版式", "补充商业光线"]
        });
      }

      throw new Error(`unexpected agent ${request.agent}`);
    };

    const result = await createMessageTurn(
      repository,
      "owner-a",
      conversation.id,
      {
        text: "做一张电商主图",
        attachmentPaths: [],
        referenceElementIds: [],
        model: "gpt-image-2-vip",
        thinkingMode: true
      },
      { textRunner: runner, plannerRunner }
    );

    // The Thinking Agent saw the decided intent (drawing), and a task was created.
    expect(thinkingIntent).toContain("drawing");
    expect(result.task).not.toBeNull();
    expect(JSON.parse(result.assistantMessage.thinking_content ?? "{}")).toEqual({
      summary: "我会突出商品主体，并预留标题和卖点区域。",
      steps: ["明确商品主体", "规划留白版式", "补充商业光线"]
    });
  });

  it("persists validated attachment rows on the user message", async () => {
    const repository = new InMemoryLovartRepository();
    const project = await createBlankProject(repository, "owner-a");
    const conversation = await createConversation(repository, "owner-a", project.id, {});
    const runner: TextAgentRunner = async (request) => {
      if (request.agent === "intent") {
        return JSON.stringify({
          intent: "clarify",
          reason: "附件需要用户补充目标",
          assetName: "",
          imagePromptDraft: ""
        });
      }

      if (request.agent === "chat") {
        return "你希望我如何参考这张图片？";
      }

      throw new Error(`unexpected agent ${request.agent}`);
    };

    const result = await createMessageTurn(
      repository,
      "owner-a",
      conversation.id,
      {
        text: "",
        attachmentPaths: [
          "owner-a/attachments/reference-one.png",
          "owner-a/attachments/reference-two.webp"
        ],
        referenceElementIds: [],
        model: "gpt-image-2-vip",
        thinkingMode: false
      },
      { textRunner: runner }
    );
    const attachments = await repository.listAttachments(
      "owner-a",
      result.userMessage.id
    );

    expect(attachments).toEqual([
      expect.objectContaining({
        owner_id: "owner-a",
        message_id: result.userMessage.id,
        storage_path: "owner-a/attachments/reference-one.png",
        mime_type: "image/png",
        file_size: 1
      }),
      expect.objectContaining({
        owner_id: "owner-a",
        message_id: result.userMessage.id,
        storage_path: "owner-a/attachments/reference-two.webp",
        mime_type: "image/webp",
        file_size: 1
      })
    ]);
  });

  it("rejects attachment paths outside the current owner attachment prefix", async () => {
    const repository = new InMemoryLovartRepository();
    const project = await createBlankProject(repository, "owner-a");
    const conversation = await createConversation(repository, "owner-a", project.id, {});

    await expect(
      createMessageTurn(repository, "owner-a", conversation.id, {
        text: "参考这张图",
        attachmentPaths: ["owner-b/attachments/reference.png"],
        referenceElementIds: [],
        model: "gpt-image-2-vip",
        thinkingMode: false
      })
    ).rejects.toMatchObject({ code: "invalid_attachment", status: 400 });
  });

  it("rejects canvas references outside the current project", async () => {
    const repository = new InMemoryLovartRepository();
    const projectA = await createBlankProject(repository, "owner-a");
    const projectB = await createBlankProject(repository, "owner-a");
    const conversation = await createConversation(repository, "owner-a", projectA.id, {});
    const asset = await repository.createGeneratedAsset({
      owner_id: "owner-a",
      project_id: projectB.id,
      task_id: null,
      name: "Other project asset",
      storage_path: "owner-a/generated/other-project.png",
      mime_type: "image/png",
      width: 512,
      height: 512,
      file_size: 2048
    });
    const element = await repository.createCanvasElement({
      owner_id: "owner-a",
      project_id: projectB.id,
      asset_id: asset.id,
      x: 0,
      y: 0,
      width: 512,
      height: 512,
      z_index: 0
    });

    await expect(
      createMessageTurn(repository, "owner-a", conversation.id, {
        text: "按这个元素继续生成",
        attachmentPaths: [],
        referenceElementIds: [element.id],
        model: "gpt-image-2-vip",
        thinkingMode: false
      })
    ).rejects.toMatchObject({ code: "invalid_reference", status: 400 });
  });

  it("derives a homepage project title while leaving the first conversation untitled", async () => {
    const repository = new InMemoryLovartRepository();
    const runner: TextAgentRunner = async (request) => {
      if (request.agent === "intent") {
        return JSON.stringify({
          intent: "text",
          reason: "先生成标题再文字回复",
          assetName: "",
          imagePromptDraft: ""
        });
      }

      if (request.agent === "chat") {
        return "我可以帮你整理这张商业主图。";
      }

      if (request.agent === "title") {
        return JSON.stringify({ title: "商业主图" });
      }

      throw new Error(`unexpected agent ${request.agent}`);
    };

    const result = await createProjectFromMessageTurn(
      repository,
      "owner-a",
      {
        text: "生成一张商业主图",
        attachmentPaths: [],
        referenceElementIds: [],
        model: "gpt-image-2-vip",
        thinkingMode: false
      },
      { textRunner: runner }
    );

    // The project title is derived asynchronously (off the response path), so the
    // turn returns the "Untitled" placeholder first.
    expect(result.project.title).toBe("Untitled");
    expect(result.conversation.title).toBeNull();

    const titled = await deriveProjectTitle(
      repository,
      "owner-a",
      result.project.id,
      "生成一张商业主图",
      runner
    );
    const storedProject = await repository.findProjectByOwner(
      "owner-a",
      result.project.id
    );
    const conversations = await repository.listConversations(
      "owner-a",
      result.project.id
    );

    expect(titled?.title).toBe("商业主图");
    expect(storedProject?.title).toBe("商业主图");
    expect(conversations).toHaveLength(1);
    expect(conversations[0].title).toBeNull();
  });

  it("does not overwrite a project title that was manually renamed", async () => {
    const repository = new InMemoryLovartRepository();
    const project = await createBlankProject(repository, "owner-a");
    await repository.updateProject("owner-a", project.id, { title: "手动标题" });
    const runner: TextAgentRunner = async (request) => {
      if (request.agent === "title") {
        return JSON.stringify({ title: "自动标题" });
      }

      throw new Error(`unexpected agent ${request.agent}`);
    };

    const result = await deriveProjectTitle(
      repository,
      "owner-a",
      project.id,
      "生成一张海报",
      runner
    );

    expect(result?.title).toBe("手动标题");
  });

  it("derives titles for later conversations from their first user message", async () => {
    const repository = new InMemoryLovartRepository();
    const project = await createBlankProject(repository, "owner-a");
    const firstConversation = await createConversation(
      repository,
      "owner-a",
      project.id,
      {}
    );
    const secondConversation = await createConversation(
      repository,
      "owner-a",
      project.id,
      { title: "新对话" }
    );
    const runner: TextAgentRunner = async (request) => {
      if (request.agent === "intent") {
        return JSON.stringify({
          intent: "text",
          reason: "普通文字回合",
          assetName: "",
          imagePromptDraft: ""
        });
      }

      if (request.agent === "chat") {
        return "可以继续。";
      }

      if (request.agent === "title") {
        return JSON.stringify({ title: "夏日海报" });
      }

      throw new Error(`unexpected agent ${request.agent}`);
    };

    await createMessageTurn(
      repository,
      "owner-a",
      firstConversation.id,
      {
        text: "第一段对话不命名",
        attachmentPaths: [],
        referenceElementIds: [],
        model: "gpt-image-2-vip",
        thinkingMode: false
      },
      { textRunner: runner }
    );
    await createMessageTurn(
      repository,
      "owner-a",
      secondConversation.id,
      {
        text: "生成夏日海报",
        attachmentPaths: [],
        referenceElementIds: [],
        model: "gpt-image-2-vip",
        thinkingMode: false
      },
      { textRunner: runner }
    );
    const conversations = await repository.listConversations("owner-a", project.id);

    expect(
      conversations.find((conversation) => conversation.id === firstConversation.id)
        ?.title
    ).toBeNull();
    expect(
      conversations.find((conversation) => conversation.id === secondConversation.id)
        ?.title
    ).toBe("夏日海报");
  });

  it("rejects a second drawing task while one is already active in the project", async () => {
    const repository = new InMemoryLovartRepository();
    const project = await createBlankProject(repository, "owner-a");
    const conversation = await createConversation(repository, "owner-a", project.id, {});
    const runner: TextAgentRunner = async (request) => {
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
          prompt: "生成一张海报",
          negativePrompt: "",
          suggestedParams: {
            size: "2048x2048",
            aspectRatio: "",
            imageSize: ""
          },
          referenceInstructions: ""
        });
      }

      throw new Error(`unexpected agent ${request.agent}`);
    };

    const first = await createMessageTurn(
      repository,
      "owner-a",
      conversation.id,
      {
        text: "生成第一张海报",
        attachmentPaths: [],
        referenceElementIds: [],
        model: "gpt-image-2-vip",
        thinkingMode: false
      },
      { textRunner: runner }
    );

    await expect(
      createMessageTurn(
        repository,
        "owner-a",
        conversation.id,
        {
          text: "生成第二张海报",
          attachmentPaths: [],
          referenceElementIds: [],
          model: "gpt-image-2-vip",
          thinkingMode: false
        },
        { textRunner: runner }
      )
    ).rejects.toMatchObject({ code: "task_in_progress", status: 409 });

    const active = await repository.findActiveGenerationTaskByProject(
      "owner-a",
      project.id
    );
    const messages = await repository.listMessages("owner-a", conversation.id);

    expect(active?.id).toBe(first.task?.id);
    expect(messages.filter((message) => message.role === "assistant")).toHaveLength(2);
    expect(messages.at(-1)?.content).toBe("当前有生成任务进行中，请稍后再试");
  });
});
