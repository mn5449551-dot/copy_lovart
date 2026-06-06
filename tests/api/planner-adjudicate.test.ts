import { describe, expect, it } from "vitest";
import { adjudicate, type AdjudicateContext } from "@/lib/api/planner-adjudicate";
import type { PlannerToolCall } from "@/lib/agents/schemas";

const PARAMS = { size: "2048x2048", aspectRatio: "1:1", imageSize: "2K" };

function ctx(overrides: Partial<AdjudicateContext> = {}): AdjudicateContext {
  return {
    userText: "",
    hasAttachments: false,
    hasReferences: false,
    validatedReferenceElementIds: [],
    ...overrides
  };
}

function generateCall(
  input: Partial<Extract<PlannerToolCall, { tool: "generate_image" }>["input"]> = {}
): PlannerToolCall {
  return {
    tool: "generate_image",
    input: {
      prompt: "生成一张高级电商主图，主体居中，背景留白",
      assetName: "电商主图",
      params: PARAMS,
      primaryReferenceElementId: null,
      ...input
    }
  };
}

describe("planner adjudicate (§5 server hard rules)", () => {
  it("honors a reply proposal unchanged", () => {
    const decision = adjudicate(
      { tool: "reply", input: { text: "你想做什么风格？", reasonCode: "needs_goal" } },
      ctx({ userText: "随便聊聊" })
    );
    expect(decision).toMatchObject({
      action: "reply",
      source: "planner",
      overrodeModel: false,
      text: "你想做什么风格？"
    });
  });

  it("honors a clear generate_image proposal", () => {
    const decision = adjudicate(generateCall(), ctx({ userText: "做一张电商主图" }));
    expect(decision).toMatchObject({
      action: "generate_image",
      source: "planner",
      overrodeModel: false,
      prompt: "生成一张高级电商主图，主体居中，背景留白",
      assetName: "电商主图"
    });
  });

  it("overrides generate_image to reply when only attachments/references and no text", () => {
    const attach = adjudicate(generateCall(), ctx({ userText: "", hasAttachments: true }));
    expect(attach).toMatchObject({
      action: "reply",
      source: "adjudicator",
      overrodeModel: true,
      reasonCode: "attachment_or_reference_only"
    });

    const ref = adjudicate(generateCall(), ctx({ userText: "", hasReferences: true }));
    expect(ref).toMatchObject({ action: "reply", overrodeModel: true });
  });

  it("overrides generate_image to reply when the user explicitly refused generation", () => {
    const decision = adjudicate(
      generateCall(),
      ctx({ userText: "先别生成，先帮我分析一下" })
    );
    expect(decision).toMatchObject({
      action: "reply",
      source: "adjudicator",
      overrodeModel: true,
      reasonCode: "explicit_no_image"
    });
  });

  it("overrides logo request to reply when brand context is missing", () => {
    const decision = adjudicate(generateCall(), ctx({ userText: "帮我设计一个 logo" }));
    expect(decision).toMatchObject({
      action: "reply",
      source: "adjudicator",
      overrodeModel: true,
      reasonCode: "brand_missing_info"
    });
  });

  it("honors a logo request when brand context is sufficient", () => {
    const decision = adjudicate(
      generateCall(),
      ctx({ userText: "给咖啡品牌 Momo 设计一个复古 logo" })
    );
    expect(decision.action).toBe("generate_image");
    expect(decision.overrodeModel).toBe(false);
  });

  it("keeps a valid primary reference and reports nothing ignored", () => {
    const decision = adjudicate(
      generateCall({ primaryReferenceElementId: "el-1" }),
      ctx({ userText: "把这张背景换成蓝色", validatedReferenceElementIds: ["el-1", "el-2"] })
    );
    expect(decision).toMatchObject({
      action: "generate_image",
      primaryReferenceElementId: "el-1",
      ignoredReferences: []
    });
  });

  it("nulls an invalid/invented primary reference and records it as ignored", () => {
    const decision = adjudicate(
      generateCall({ primaryReferenceElementId: "el-invented" }),
      ctx({ userText: "改这张图", validatedReferenceElementIds: ["el-1"] })
    );
    expect(decision).toMatchObject({
      action: "generate_image",
      primaryReferenceElementId: null,
      ignoredReferences: ["el-invented"]
    });
  });

  it("overrides to reply when the user asks to chat/analyze first without a drawing verb", () => {
    expect(adjudicate(generateCall(), ctx({ userText: "我们先聊聊思路" }))).toMatchObject({
      action: "reply",
      source: "adjudicator",
      reasonCode: "explicit_no_image"
    });
    expect(adjudicate(generateCall(), ctx({ userText: "先分析一下这个需求" })).action).toBe(
      "reply"
    );
  });

  it("still honors generate when a drawing verb co-occurs with 先聊/先分析", () => {
    const decision = adjudicate(
      generateCall(),
      ctx({ userText: "先聊聊然后生成一张海报" })
    );
    expect(decision.action).toBe("generate_image");
  });

  it("does not brand-clarify an edit that references an existing element", () => {
    const decision = adjudicate(
      generateCall(),
      ctx({
        userText: "把这个 logo 背景改成蓝色",
        hasReferences: true,
        validatedReferenceElementIds: ["el-1"]
      })
    );
    expect(decision.action).toBe("generate_image");
  });

  it("does not treat 'vivid' as a brand/VI request", () => {
    const decision = adjudicate(
      generateCall(),
      ctx({ userText: "生成一张海报，色彩要 vivid 鲜艳" })
    );
    expect(decision.action).toBe("generate_image");
  });
});
