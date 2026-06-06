import type { z } from "zod";
import type { PlannerToolCall } from "./schemas";

export type TextAgentName =
  | "intent"
  | "thinking"
  | "chat"
  | "imagePrompt"
  | "title"
  | "result";

export type TextAgentRunnerRequest = {
  agent: TextAgentName;
  system: string;
  user: string;
  schema?: z.ZodType;
};

export type TextAgentRunner = (request: TextAgentRunnerRequest) => Promise<string>;

// Phase 18 — the Planner uses tool-calling, so its runner returns a structured
// tool call (or null when no single usable tool call came back → server falls
// back to the legacy chain, per agent-redesign-tool-calling.md §9).
export type PlannerAgentRunnerRequest = {
  system: string;
  user: string;
};

export type PlannerAgentRunner = (
  request: PlannerAgentRunnerRequest
) => Promise<PlannerToolCall | null>;

export type MessageAgentInput = {
  text?: string | null;
  attachmentPaths?: string[];
  referenceElementIds?: string[];
  recentContext?: string | null;
};
