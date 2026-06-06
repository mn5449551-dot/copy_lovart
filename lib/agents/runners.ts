import {
  fallbackChat,
  fallbackImagePrompt,
  fallbackIntent,
  fallbackResult,
  fallbackThinking,
  fallbackTitle,
  parseAgentJson
} from "./fallbacks";
import {
  imagePromptSchema,
  intentSchema,
  resultSchema,
  thinkingSchema,
  titleSchema,
  type IntentResult,
  type PlannerToolCall,
  type ThinkingResult
} from "./schemas";
import {
  buildChatUserPrompt,
  buildImagePromptUserPrompt,
  buildIntentUserPrompt,
  buildPlannerUserPrompt,
  buildResultUserPrompt,
  buildThinkingUserPrompt,
  buildTitleUserPrompt,
  CHAT_SYSTEM_PROMPT,
  IMAGE_PROMPT_SYSTEM_PROMPT,
  INTENT_SYSTEM_PROMPT,
  PLANNER_SYSTEM_PROMPT,
  RESULT_SYSTEM_PROMPT,
  THINKING_SYSTEM_PROMPT,
  TITLE_SYSTEM_PROMPT,
  type PlannerMode
} from "./prompts";
import type {
  MessageAgentInput,
  PlannerAgentRunner,
  TextAgentRunner
} from "./types";

// Structured agents retry once on a model/JSON failure before using the
// deterministic fallback (agent-design.md §11.1: JSON + Zod + retry + fallback).
const STRUCTURED_ATTEMPTS = 2;

async function withRetry<T>(attempt: () => Promise<T>, fallback: () => T): Promise<T> {
  for (let i = 1; i <= STRUCTURED_ATTEMPTS; i += 1) {
    try {
      return await attempt();
    } catch {
      if (i >= STRUCTURED_ATTEMPTS) {
        return fallback();
      }
    }
  }

  return fallback();
}

export async function runIntentAgent(
  input: MessageAgentInput,
  runner?: TextAgentRunner
) {
  if (!runner) {
    return fallbackIntent(input);
  }

  return withRetry(
    async () =>
      parseAgentJson(
        await runner({
          agent: "intent",
          system: INTENT_SYSTEM_PROMPT,
          user: buildIntentUserPrompt(input),
          schema: intentSchema
        }),
        intentSchema
      ),
    () => fallbackIntent(input)
  );
}

export type PlannerAgentInput = {
  mode?: PlannerMode;
  text?: string | null;
  recentContext?: string | null;
  thinkingBrief?: ThinkingResult | null;
  attachmentCount?: number;
  validatedReferences?: Array<{
    elementId: string;
    name: string;
    width: number;
    height: number;
  }>;
  hasActiveTask?: boolean;
  selectedImageModel: string;
  referenceImageLimit: number;
  defaultParams?: { size?: string; aspectRatio?: string; imageSize?: string };
};

// Phase 18/19 — returns the model's single proposed tool call, or null when there
// is no usable single tool call / no runner / a transport failure, so the caller
// uses the deterministic (no-model) fallback (Phase 19 §1).
export async function runPlanner(
  input: PlannerAgentInput,
  runner?: PlannerAgentRunner
): Promise<PlannerToolCall | null> {
  if (!runner) {
    return null;
  }

  try {
    return await runner({
      system: PLANNER_SYSTEM_PROMPT,
      user: buildPlannerUserPrompt(input)
    });
  } catch {
    return null;
  }
}

export async function runThinkingAgent(
  input: { text?: string | null; intent: string; recentContext?: string | null },
  runner?: TextAgentRunner
) {
  if (!runner) {
    return fallbackThinking();
  }

  return withRetry(
    async () =>
      parseAgentJson(
        await runner({
          agent: "thinking",
          system: THINKING_SYSTEM_PROMPT,
          user: buildThinkingUserPrompt(input),
          schema: thinkingSchema
        }),
        thinkingSchema
      ),
    () => fallbackThinking()
  );
}

export async function runChatAgent(
  input: {
    text?: string | null;
    intent: "text" | "clarify" | "drawing";
    recentContext?: string | null;
  },
  runner?: TextAgentRunner
) {
  if (!runner) {
    return fallbackChat({ intent: input.intent, text: input.text });
  }

  return withRetry(
    async () => {
      const text = await runner({
        agent: "chat",
        system: CHAT_SYSTEM_PROMPT,
        user: buildChatUserPrompt(input)
      });
      const trimmed = text.trim();

      if (!trimmed) {
        throw new Error("empty_chat_reply");
      }

      return trimmed;
    },
    () => fallbackChat({ intent: input.intent, text: input.text })
  );
}

export async function runImagePromptAgent(
  input: {
    text?: string | null;
    selectedImageModel: string;
    intent: IntentResult;
    recentContext?: string | null;
    referenceSummary?: string | null;
    attachmentCount?: number;
    modelCapability?: string | null;
    thinkingBrief?: ThinkingResult | null;
  },
  runner?: TextAgentRunner
) {
  if (!runner) {
    return fallbackImagePrompt({
      userMessage: input.text,
      intent: input.intent
    });
  }

  return withRetry(
    async () =>
      parseAgentJson(
        await runner({
          agent: "imagePrompt",
          system: IMAGE_PROMPT_SYSTEM_PROMPT,
          user: buildImagePromptUserPrompt(input),
          schema: imagePromptSchema
        }),
        imagePromptSchema
      ),
    () => fallbackImagePrompt({ userMessage: input.text, intent: input.intent })
  );
}

export async function runTitleAgent(
  input: { target: "project" | "conversation"; text?: string | null },
  runner?: TextAgentRunner
) {
  if (!runner) {
    return fallbackTitle(input.target, input.text);
  }

  return withRetry(
    async () =>
      parseAgentJson(
        await runner({
          agent: "title",
          system: TITLE_SYSTEM_PROMPT,
          user: buildTitleUserPrompt(input),
          schema: titleSchema
        }),
        titleSchema
      ),
    () => fallbackTitle(input.target, input.text)
  );
}

export async function runResultAgent(
  input: {
    userMessage: string;
    generationPrompt: string;
    selectedImageModel: string;
    generatedAsset: unknown;
  },
  runner?: TextAgentRunner
) {
  if (!runner) {
    return fallbackResult();
  }

  return withRetry(
    async () =>
      parseAgentJson(
        await runner({
          agent: "result",
          system: RESULT_SYSTEM_PROMPT,
          user: buildResultUserPrompt(input),
          schema: resultSchema
        }),
        resultSchema
      ),
    () => fallbackResult()
  );
}
