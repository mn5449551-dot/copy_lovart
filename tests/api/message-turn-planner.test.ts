import { describe, expect, it } from "vitest";
import { InMemoryLovartRepository } from "@/lib/api/test-repository";
import { createConversation } from "@/lib/api/conversations-service";
import { createBlankProject } from "@/lib/api/projects-service";
import { createMessageTurn } from "@/lib/api/message-turn-service";
import { getGenerationTask } from "@/lib/api/tasks-service";
import type { PlannerAgentRunner, TextAgentRunner } from "@/lib/agents/types";

const PARAMS = { size: "2048x2048", aspectRatio: "1:1", imageSize: "2K" };

function plannerDraw(input: {
  prompt?: string;
  assetName?: string;
  primaryRef?: string | null;
  reasonCode?: string;
}): PlannerAgentRunner {
  return async () => ({
    tool: "generate_image",
    input: {
      prompt: input.prompt ?? "PLANNER_PROMPT",
      assetName: input.assetName ?? "海报",
      params: PARAMS,
      primaryReferenceElementId: input.primaryRef ?? null,
      reasonCode: input.reasonCode ?? "explicit_draw"
    }
  });
}

function plannerReply(text: string, reasonCode = "chat"): PlannerAgentRunner {
  return async () => ({ tool: "reply", input: { text, reasonCode } });
}

const plannerNull: PlannerAgentRunner = async () => null;

// A thinking-agent textRunner used to assert the plan reflects the decided intent.
function thinkingRunner(capture?: (intentUser: string) => void): TextAgentRunner {
  return async (request) => {
    if (request.agent === "thinking") {
      capture?.(request.user);
      // Echo the decided intent into the plan so callers can assert consistency.
      const intent = request.user.includes("drawing")
        ? "我来按你的目标生成这张图。"
        : "需求还比较模糊，我会先确认关键信息。";
      return JSON.stringify({ summary: intent, steps: ["第一步", "第二步"] });
    }

    throw new Error(`unexpected agent ${request.agent}`);
  };
}

async function setup() {
  const repository = new InMemoryLovartRepository();
  const project = await createBlankProject(repository, "owner-a");
  const conversation = await createConversation(repository, "owner-a", project.id, {});
  return { repository, project, conversation };
}

describe("message turn — Planner is the sole LLM path", () => {
  it("creates a task from the planner generate_image proposal", async () => {
    const { repository, conversation } = await setup();
    const events: string[] = [];

    const result = await createMessageTurn(
      repository,
      "owner-a",
      conversation.id,
      { text: "做一张电商主图", attachmentPaths: [], referenceElementIds: [], model: "gpt-image-2-vip", thinkingMode: false },
      { plannerRunner: plannerDraw({ prompt: "PLANNER_PROMPT" }), onEvent: (event) => {
        events.push(event.type);
      } }
    );

    expect(result.task).not.toBeNull();
    expect(result.task!.prompt).toBe("PLANNER_PROMPT");
    expect(events).toContain("turn-created");
    expect(events).toContain("task-created");
    const stored = await getGenerationTask(repository, "owner-a", result.task!.id);
    expect((stored.input_refs as { assetName?: string }).assetName).toBe("海报");
    expect((stored.input_refs as { planner?: { source?: string } }).planner?.source).toBe("planner");
  });

  // A1 — fast + clear goal → generate, no clarify.
  it("A1: fast + clear goal generates without clarifying", async () => {
    const { repository, conversation } = await setup();
    let plannerUser = "";
    const plannerRunner: PlannerAgentRunner = async (request) => {
      plannerUser = request.user;
      return { tool: "generate_image", input: { prompt: "电商主图 prompt", assetName: "电商主图", params: PARAMS, primaryReferenceElementId: null, reasonCode: "explicit_draw" } };
    };

    const result = await createMessageTurn(
      repository,
      "owner-a",
      conversation.id,
      { text: "做一张电商主图", attachmentPaths: [], referenceElementIds: [], model: "gpt-image-2-vip", thinkingMode: false },
      { plannerRunner }
    );

    expect(result.task).not.toBeNull();
    expect(plannerUser).toContain("当前模式：fast");
  });

  // A2 — fast + vague-but-has-goal → generate with defaults, no clarify.
  it("A2: fast + vague-but-has-goal generates with defaults (no clarify)", async () => {
    const { repository, conversation } = await setup();
    const events: string[] = [];
    let plannerUser = "";
    // The fast persona generates for "做张海报" even without style/subject details.
    const plannerRunner: PlannerAgentRunner = async (request) => {
      plannerUser = request.user;
      return { tool: "generate_image", input: { prompt: "海报 prompt", assetName: "海报", params: PARAMS, primaryReferenceElementId: null, reasonCode: "vague_goal_ok" } };
    };

    const result = await createMessageTurn(
      repository,
      "owner-a",
      conversation.id,
      { text: "做张海报", attachmentPaths: [], referenceElementIds: [], model: "gpt-image-2-vip", thinkingMode: false },
      { plannerRunner, onEvent: (event) => {
        events.push(event.type);
      } }
    );

    expect(result.task).not.toBeNull();
    expect(events).toContain("task-created");
    expect(events).not.toContain("clarify-done");
    expect(plannerUser).toContain("当前模式：fast");
    expect(plannerUser).toContain("不要因细节不全而追问");
  });

  // A3 — thinking + vague/ambiguous goal → clarify (reply) asking key missing points.
  it("A3: thinking + vague goal clarifies and the thinking prompt asks for the threshold", async () => {
    const { repository, conversation } = await setup();
    const events: string[] = [];
    let plannerUser = "";
    // The thinking persona prefers to clarify a vague goal.
    const plannerRunner: PlannerAgentRunner = async (request) => {
      plannerUser = request.user;
      return { tool: "reply", input: { text: "你想做什么用途、什么风格的海报？", reasonCode: "unclear_goal" } };
    };

    const result = await createMessageTurn(
      repository,
      "owner-a",
      conversation.id,
      { text: "帮我做点东西", attachmentPaths: [], referenceElementIds: [], model: "gpt-image-2-vip", thinkingMode: true },
      { plannerRunner, textRunner: thinkingRunner(), onEvent: (event) => {
        events.push(event.type);
      } }
    );

    expect(result.task).toBeNull();
    expect(events).toEqual(["turn-created", "thinking-started", "thinking-done", "clarify-done"]);
    expect(plannerUser).toContain("当前模式：thinking");
    expect(plannerUser).toContain("优先 reply 先确认关键点");
  });

  // A6 — thinking + decision=clarify → thinking_content reflects clarification.
  it("A6: thinking + clarify decision → thinking plan reflects clarification", async () => {
    const { repository, conversation } = await setup();
    let thinkingIntentUser = "";

    const result = await createMessageTurn(
      repository,
      "owner-a",
      conversation.id,
      { text: "做张海报但不确定方向", attachmentPaths: [], referenceElementIds: [], model: "gpt-image-2-vip", thinkingMode: true },
      {
        plannerRunner: plannerReply("你想用在什么场景？", "unclear_goal"),
        textRunner: thinkingRunner((user) => (thinkingIntentUser = user))
      }
    );

    expect(result.task).toBeNull();
    expect(result.assistantMessage.content).toBe("你想用在什么场景？");
    // The Thinking Agent saw the clarify intent → plan describes confirming first.
    expect(thinkingIntentUser).toContain("clarify");
    expect(JSON.parse(result.assistantMessage.thinking_content ?? "{}").summary).toBe(
      "需求还比较模糊，我会先确认关键信息。"
    );
  });

  // A7 — thinking + decision=generate → thinking_content reflects generation.
  it("A7: thinking + generate decision → thinking plan reflects generation", async () => {
    const { repository, conversation } = await setup();
    let thinkingIntentUser = "";

    const result = await createMessageTurn(
      repository,
      "owner-a",
      conversation.id,
      { text: "给咖啡品牌 Momo 设计复古 logo", attachmentPaths: [], referenceElementIds: [], model: "gpt-image-2-vip", thinkingMode: true },
      {
        plannerRunner: plannerDraw({ prompt: "复古咖啡 logo prompt", assetName: "Momo logo", reasonCode: "brand_ok" }),
        textRunner: thinkingRunner((user) => (thinkingIntentUser = user))
      }
    );

    expect(result.task).not.toBeNull();
    expect(thinkingIntentUser).toContain("drawing");
    expect(JSON.parse(result.assistantMessage.thinking_content ?? "{}").summary).toBe(
      "我来按你的目标生成这张图。"
    );
  });

  // A8 — no path where the plan says generate but the turn clarifies (or vice versa).
  it("A8: a planner generate proposal overridden into clarify keeps the plan on clarify", async () => {
    const { repository, conversation } = await setup();
    let thinkingIntentUser = "";

    // Planner proposes generate_image, but the adjudicator hard-overrides it to a
    // clarify reply (attachment-only). The thinking plan must follow the clarify.
    const result = await createMessageTurn(
      repository,
      "owner-a",
      conversation.id,
      { text: "", attachmentPaths: ["owner-a/attachments/a.png"], referenceElementIds: [], model: "gpt-image-2-vip", thinkingMode: true },
      {
        plannerRunner: plannerDraw({}),
        textRunner: thinkingRunner((user) => (thinkingIntentUser = user))
      }
    );

    expect(result.task).toBeNull();
    expect(result.assistantMessage.content).toBe("我在，请描述你希望如何处理这张图片。");
    // The plan was produced AFTER the decision → it reflects clarify, not generate.
    expect(thinkingIntentUser).toContain("clarify");
    expect(thinkingIntentUser).not.toContain("drawing");
  });

  it("fills the assistant message from a reply proposal and creates no task", async () => {
    const { repository, conversation } = await setup();
    const events: string[] = [];

    const result = await createMessageTurn(
      repository,
      "owner-a",
      conversation.id,
      { text: "随便聊聊", attachmentPaths: [], referenceElementIds: [], model: "gpt-image-2-vip", thinkingMode: false },
      { plannerRunner: plannerReply("你想做什么风格？"), onEvent: (event) => {
        events.push(event.type);
      } }
    );

    expect(result.task).toBeNull();
    expect(result.assistantMessage.content).toBe("你想做什么风格？");
    expect(events).toContain("text-done");
  });

  // A5 — hard case: only attachment, no text → clarify even if the model proposes generate.
  it("A5: the server overrides an attachment-only generate proposal into a clarify reply", async () => {
    const { repository, conversation } = await setup();
    const events: string[] = [];

    const result = await createMessageTurn(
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
      { plannerRunner: plannerDraw({}), onEvent: (event) => {
        events.push(event.type);
      } }
    );

    expect(result.task).toBeNull();
    expect(result.assistantMessage.content).toBe("我在，请描述你希望如何处理这张图片。");
    expect(events).toContain("clarify-done");
  });

  // A11 — Planner null (model failure) → deterministic result, no model call.
  it("A11: planner null with a drawing keyword → deterministic task from the user text", async () => {
    const { repository, conversation } = await setup();

    const result = await createMessageTurn(
      repository,
      "owner-a",
      conversation.id,
      { text: "生成海报", attachmentPaths: [], referenceElementIds: [], model: "gpt-image-2-vip", thinkingMode: false },
      { plannerRunner: plannerNull }
    );

    expect(result.task).not.toBeNull();
    // Deterministic image-prompt fallback uses the user text as the locked prompt.
    expect(result.task!.prompt).toBe("生成海报");
    const stored = await getGenerationTask(repository, "owner-a", result.task!.id);
    expect((stored.input_refs as { planner?: { source?: string } }).planner?.source).toBe("fallback");
  });

  it("A11: planner null without a drawing keyword → deterministic reply, no task", async () => {
    const { repository, conversation } = await setup();
    const events: string[] = [];

    const result = await createMessageTurn(
      repository,
      "owner-a",
      conversation.id,
      { text: "先聊一下", attachmentPaths: [], referenceElementIds: [], model: "gpt-image-2-vip", thinkingMode: false },
      { plannerRunner: plannerNull, onEvent: (event) => {
        events.push(event.type);
      } }
    );

    expect(result.task).toBeNull();
    expect(result.assistantMessage.content.length).toBeGreaterThan(0);
    expect(events).toContain("text-done");
  });

  it("A11: planner null with no runner at all still yields a deterministic result", async () => {
    const { repository, conversation } = await setup();

    const result = await createMessageTurn(
      repository,
      "owner-a",
      conversation.id,
      { text: "设计一张活动海报", attachmentPaths: [], referenceElementIds: [], model: "gpt-image-2-vip", thinkingMode: false },
      {}
    );

    expect(result.task).not.toBeNull();
    expect(result.task!.prompt).toBe("设计一张活动海报");
  });

  // A8 + A11 in THINKING mode: the deterministic (planner-null) path must keep the
  // plan consistent with the decision and the event order intact.
  it("A11+A8: planner null + drawing keyword in thinking mode → task with a generation plan", async () => {
    const { repository, conversation } = await setup();
    const events: string[] = [];
    let thinkingIntentUser = "";

    const result = await createMessageTurn(
      repository,
      "owner-a",
      conversation.id,
      { text: "生成一张海报", attachmentPaths: [], referenceElementIds: [], model: "gpt-image-2-vip", thinkingMode: true },
      {
        plannerRunner: plannerNull,
        textRunner: thinkingRunner((intentUser) => {
          thinkingIntentUser = intentUser;
        }),
        onEvent: (event) => {
          events.push(event.type);
        }
      }
    );

    expect(result.task).not.toBeNull();
    expect(events).toEqual(["turn-created", "thinking-started", "thinking-done", "task-created"]);
    // Plan consistent with the decision (drawing), not a clarification.
    expect(thinkingIntentUser).toContain("drawing");
  });

  it("A11+A8: planner null + attachment-only in thinking mode → clarify with a clarify plan", async () => {
    const { repository, conversation } = await setup();
    const events: string[] = [];
    let thinkingIntentUser = "";

    const result = await createMessageTurn(
      repository,
      "owner-a",
      conversation.id,
      { text: "", attachmentPaths: ["owner-a/attachments/a.png"], referenceElementIds: [], model: "gpt-image-2-vip", thinkingMode: true },
      {
        plannerRunner: plannerNull,
        textRunner: thinkingRunner((intentUser) => {
          thinkingIntentUser = intentUser;
        }),
        onEvent: (event) => {
          events.push(event.type);
        }
      }
    );

    expect(result.task).toBeNull();
    expect(result.assistantMessage.content.length).toBeGreaterThan(0);
    expect(events).toEqual(["turn-created", "thinking-started", "thinking-done", "clarify-done"]);
    // Plan consistent with the decision (clarify), not a generation plan.
    expect(thinkingIntentUser).toContain("clarify");
  });

  it("emits thinking-started + thinking-done before the task in thinking mode", async () => {
    const { repository, conversation } = await setup();
    const events: string[] = [];

    const result = await createMessageTurn(
      repository,
      "owner-a",
      conversation.id,
      { text: "做一张海报", attachmentPaths: [], referenceElementIds: [], model: "gpt-image-2-vip", thinkingMode: true },
      { plannerRunner: plannerDraw({}), onEvent: (event) => {
        events.push(event.type);
      } }
    );

    expect(result.task).not.toBeNull();
    expect(events).toEqual([
      "turn-created",
      "thinking-started",
      "thinking-done",
      "task-created"
    ]);
  });

  it("falls back to the user text when the planner returns an empty prompt", async () => {
    const { repository, conversation } = await setup();
    const plannerEmptyPrompt: PlannerAgentRunner = async () => ({
      tool: "generate_image",
      input: { prompt: "   ", assetName: "海报", params: PARAMS, primaryReferenceElementId: null }
    });

    const result = await createMessageTurn(
      repository,
      "owner-a",
      conversation.id,
      { text: "做一张海报", attachmentPaths: [], referenceElementIds: [], model: "gpt-image-2-vip", thinkingMode: false },
      { plannerRunner: plannerEmptyPrompt }
    );

    expect(result.task).not.toBeNull();
    expect(result.task!.prompt).toBe("做一张海报");
  });

  it("replaces an empty reply with a non-empty fallback (no blank bubble)", async () => {
    const { repository, conversation } = await setup();
    const plannerEmptyReply: PlannerAgentRunner = async () => ({
      tool: "reply",
      input: { text: "" }
    });

    const result = await createMessageTurn(
      repository,
      "owner-a",
      conversation.id,
      { text: "随便聊聊", attachmentPaths: [], referenceElementIds: [], model: "gpt-image-2-vip", thinkingMode: false },
      { plannerRunner: plannerEmptyReply }
    );

    expect(result.task).toBeNull();
    expect(result.assistantMessage.content.length).toBeGreaterThan(0);
  });

  it("rejects a generate proposal when the project already has an active task", async () => {
    const { repository, conversation } = await setup();

    await createMessageTurn(
      repository,
      "owner-a",
      conversation.id,
      { text: "第一张", attachmentPaths: [], referenceElementIds: [], model: "gpt-image-2-vip", thinkingMode: false },
      { plannerRunner: plannerDraw({}) }
    );

    await expect(
      createMessageTurn(
        repository,
        "owner-a",
        conversation.id,
        { text: "第二张", attachmentPaths: [], referenceElementIds: [], model: "gpt-image-2-vip", thinkingMode: false },
        { plannerRunner: plannerDraw({}) }
      )
    ).rejects.toMatchObject({ code: "task_in_progress", status: 409 });
  });

  // A14 — adjudicate() stays the security boundary: an explicit "不要生成" cannot be
  // bypassed even when the model proposes generate_image.
  it("A14: explicit no-image instruction cannot be bypassed by a generate proposal", async () => {
    const { repository, conversation } = await setup();
    const events: string[] = [];

    const result = await createMessageTurn(
      repository,
      "owner-a",
      conversation.id,
      { text: "先别生成，先帮我分析一下风格", attachmentPaths: [], referenceElementIds: [], model: "gpt-image-2-vip", thinkingMode: false },
      { plannerRunner: plannerDraw({}), onEvent: (event) => {
        events.push(event.type);
      } }
    );

    expect(result.task).toBeNull();
    expect(events).toContain("clarify-done");
  });
});
