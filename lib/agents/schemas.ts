import { z } from "zod";

export const intentSchema = z.object({
  intent: z.enum(["drawing", "text", "clarify"]),
  reason: z.string(),
  assetName: z.string(),
  imagePromptDraft: z.string()
});

export const thinkingSchema = z.object({
  summary: z.string(),
  steps: z.array(z.string()).min(2).max(4)
});

export const imagePromptSchema = z.object({
  assetName: z.string(),
  prompt: z.string(),
  negativePrompt: z.string(),
  suggestedParams: z.object({
    size: z.string(),
    aspectRatio: z.string(),
    imageSize: z.string()
  }),
  referenceInstructions: z.string()
});

export const titleSchema = z.object({
  title: z.string()
});

export const resultSchema = z.object({
  message: z.string(),
  suggestions: z.array(z.string()).min(2).max(3)
});

export type IntentResult = z.infer<typeof intentSchema>;
export type ThinkingResult = z.infer<typeof thinkingSchema>;
export type ImagePromptResult = z.infer<typeof imagePromptSchema>;
export type TitleResult = z.infer<typeof titleSchema>;
export type ResultAgentResult = z.infer<typeof resultSchema>;

// Phase 18 — tool-calling Planner (docs/specs/agent-redesign-tool-calling.md §4.1).
// The model proposes exactly one of these tools; the server adjudicates (§5).
// Params are lenient: the model may omit fields, and the server/request-mapping
// applies per-model defaults, so a partial params object must not force a fallback.
export const generateImageToolSchema = z.object({
  prompt: z.string(),
  assetName: z.string(),
  params: z
    .object({
      size: z.string().optional(),
      aspectRatio: z.string().optional(),
      imageSize: z.string().optional()
    })
    .optional(),
  primaryReferenceElementId: z.string().nullable().optional(),
  reasonCode: z.string().optional()
});

export const replyToolSchema = z.object({
  text: z.string(),
  reasonCode: z.string().optional()
});

export type GenerateImageToolInput = z.infer<typeof generateImageToolSchema>;
export type ReplyToolInput = z.infer<typeof replyToolSchema>;

export type PlannerToolCall =
  | { tool: "generate_image"; input: GenerateImageToolInput }
  | { tool: "reply"; input: ReplyToolInput };
