# Phase 19: Planner as default + dual-mode (fast / thinking) + consistent thinking

Status: done (all acceptance criteria A1–A16 verified; 2 clean review rounds)
Date: 2026-06-05
Builds on: Phase 18 (`phase-18-tool-calling-planner-agent.md`) and the internal tool-calling redesign draft; live spec is `docs/specs/agent-design.md`.

## Background / decisions (confirmed with product owner)

1. **Planner is the active default**, not behind an off-by-default flag. The old 4-stage chain (Intent → Thinking → Chat → ImagePrompt) is removed from the runtime. Rollback is via git checkpoints, not a runtime flag.
2. **No legacy fallback.** When the Planner returns no usable tool call (protocol/transport failure), fall back to a **deterministic** path (keyword heuristics `fallbackIntent` / `fallbackImagePrompt` / `fallbackChat`, which never call a model) — NOT the old LLM chain.
3. **Two Planner modes with different clarify thresholds:**
   - **fast (non-thinking):** if the user has a clear creative goal, generate with sensible defaults; do not over-ask. Only the server hard rules clarify.
   - **thinking:** if the goal/direction is not clear enough, prefer to clarify first (purpose, style, subject, required text…). "Think before acting."
   - Server hard rules are identical in both modes.
4. **Thinking content must be consistent with the decision.** In thinking mode the visible plan is produced **after** the decision, so when the turn will clarify, the plan reads "需求还比较模糊，我会先确认 …", never "我来生成…" followed by a clarify.

## Target flow

**fast (non-thinking):**
```
Planner(fast) → adjudicate → reply | generate_image    (1 model call; deterministic fallback if Planner null)
```

**thinking:**
```
Planner(thinking) → adjudicate → decision
  → Thinking Agent(intent = decision)  → plan consistent with decision
  → emit thinking-done(plan)
  → reply | generate_image            (2 model calls; deterministic fallback if Planner null)
```

Event order is unchanged from Phase 18: `turn-created → [thinking-started → thinking-done] → task-created | text-done | clarify-done`.

## Implementation steps

- [x] 1. Remove the `LOVART_USE_PLANNER_AGENT` gate and the legacy LLM chain (`runIntentAgent`/`runChatAgent`/`runImagePromptAgent` usage) from `createMessageTurn`. Planner is the sole LLM path. On `runPlanner` → null, use a deterministic fallback built from `fallbackIntent` + `fallbackImagePrompt` / `fallbackChat` (no model call).
- [x] 2. Pass `mode: "fast" | "thinking"` into `runPlanner` / `buildPlannerUserPrompt`; the system/user prompt sets the clarify threshold per mode. Keep `adjudicate()` hard rules mode-independent.
- [x] 3. Reorder the thinking path: run Planner first → adjudicate → then `runThinkingAgent` with the decided intent (`drawing` if generate, `clarify`/`text` if reply) so the plan matches; emit `thinking-done` after; then route.
- [x] 4. Keep `route-context` always providing the planner runner (no flag). Keep `createAiSdkPlannerRunner`.
- [x] 5. Rewrite/extend tests: convert the legacy message-turn tests to the planner flow; add tests for fast-vs-thinking clarify difference, consistent thinking content, and the deterministic fallback. Remove the now-dead flag handling in `message-turn-planner.test.ts`.
- [x] 6. typecheck / test / lint / build green.

## Acceptance criteria (each must be verified, ideally by a test)

**Routing / clarify behavior**
- A1. **fast + clear goal** ("做一张电商主图") → `generate_image`, no clarify.
- A2. **fast + vague-but-has-goal** ("做张海报", no style/subject details) → `generate_image` with defaults, **no clarify**.
- A3. **thinking + vague/ambiguous goal** ("帮我做点东西" / "做张海报但不确定方向") → **clarify** (`reply`), asking the key missing points.
- A4. **thinking + clear goal** ("给咖啡品牌 Momo 设计复古 logo") → `generate_image`, no clarify.
- A5. **Both modes, hard cases always clarify:** only-attachment-no-text → clarify; "不要生成/先聊/先分析" → reply; from-scratch logo missing brand name/industry/style → clarify.

**Consistent thinking content**
- A6. **thinking + decision=clarify** → the persisted `thinking_content` plan expresses "需求模糊 / 先确认关键信息" (not a generation plan). Concretely: the thinking summary/steps reflect clarification, and the assistant reply is the clarify question.
- A7. **thinking + decision=generate** → the thinking plan describes how it will generate (not a clarify).
- A8. There is **no path** where thinking content says it will generate but the turn then clarifies, or vice versa.

**No legacy, Planner default**
- A9. There is **no** `LOVART_USE_PLANNER_AGENT` flag controlling the path; the Planner runs whenever a planner runner is configured.
- A10. The legacy LLM 4-stage (`runIntentAgent`/`runChatAgent`/`runImagePromptAgent`) is **not** invoked in the normal turn flow.
- A11. **Planner-null (model failure)** → a deterministic result (no crash, no empty turn): drawing-keyword text → a task from the deterministic prompt; otherwise a deterministic reply. No model call in this fallback.

**Preserved guardrails (no regression)**
- A12. One pending/running task per project (pre-check + DB unique-index 409); retry reuses the locked snapshot; canceled/late results ignored.
- A13. Assistant placeholder lifecycle, streaming event set/types/payloads/order unchanged; frontend contract unchanged (no new event, dialog, tool-name/prompt exposure).
- A14. No secret/signed-URL/base64/path logging; provider key stays server-side; `adjudicate()` remains the security boundary (prompt injection cannot bypass the hard rules).
- A15. Reply never persists an empty bubble; `generate_image` never persists an empty/whitespace prompt; `primaryReferenceElementId` constrained to the validated set.

**Gate**
- A16. `pnpm typecheck`, `pnpm lint`, `pnpm build` exit 0; `pnpm test` green with the new + rewritten tests covering A1–A15.

## Verification (agent team, ≥2 rounds)

After implementation, dispatch the review team to check **each acceptance criterion** A1–A16 against the real code (and tests), hunt for bugs, and confirm no interaction impact. Fix every verified finding. Repeat until two consecutive rounds are clean and all criteria pass.

## Verification results (2026-06-05)

- Gates: `pnpm typecheck` / `pnpm lint` / `pnpm build` exit 0; `pnpm test` 191 passed / 2 skipped (env-gated provider smoke).
- Implementation executed by a dedicated agent; independently re-verified by the main thread (gate re-run + full code read) and two review rounds.
- **Round 1** (3 agents — criteria mapping, adversarial bug hunt, interaction/contract): all A1–A16 VERIFIED, no correctness bugs, frontend contract preserved. Only gap = missing deterministic+thinking coverage → added two tests (A8/event-order in that combo). (commits `54eea83`, `d8e97e1`)
- **Round 2** (2 independent agents): all A1–A16 VERIFIED, "Bugs found: NONE", "frontend contract preserved: YES", "backend guardrails preserved: YES". Two consecutive clean rounds.
- Confirmed no files under `components/` / `app/` / `lib/frontend/` changed (pure backend routing refactor); guardrail tests (cancel CAS race, retry snapshot, one-task lock, late-result-ignored, streaming order) still exercise full flows via the planner path.

## Out of scope

- Updating the authoritative `agent-design.md` / `tech-design.md` (done after this lands + a live-model smoke).
- LangGraph / multi-agent swarm / multi-asset loop.
- Image provider, canvas, data-model changes.
