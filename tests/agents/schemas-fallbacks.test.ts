import { describe, expect, it } from "vitest";
import {
  fallbackImagePrompt,
  fallbackIntent,
  fallbackTitle,
  parseAgentJson
} from "@/lib/agents/fallbacks";
import { normalizeAssetName } from "@/lib/agents/asset-naming";
import {
  imagePromptSchema,
  intentSchema,
  resultSchema,
  thinkingSchema,
  titleSchema
} from "@/lib/agents/schemas";
import { CHAT_SYSTEM_PROMPT, RESULT_SYSTEM_PROMPT } from "@/lib/agents/prompts";

describe("text Agent schemas and fallbacks", () => {
  it("validates structured Agent outputs", () => {
    expect(
      intentSchema.parse({
        intent: "drawing",
        reason: "用户要生成海报",
        assetName: "海报",
        imagePromptDraft: "生成一张品牌海报"
      })
    ).toMatchObject({ intent: "drawing" });

    expect(
      thinkingSchema.parse({
        summary: "我会整理目标并生成执行计划。",
        steps: ["识别目标", "整理画面", "生成后建议"]
      })
    ).toMatchObject({ steps: expect.any(Array) });

    expect(
      imagePromptSchema.parse({
        assetName: "主图",
        prompt: "生成电商产品主图",
        negativePrompt: "",
        suggestedParams: {
          size: "2048x2048",
          aspectRatio: "1:1",
          imageSize: "2K"
        },
        referenceInstructions: ""
      })
    ).toMatchObject({ assetName: "主图" });

    expect(titleSchema.parse({ title: "电商主图" })).toEqual({
      title: "电商主图"
    });
    expect(
      resultSchema.parse({
        message: "已生成一张简洁主图。",
        suggestions: ["换背景", "加标题"]
      })
    ).toMatchObject({ suggestions: ["换背景", "加标题"] });
  });

  it("extracts the first JSON object from model text", () => {
    const parsed = parseAgentJson(
      '前缀 {"intent":"text","reason":"用户先聊","assetName":"","imagePromptDraft":""} 后缀',
      intentSchema
    );

    expect(parsed).toMatchObject({ intent: "text", reason: "用户先聊" });
  });

  it("falls back deterministically for intent, image prompt, and titles", () => {
    expect(
      fallbackIntent({
        text: "帮我生成一张促销海报",
        attachmentPaths: [],
        referenceElementIds: []
      })
    ).toMatchObject({
      intent: "drawing",
      assetName: "促销海报",
      imagePromptDraft: "帮我生成一张促销海报"
    });

    expect(
      fallbackIntent({
        text: "先不要生成，帮我分析一下",
        attachmentPaths: [],
        referenceElementIds: []
      })
    ).toMatchObject({ intent: "text" });

    expect(
      fallbackIntent({
        text: "",
        attachmentPaths: ["owner/attachments/a.png"],
        referenceElementIds: []
      })
    ).toMatchObject({ intent: "clarify" });

    expect(
      fallbackImagePrompt({
        userMessage: "生成产品图",
        intent: {
          intent: "drawing",
          reason: "fallback",
          assetName: "产品图",
          imagePromptDraft: "生成一张干净产品图"
        }
      })
    ).toMatchObject({ assetName: "产品图", prompt: "生成一张干净产品图" });

    expect(fallbackTitle("project", "   ")).toEqual({ title: "Untitled" });
    expect(fallbackTitle("conversation", "   ")).toEqual({ title: "新对话" });
  });

  it("routes clear drawing, attachment-only clarify, and explicit no-image text requests", () => {
    expect(
      fallbackIntent({
        text: "直接画一只猫",
        attachmentPaths: [],
        referenceElementIds: []
      })
    ).toMatchObject({ intent: "drawing" });

    expect(
      fallbackIntent({
        text: "",
        attachmentPaths: ["owner/attachments/cat.png"],
        referenceElementIds: []
      })
    ).toMatchObject({ intent: "clarify" });

    expect(
      fallbackIntent({
        text: "不要出图，先帮我分析这个风格",
        attachmentPaths: [],
        referenceElementIds: []
      })
    ).toMatchObject({ intent: "text" });
  });

  it("clarifies underspecified logo and brand identity requests without blocking complete logo briefs", () => {
    expect(
      fallbackIntent({
        text: "我要设计logo",
        attachmentPaths: [],
        referenceElementIds: []
      })
    ).toMatchObject({ intent: "clarify" });

    expect(
      fallbackIntent({
        text: "设计一个品牌Logo套系",
        attachmentPaths: [],
        referenceElementIds: []
      })
    ).toMatchObject({ intent: "clarify" });

    expect(
      fallbackIntent({
        text: "给咖啡品牌 Momo 设计一个复古 logo",
        attachmentPaths: [],
        referenceElementIds: []
      })
    ).toMatchObject({
      intent: "drawing",
      imagePromptDraft: "给咖啡品牌 Momo 设计一个复古 logo"
    });

    expect(
      fallbackIntent({
        text: "不要生成，先分析logo方向",
        attachmentPaths: [],
        referenceElementIds: []
      })
    ).toMatchObject({ intent: "text" });
  });

  it("prioritizes explicit drawing goals in mixed analysis requests", () => {
    expect(
      fallbackIntent({
        text: "先分析再帮我画猫",
        attachmentPaths: [],
        referenceElementIds: []
      })
    ).toMatchObject({
      intent: "drawing",
      imagePromptDraft: "先分析再帮我画猫"
    });

    expect(
      fallbackIntent({
        text: "先不要生成，帮我分析一下",
        attachmentPaths: [],
        referenceElementIds: []
      })
    ).toMatchObject({ intent: "text" });

    expect(
      fallbackIntent({
        text: "不要出图，先帮我分析这个风格",
        attachmentPaths: [],
        referenceElementIds: []
      })
    ).toMatchObject({ intent: "text" });
  });

  it("normalizes asset names into short noun phrases while preserving explicit titles", () => {
    expect(
      normalizeAssetName({
        userMessage: "给我画一只猫",
        fallback: "生成图片"
      })
    ).toBe("小猫");
    expect(
      normalizeAssetName({
        userMessage: "生成一只小狗",
        fallback: "生成图片"
      })
    ).toBe("小狗");
    expect(
      normalizeAssetName({
        userMessage: "做一张母亲节海报",
        fallback: "生成图片"
      })
    ).toBe("母亲节海报");
    expect(
      normalizeAssetName({
        userMessage: "这张作品名叫「月光猫咪」，帮我生成一版",
        fallback: "生成图片"
      })
    ).toBe("月光猫咪");
    expect(
      normalizeAssetName({
        userMessage: "给我画猫",
        candidate: "给我画猫",
        fallback: "生成图片"
      })
    ).not.toMatch(/给我|画/);
  });

  it("constrains visible chat and result replies to the supported Markdown subset", () => {
    expect(CHAT_SYSTEM_PROMPT).toContain("受控 Markdown 子集");
    expect(CHAT_SYSTEM_PROMPT).toContain("不要输出 HTML");
    expect(CHAT_SYSTEM_PROMPT).toContain("inline code");

    expect(RESULT_SYSTEM_PROMPT).toContain("你可以继续：");
    expect(RESULT_SYSTEM_PROMPT).toContain("受控 Markdown 子集");
    expect(RESULT_SYSTEM_PROMPT).toContain("不要输出 HTML");
  });
});
