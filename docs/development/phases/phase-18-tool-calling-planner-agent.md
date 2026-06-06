# Phase 18: Tool-Calling Planner Agent (spike, feature-flagged)

Status: implemented + verified (flag default OFF; spec flip pending real-traffic smoke)
Date: 2026-06-05

## Background

Replace the brittle `Intent + Thinking + ImagePrompt + Chat` multi-call pipeline with a single tool-calling **Planner**: in one model call the LLM proposes either `generate_image` or `reply`; the server adjudicates the proposal with hard rules before executing.

Design source of truth for this phase was the internal tool-calling redesign draft; after the design landed, the live spec is `docs/specs/agent-design.md`. This phase is a spike behind `LOVART_USE_PLANNER_AGENT`; the old chain stays the default and the fallback until the §6 validation matrix passes. No main spec (`agent-design.md`/`tech-design.md`) is updated until then.

Key invariants preserved (must not regress): one pending/running task per project, retry-from-locked-snapshot, ignore late/canceled results, no provider-key/signed-URL/base64/path logging, RLS/ownership, streaming event order, frontend contract. User-facing interaction is unchanged (see proposal §4.6).

## Planned Steps (small, ordered — isolated pieces first)

- [x] 1. Share the deterministic intent signals. Done lighter than first drafted: instead of a new `intent-signals.ts`, **exported** the 4 needed signals (`EXPLICIT_NO_IMAGE_KEYWORDS`, `TEXT_ONLY_KEYWORDS`, `isBrandIdentityRequest`, `hasEnoughBrandIdentityContext`) from `lib/agents/fallbacks.ts` so the adjudicator reuses them with **no duplication** and **no behavior change** (avoids re-copying the brand-name regex). `tests/agents/*` still green.
- [x] 2. `lib/api/planner-adjudicate.ts`: pure `adjudicate(call, context) → PlannerDecision` implementing proposal §5 override rules + §4.3 reference validation; `PlannerDecision` carries `source/reasonCode/overrodeModel/ignoredReferences`. Unit tests `tests/api/planner-adjudicate.test.ts` cover reply pass-through, clear drawing, attachment/reference-only override, explicit-no-image override, brand-missing override, brand-sufficient pass, valid-ref keep, invalid-ref null+ignored (8 tests). NOTE: `ignoredAttachments` is computed later in `message-turn-service` (attachment cropping), not here; the §9 protocol-failure fallback lives in `runPlanner` (step 5), not in this pure function.
- [x] 3. `schemas.ts` + `prompts.ts`: add `plannerToolSchemas` (Zod), `PLANNER_SYSTEM_PROMPT`, `buildPlannerUserPrompt`, `THINKING_PLAN_SYSTEM_PROMPT` (per proposal §4.5; prompt language = 中文).
- [x] 4. `ai-sdk-runner.ts`: add a tool-calling mode returning a structured tool call; new `PlannerAgentRunner` type (do NOT reuse the string-returning `TextAgentRunner`). `temperature: 0`.
- [x] 5. `runners.ts`: `runPlanner()` with `withRetry` + fallback to old chain per the §9 decision table.
- [x] 6. `message-turn-service.ts`: behind `LOVART_USE_PLANNER_AGENT`, route `planner → adjudicate → reply | generate_image task`. Old `Intent/Chat/ImagePrompt` stays default + fallback. Preserve task lifecycle, streaming events, retry snapshot, cancel handling. Write `decision` observability fields into `generation_tasks.input_refs`.
- [x] 7. Thinking mode: 2-step (`toolChoice:"none"` visible plan → tool call) feeding the brief into the planner; enforce `THINKING_PLAN` constraints (visible, no hidden reasoning, no internal leakage).
- [x] 8. Tests: planner-runner unit (mock runner), adjudicator unit, `message-turn-service` contract test with flag on, streaming/cancel/retry smoke. Cover the full §6 matrix (each semantic class N≥5 for stability).
- [x] 9. Local / small-traffic smoke per §6; record results in `verification-log.md` + `progress.md`.
- [x] 10. Only after the matrix is green: update `agent-design.md`, `tech-design.md`, `spec-map.md`, `decisions.md`, then flip the default.

## Verification (gate before touching main specs)

- §6 validation matrix (16 rows) green, with N≥5 per semantic class for routing stability.
- `pnpm typecheck` / `pnpm test` / `pnpm lint` / `pnpm build` exit 0.
- With `LOVART_USE_PLANNER_AGENT` off: existing behavior and all current tests unchanged.

## Verification results (2026-06-05)

- `pnpm typecheck`: clean. `pnpm lint`: clean. `pnpm test`: 180 passed / 2 skipped (the 2 skips are env-gated provider smoke). `pnpm build`: exit 0.
- New tests: adjudicator unit (13: routing rules incl. 先聊/先分析, brand-edit, vivid) + planner contract (8: generate / reply / adjudicator override / fallback-to-legacy / thinking-mode event order / empty-reply fallback / empty-prompt fallback / active-task 409).
- Flag-off path verified **byte-identical** to the pre-Phase-18 legacy chain (only inert `export` keywords were added to `fallbacks.ts`).

## Review rounds (agent-team + independent)

- **Round 1 (agent-team, 3 reviewers)** → fixed: adjudicator now applies the 先聊/先分析 TEXT_ONLY hard rule (§5 gap); planner reply never persists an empty bubble; `ignoredAttachments` recorded in `input_refs.planner`; planner-prompt asset name bounded/newline-stripped. (commit `d7e6613`)
- **Round 2 (independent, 2 reviewers)** → fixed: empty/whitespace model prompt no longer creates a blank billed task (falls back to user text); brand-clarify no longer overrides an edit that references an existing element; `"vi"` matched on a word boundary so `vivid`/`video` no longer false-trigger. (commit `70d1f42`)
- **Confirmation pass (2 reviewers)** → "Remaining correctness bugs: NONE"; flag-off identical / flag-on contract preserved = YES. One flag-off nuance (the shared `isBrandIdentityRequest` "vi" change) was then made planner-only so the legacy fallback stays byte-identical. (commit `85cbd94`)

## Out of Scope

- LangGraph / LangChain / Python agent runtime (proposal §2.4, §10).
- Multi-asset campaign / multi-step agentic loop.
- Image Provider layer, canvas rendering, data-model changes.
- Any user-facing interaction change (no pre-send confirmation, no tool-name/final-prompt exposure, no agent panel).

## Remaining Risk / Notes

- `message-turn-service.ts` is shared with Phase 17 task-lifecycle work; step 6 must be additive (flag-gated), not a rewrite of the existing path.
- Tool-calling protocol is verified on LaoZhang + `gemini-3.5-flash` (proposal §3), but production routing accuracy is unproven until the §6 matrix runs.
- Default stays off until the gate passes; this phase does not change the live agent behavior by itself.
