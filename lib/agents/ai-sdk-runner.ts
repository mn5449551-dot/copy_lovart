import { createOpenAI } from "@ai-sdk/openai";
import { generateObject, generateText, tool } from "ai";
import {
  generateImageToolSchema,
  replyToolSchema,
  type PlannerToolCall
} from "./schemas";
import type { PlannerAgentRunner, TextAgentRunner } from "./types";

const DEFAULT_TEXT_MODEL = "gemini-3.5-flash";

function resolveModel() {
  const apiKey = process.env.LAOZHANG_API_KEY;
  const baseURL = process.env.LAOZHANG_BASE_URL;
  const modelName = process.env.TEXT_MODEL || DEFAULT_TEXT_MODEL;

  if (!apiKey || !baseURL) {
    return null;
  }

  return createOpenAI({ apiKey, baseURL }).chat(modelName);
}

export function createAiSdkTextAgentRunner(): TextAgentRunner | null {
  const model = resolveModel();

  if (!model) {
    return null;
  }

  return async (request) => {
    if (request.schema) {
      const { object } = await generateObject({
        model,
        schema: request.schema,
        system: request.system,
        prompt: request.user
      });

      return JSON.stringify(object);
    }

    const { text } = await generateText({
      model,
      system: request.system,
      prompt: request.user
    });

    return text;
  };
}

// Phase 18 — tool-calling Planner runner. Returns the single chosen tool call, or
// null when the model produced no usable single tool call (no/multiple calls or
// an input that fails its schema) so the caller can fall back to the legacy chain.
export function createAiSdkPlannerRunner(): PlannerAgentRunner | null {
  const model = resolveModel();

  if (!model) {
    return null;
  }

  const tools = {
    generate_image: tool({
      description: "用户想生成/绘制/设计/修改图片时调用",
      inputSchema: generateImageToolSchema
    }),
    reply: tool({
      description: "闲聊/提问/需求不清需要追问时调用",
      inputSchema: replyToolSchema
    })
  };

  return async (request) => {
    const result = await generateText({
      model,
      system: request.system,
      prompt: request.user,
      tools,
      toolChoice: "required",
      temperature: 0
    });

    return normalizePlannerToolCall(result.toolCalls);
  };
}

function normalizePlannerToolCall(toolCalls: unknown): PlannerToolCall | null {
  // Exactly one tool call is required; no call / multiple calls → fallback (§9).
  if (!Array.isArray(toolCalls) || toolCalls.length !== 1) {
    return null;
  }

  const call = toolCalls[0] as { toolName?: string; input?: unknown; args?: unknown };
  const input = call.input ?? call.args;

  if (call.toolName === "generate_image") {
    const parsed = generateImageToolSchema.safeParse(input);
    return parsed.success ? { tool: "generate_image", input: parsed.data } : null;
  }

  if (call.toolName === "reply") {
    const parsed = replyToolSchema.safeParse(input);
    return parsed.success ? { tool: "reply", input: parsed.data } : null;
  }

  return null;
}
