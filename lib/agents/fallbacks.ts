import type { z } from "zod";
import type {
  ImagePromptResult,
  IntentResult,
  TitleResult
} from "./schemas";
import type { MessageAgentInput } from "./types";
import { deriveCompactLabel, normalizeAssetName } from "./asset-naming";

export const DRAWING_KEYWORDS = [
  "生成",
  "设计",
  "制作",
  "画",
  "绘制",
  "修改",
  "扩展",
  "换风格",
  "做成海报"
];
export const EXPLICIT_NO_IMAGE_KEYWORDS = [
  "不要生成",
  "不要出图",
  "不要画",
  "不用生成",
  "不用画",
  "无需生成",
  "无需画",
  "不生成",
  "别生成",
  "别画",
  "先不生成",
  "先别生成",
  "不画"
];
export const TEXT_ONLY_KEYWORDS = ["先聊", "先分析"];
export const BRAND_IDENTITY_KEYWORDS = [
  "logo",
  "标志",
  "商标",
  "品牌视觉",
  "视觉识别",
  "品牌形象",
  "品牌套系",
  "logo套系",
  "vi"
];
const INDUSTRY_KEYWORDS = [
  "咖啡",
  "餐饮",
  "教育",
  "科技",
  "服装",
  "美妆",
  "母婴",
  "宠物",
  "健身",
  "医疗",
  "金融",
  "餐厅",
  "奶茶",
  "酒店",
  "民宿",
  "工作室",
  "电商",
  "食品",
  "烘焙",
  "鲜花",
  "花店",
  "珠宝",
  "家居",
  "文创",
  "游戏",
  "摄影",
  "咨询"
];
const STYLE_TONE_KEYWORDS = [
  "复古",
  "极简",
  "现代",
  "高端",
  "可爱",
  "活泼",
  "专业",
  "科技感",
  "温暖",
  "清新",
  "国潮",
  "赛博",
  "手绘",
  "扁平",
  "几何",
  "优雅",
  "奢华",
  "亲和",
  "年轻",
  "商务",
  "潮流",
  "日式",
  "中式"
];

export function parseAgentJson<T>(text: string, schema: z.ZodType<T>) {
  const json = extractFirstJsonObject(text);

  if (!json) {
    throw new Error("agent_json_not_found");
  }

  return schema.parse(JSON.parse(json));
}

export function fallbackIntent(input: MessageAgentInput): IntentResult {
  const text = normalizeText(input.text);
  const hasAttachments = (input.attachmentPaths ?? []).length > 0;
  const hasReferences = (input.referenceElementIds ?? []).length > 0;
  const hasDrawingKeyword = DRAWING_KEYWORDS.some((keyword) => text.includes(keyword));
  const hasTextOnlyKeyword = TEXT_ONLY_KEYWORDS.some((keyword) => text.includes(keyword));

  if (EXPLICIT_NO_IMAGE_KEYWORDS.some((keyword) => text.includes(keyword))) {
    return {
      intent: "text",
      reason: "Keyword fallback",
      assetName: "",
      imagePromptDraft: ""
    };
  }

  if (hasTextOnlyKeyword && !hasDrawingKeyword) {
    return {
      intent: "text",
      reason: "Keyword fallback",
      assetName: "",
      imagePromptDraft: ""
    };
  }

  if (isBrandIdentityRequest(text) && !hasEnoughBrandIdentityContext(text)) {
    return {
      intent: "clarify",
      reason: "Brand identity request missing key context",
      assetName: "",
      imagePromptDraft: ""
    };
  }

  if (hasDrawingKeyword) {
    return {
      intent: "drawing",
      reason: "Keyword fallback",
      assetName: normalizeAssetName({ userMessage: text, fallback: "生成图片" }),
      imagePromptDraft: text
    };
  }

  if (hasTextOnlyKeyword) {
    return {
      intent: "text",
      reason: "Keyword fallback",
      assetName: "",
      imagePromptDraft: ""
    };
  }

  if (!text && (hasAttachments || hasReferences)) {
    return {
      intent: "clarify",
      reason: "Keyword fallback",
      assetName: "",
      imagePromptDraft: ""
    };
  }

  return {
    intent: "clarify",
    reason: "Keyword fallback",
    assetName: "",
    imagePromptDraft: ""
  };
}

export function fallbackImagePrompt(input: {
  userMessage?: string | null;
  intent: IntentResult;
}): ImagePromptResult {
  const prompt = input.intent.imagePromptDraft || normalizeText(input.userMessage);

  return {
    assetName: normalizeAssetName({
      userMessage: input.userMessage,
      candidate: input.intent.assetName,
      fallback: "生成图片"
    }),
    prompt,
    negativePrompt: "",
    suggestedParams: {
      size: "",
      aspectRatio: "",
      imageSize: ""
    },
    referenceInstructions: ""
  };
}

export function fallbackTitle(
  target: "project" | "conversation",
  text?: string | null
): TitleResult {
  const normalized = normalizeText(text);

  if (!normalized) {
    return { title: target === "project" ? "Untitled" : "新对话" };
  }

  const derived = deriveCompactLabel(normalized);

  if (derived) {
    return { title: derived };
  }

  return {
    title: normalized
      .replace(/^帮我|^生成一张|^生成|^做一个|^制作/g, "")
      .replace(/[，。,.!！?？]/g, "")
      .slice(0, 18) || (target === "project" ? "Untitled" : "新对话")
  };
}

export function fallbackThinking() {
  return {
    summary: "我会先整理你的目标，再给出清晰的处理方向。",
    steps: ["识别目标", "整理需求", "给出下一步"]
  };
}

export function fallbackChat(
  input:
    | "text"
    | "clarify"
    | "drawing"
    | { intent: "text" | "clarify" | "drawing"; text?: string | null }
) {
  const intent = typeof input === "string" ? input : input.intent;
  const text = typeof input === "string" ? "" : normalizeText(input.text);

  if (intent === "clarify") {
    if (isBrandIdentityRequest(text)) {
      return "请补充 3 点：品牌名称/行业、目标风格/调性、使用场景或必须出现的文字。";
    }

    return "我在，请描述你希望如何处理这张图片。";
  }

  return "我在，请描述你想生成的画面。";
}

export function fallbackResult() {
  return {
    message: "已生成完成，可继续描述想调整的方向。",
    suggestions: ["调整背景", "改变风格", "继续细化"]
  };
}

function extractFirstJsonObject(text: string) {
  const start = text.indexOf("{");

  if (start === -1) {
    return null;
  }

  let depth = 0;
  let inString = false;
  let escaped = false;

  for (let index = start; index < text.length; index += 1) {
    const char = text[index];

    if (escaped) {
      escaped = false;
      continue;
    }

    if (char === "\\") {
      escaped = true;
      continue;
    }

    if (char === '"') {
      inString = !inString;
      continue;
    }

    if (inString) {
      continue;
    }

    if (char === "{") {
      depth += 1;
    }

    if (char === "}") {
      depth -= 1;

      if (depth === 0) {
        return text.slice(start, index + 1);
      }
    }
  }

  return null;
}

function normalizeText(value: unknown) {
  return typeof value === "string" ? value.trim() : "";
}

export function isBrandIdentityRequest(text: string) {
  const normalized = text.toLowerCase();

  return BRAND_IDENTITY_KEYWORDS.some((keyword) =>
    normalized.includes(keyword.toLowerCase())
  );
}

export function hasEnoughBrandIdentityContext(text: string) {
  return hasBrandName(text) && hasIndustryOrBusiness(text) && hasStyleOrTone(text);
}

function hasBrandName(text: string) {
  if (/[「『“"][^」』”"]{1,24}[」』”"]/.test(text)) {
    return true;
  }

  if (/(品牌名|品牌名称|品牌名字|名称|名字)\s*(叫|是|为|:|：)?\s*[\u4e00-\u9fa5A-Za-z0-9_-]{2,24}/.test(text)) {
    return true;
  }

  const latinTokens = text.match(/[A-Za-z][A-Za-z0-9_-]{1,}/g) ?? [];

  return latinTokens.some((token) => !["logo", "vi"].includes(token.toLowerCase()));
}

function hasIndustryOrBusiness(text: string) {
  return INDUSTRY_KEYWORDS.some((keyword) => text.includes(keyword));
}

function hasStyleOrTone(text: string) {
  return STYLE_TONE_KEYWORDS.some((keyword) => text.includes(keyword));
}
