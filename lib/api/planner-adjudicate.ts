import {
  BRAND_IDENTITY_KEYWORDS,
  DRAWING_KEYWORDS,
  EXPLICIT_NO_IMAGE_KEYWORDS,
  TEXT_ONLY_KEYWORDS,
  hasEnoughBrandIdentityContext
} from "@/lib/agents/fallbacks";
import type { GenerateImageToolInput, PlannerToolCall } from "@/lib/agents/schemas";

// Phase 18 (docs/specs/agent-redesign-tool-calling.md §5): the Planner model only
// *proposes* a tool call; the server adjudicates it with deterministic hard rules
// before anything is executed. This adjudicator never invents a generation — it
// only honors a reply, downgrades an unsafe generate_image into a reply, or
// constrains references to the server-validated set.

export type PlannerImageParams = GenerateImageToolInput["params"];

export type AdjudicateContext = {
  userText: string;
  hasAttachments: boolean;
  hasReferences: boolean;
  // The reference element ids the server already validated + snapshotted this turn.
  validatedReferenceElementIds: string[];
};

export type PlannerDecision = {
  action: "reply" | "generate_image";
  // "fallback" = derived deterministically (no model) when the Planner produced
  // no usable tool call (Phase 19 §1).
  source: "planner" | "adjudicator" | "fallback";
  reasonCode: string;
  overrodeModel: boolean;
  // action === "reply"
  text?: string;
  // action === "generate_image"
  prompt?: string;
  assetName?: string;
  params?: PlannerImageParams;
  primaryReferenceElementId?: string | null;
  ignoredReferences?: string[];
};

// Deterministic clarify copy used when the server overrides a generate_image
// proposal into a reply. Kept aligned with the copy in lib/agents/fallbacks.ts.
const CLARIFY_REFERENCE_ONLY = "我在，请描述你希望如何处理这张图片。";
const CLARIFY_EXPLICIT_NO_IMAGE = "好的，我们先聊。你希望我先帮你分析或确认哪些点？";
const CLARIFY_BRAND =
  "请补充 3 点：品牌名称/行业、目标风格/调性、使用场景或必须出现的文字。";

function hasExplicitNoImage(text: string) {
  return EXPLICIT_NO_IMAGE_KEYWORDS.some((keyword) => text.includes(keyword));
}

function hasTextOnlyIntent(text: string) {
  return TEXT_ONLY_KEYWORDS.some((keyword) => text.includes(keyword));
}

function hasDrawingKeyword(text: string) {
  return DRAWING_KEYWORDS.some((keyword) => text.includes(keyword));
}

// Planner-only brand check (the shared legacy fallback intentionally stays as a
// plain substring match). Short Latin tokens (e.g. "vi") use a word boundary so
// they don't match inside unrelated English words (video / vivid / service).
function isBrandRequest(text: string) {
  const normalized = text.toLowerCase();

  return BRAND_IDENTITY_KEYWORDS.some((keyword) => {
    const lower = keyword.toLowerCase();

    if (/^[a-z]+$/.test(lower) && lower.length <= 2) {
      return new RegExp(`\\b${lower}\\b`).test(normalized);
    }

    return normalized.includes(lower);
  });
}

export function adjudicate(
  call: PlannerToolCall,
  context: AdjudicateContext
): PlannerDecision {
  const text = context.userText.trim();

  // A reply proposal is always safe to honor.
  if (call.tool === "reply") {
    return {
      action: "reply",
      source: "planner",
      reasonCode: call.input.reasonCode ?? "model_reply",
      overrodeModel: false,
      text: call.input.text
    };
  }

  // The model proposed generate_image — apply override hard rules in priority order.

  // 1. Only attachments / references, no text target → clarify.
  if (!text && (context.hasAttachments || context.hasReferences)) {
    return overrideToReply("attachment_or_reference_only", CLARIFY_REFERENCE_ONLY);
  }

  // 2. User explicitly asked not to generate, or asked to chat/analyze first
  //    ("先聊 / 先分析") without any drawing verb → reply (§5; mirrors fallbackIntent).
  if (hasExplicitNoImage(text) || (hasTextOnlyIntent(text) && !hasDrawingKeyword(text))) {
    return overrideToReply("explicit_no_image", CLARIFY_EXPLICIT_NO_IMAGE);
  }

  // 3. From-scratch brand / logo request missing key context → clarify. Skip this
  //    when the turn references an existing element — that's an edit, not a new
  //    brand design, and must not be force-clarified.
  if (
    !context.hasReferences &&
    isBrandRequest(text) &&
    !hasEnoughBrandIdentityContext(text)
  ) {
    return overrideToReply("brand_missing_info", CLARIFY_BRAND);
  }

  // 4. Honor generate_image, but constrain the primary reference to the
  //    server-validated set — the model cannot invent or rewrite references.
  const proposedRef = call.input.primaryReferenceElementId ?? null;
  const refValid =
    proposedRef != null && context.validatedReferenceElementIds.includes(proposedRef);
  const ignoredReferences = proposedRef != null && !refValid ? [proposedRef] : [];

  return {
    action: "generate_image",
    source: "planner",
    reasonCode: call.input.reasonCode ?? "model_generate",
    overrodeModel: false,
    prompt: call.input.prompt,
    assetName: call.input.assetName,
    params: call.input.params,
    primaryReferenceElementId: refValid ? proposedRef : null,
    ignoredReferences
  };
}

function overrideToReply(reasonCode: string, text: string): PlannerDecision {
  return {
    action: "reply",
    source: "adjudicator",
    reasonCode,
    overrodeModel: true,
    text
  };
}
