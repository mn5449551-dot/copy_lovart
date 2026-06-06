# Phase 16: Streaming Response and Visual System Alignment

Status: done
Date: 2026-06-05

## 1. Background

Phase 15 already handled the latest backend/data consistency fixes: thinking JSON rendering, four-corner transform anchors, first generated image auto-select/center, reference asset snapshots, soft-delete guards, disabled-model 400 errors, stuck-task recovery, reference clipping for Image Prompt Agent, Result Agent prompt hardening, retry/fallback fixes, and pending Supabase hardening migrations.

Phase 16 must not duplicate those fixes. It focuses on the remaining mismatch from the user review:

- The app still feels blocking because user messages and thinking/generation state do not appear early enough.
- The canvas visual shell is still too much like a web page header, not a floating design workspace.
- Selected-image UI still uses an internal black label, green selection, and right-side card instead of the Lovart-style toolbar.
- The generating placeholder is a central white overlay rather than a gray placeholder in the canvas.
- Asset names are still too close to user commands.
- The "anonymous session" auth state is exposed as product UI.
- The project needs a canonical visual spec: `docs/specs/design.md`.

## 2. Source-Of-Truth Order For This Phase

1. `docs/specs/prd.md`: product behavior and user-visible acceptance.
2. `docs/specs/design.md`: visual system, layout, component states, and interaction styling.
3. `docs/specs/tech-design.md`: API, persistence, background execution, security.
4. `docs/specs/agent-design.md`: Intent/Thinking/Image Prompt/Result behavior.
5. `docs/specs/models-api.md`: model/provider capability and limits.
6. Code only after the above are consistent.

External references checked:

- Vercel streaming docs recommend streaming slow AI output so users see chunks as they arrive, and show `streamText` usage for Next.js route handlers.
- AI SDK UI docs expose `createUIMessageStream`, custom data parts, transient data parts, and `createUIMessageStreamResponse`, which can carry status parts such as "thinking" and "generation".
- `awesome-design-md` describes DESIGN.md as a markdown design-system source that agents can read. Its Miro spec is the best structural reference because it centers white/infinite-canvas collaboration patterns.

## 3. Planned Outcome

At the end of Phase 16:

- Sending a message produces immediate visible feedback in the right Agent panel.
- Thinking mode has a live "思考中..." state, then a parsed summary/steps block.
- Drawing requests still return quickly with a task; generation stays task-based and pollable.
- The canvas shell removes the full-width header and uses floating Lovart-style project controls.
- The selected image state uses blue selection, original pixel dimensions, a clean label, and a horizontal toolbar.
- Canvas generating state uses a gray in-canvas placeholder, not a large modal overlay.
- Result Agent content is reliably visible after successful generation.
- Right Agent replies render as safe, readable formatted text instead of one long plain paragraph.
- Asset names become noun-like product asset names such as `小猫`, not commands such as `画一只猫`.
- `docs/specs/design.md` becomes part of the spec map and AGENTS navigator.

## 4. Execution Plan

### Step 1: Spec Alignment

Files:

- `docs/specs/design.md`
- `docs/specs/README.md`
- `docs/specs/spec-map.md`
- `docs/README.md`
- `AGENTS.md`
- `docs/specs/prd.md`
- `docs/specs/agent-design.md`
- `docs/specs/tech-design.md`

Actions:

- Add `design.md` to specs.
- Update spec conflict order so design is subordinate to PRD but above implementation styling.
- Update docs navigation to include the visual spec.
- Update PRD summary where it currently only mentions screenshots as visual reference.
- Update Agent design for clarification and asset-naming rules.
- Update tech design for streaming/status transport without changing image generation provider architecture.

Acceptance:

- `rg -n "design.md" docs AGENTS.md` finds the new visual spec in the docs map and reading order.
- Conflict order is explicit and consistent.
- PRD, design, agent, and tech docs do not disagree on thinking/generation/selection behavior.
- `docs/specs/design.md` explicitly covers floating canvas chrome, no full-width canvas header, hidden/replaced anonymous auth wording, blue selection with original dimensions, horizontal selected-image toolbar, gray Generating placeholder, active/completed thinking states, and noun-like image naming.
- `docs/specs/tech-design.md` defines the progressive turn contract: user message + assistant placeholder are persisted before Agent work can finish; streaming/status events never expose signed URLs, API keys, provider raw payloads, or base64 image data.
- `docs/specs/agent-design.md` defines when to clarify, how Thinking output becomes a high-level Image Prompt brief, and how asset names are normalized from commands into short asset names.

### Step 2: Streaming Turn Contract

Files:

- `app/api/conversations/[conversationId]/messages/route.ts`
- `app/api/projects/from-message/route.ts`
- `lib/api/message-turn-service.ts`
- `lib/api/route-handlers.ts`
- `lib/frontend/api-client.ts`
- focused API tests under `tests/api/`

Actions:

- Keep existing JSON route compatibility where possible.
- Add a streaming-capable message submission contract, either via a `stream` mode on the route or a sibling streaming route.
- Emit early events/data parts:
  - `turn-created`: user message + assistant placeholder IDs.
  - `thinking-started`: show active thinking state.
  - `thinking-done`: parsed `thinking_content` and seconds.
  - `task-created`: generation task, model, estimated seconds.
  - `text-done` or `clarify-done`: final assistant content for non-drawing turns.
  - `error`: normalized API error.
- Do not stream image provider output. Image generation remains background task + polling because the custom Provider returns final images, not useful token chunks.
- Preserve project-level generation lock and retry/cancel semantics.

Acceptance:

- Frontend can render the user message before Intent/Thinking/ImagePrompt finishes.
- Drawing requests return a task event without waiting for image generation.
- Text/clarify turns can stream or progressively update content.
- Existing tests still pass; new tests cover event order and JSON fallback.
- Provider keys and signed URLs are never exposed in stream events.

### Step 3: Thinking and Clarification Behavior

Files:

- `lib/agents/prompts.ts`
- `lib/agents/fallbacks.ts`
- `lib/agents/asset-naming.ts`
- `lib/api/message-turn-service.ts`
- `tests/agents/`
- `tests/api/message-turn-service.test.ts`

Actions:

- Strengthen Intent prompt/fallback:
  - Clear drawing request always generates.
  - Attachment/reference without text target clarifies.
  - Explicit "do not generate" routes to text.
  - Mixed message prioritizes drawing unless explicit no-image instruction.
- Strengthen Thinking prompt:
  - Visible plan only, no hidden chain-of-thought.
  - Thinking mode asks follow-up only when the missing information is materially blocking, such as exact brand assets, required text, required dimensions/platform, or contradictory instructions.
  - Otherwise it proceeds with assumptions and improves consistency/prompt detail.
- Let Image Prompt Agent consume thinking summary/steps as a design brief input.
- Ensure Result Agent fallback always writes a visible success sentence and suggestions.

Acceptance:

- Tests cover direct cat/dog generation not clarifying.
- Tests cover attachment-only clarify.
- Tests cover explicit no-image text route.
- Tests cover thinking mode creating a richer prompt/design brief without exposing hidden reasoning.
- Result Agent content appears in the same assistant message after success.

### Step 4: Frontend Realtime Chat UX

Files:

- `components/canvas-page.tsx`
- `components/lovart-ui.tsx`
- `lib/frontend/api-client.ts`
- optional frontend smoke tests

Actions:

- Optimistically insert the user bubble immediately after send.
- Insert/patch an assistant placeholder for thinking/generation without waiting for the full response body.
- While thinking is active, show a compact Lovart-style "思考中..." row with subtle animation.
- After `thinking-done`, show parsed summary + steps. Active thinking is expanded/visible; completed thinking may be collapsible.
- Render Chat / clarify / Result assistant content with the safe Markdown subset defined in `docs/specs/design.md`; thinking summary / steps stay on the dedicated thinking component.
- Add a bottom task status row near input while generation is active: model name + elapsed / estimate + cancel.
- Hide or replace `AuthBadge` on the canvas page. Do not show "匿名会话" in product chrome.
- Keep the model and thinking controls aligned with PRD defaults.

Acceptance:

- On slow agent response, user sees their own message and "思考中..." within one render tick.
- No raw JSON is displayed.
- Assistant result text supports paragraphs, bold, bullet / numbered lists, and inline code without rendering HTML.
- Sending while a project task is active stays disabled with the correct reason.
- The canvas page no longer shows "匿名会话".
- Existing home/projects auth affordances are not broken; if changed, they remain low-prominence and accurate.

### Step 5: Canvas Visual Shell and Selection UI

Files:

- `components/canvas-page.tsx`
- `components/konva-canvas-workspace.tsx`
- related CSS/global classes if needed

Actions:

- Remove the full-width left canvas header.
- Add floating top-left project controls on the canvas.
- Keep inline rename from the top-left project title.
- Keep right Agent panel header independent.
- Change selection from green to blue.
- Remove internal black image name label and bottom-left green size tag.
- Show name + original pixel dimensions above the selected image like Lovart.
- Replace the right-top selected-element card with a horizontal floating toolbar.
- Use only real actions for enabled buttons; hide or disable unimplemented advanced features.
- Preserve move, resize, delete, copy, download, preview, and reference behavior.

Acceptance:

- Screenshot at desktop width shows canvas controls floating, not a page header.
- Selection box is blue, with four corner handles only.
- Original dimensions come from asset metadata.
- Toolbar actions work: copy, download, preview, delete.
- Delete/keyboard shortcuts still obey focus rules.

### Step 6: Generating Placeholder and Result UI

Files:

- `components/konva-canvas-workspace.tsx`
- `components/canvas-page.tsx`
- `lib/api/generation-background-service.ts`
- tests if backend message ordering changes

Actions:

- Replace the central white generation overlay with a gray target placeholder.
- Use estimated model dimensions/ratio where available, otherwise square default.
- Show a small `Generating` pill in the placeholder.
- Provide cancel/retry affordances without making the placeholder look like a modal.
- Audit backend success ordering. If task can become `succeeded` before assistant content is written, update ordering or frontend refresh logic so Result Agent text is visible.

Acceptance:

- Canvas generation state visually matches Lovart direction.
- The placeholder is not selectable and does not enter layers/assets.
- On success, assistant result text and image are visible after refresh.
- On cancel/failure, placeholder disappears or becomes failure state per PRD.

### Step 7: Asset Naming

Files:

- `lib/agents/asset-naming.ts`
- `lib/agents/prompts.ts`
- `lib/agents/fallbacks.ts`
- `tests/agents/`
- `tests/api/message-turn-service.test.ts`

Actions:

- Update deterministic normalizer to remove command verbs and quantifiers where safe.
- Prefer short noun phrases.
- Add examples/rules to Intent and Image Prompt system prompts.
- Keep language aligned to user locale.
- Preserve explicit user-provided title/name when present.

Acceptance:

- `给我画一只猫` -> `小猫` or `猫咪`.
- `生成一只小狗` -> `小狗`.
- `做一张母亲节海报` -> `母亲节海报`.
- `把小猫放到海边` with a referenced `小猫` can become `海边小猫`.
- No file/list/canvas UI regresses when names are short.

### Step 8: Unified Verification and Records

Commands:

- `pnpm lint`
- `pnpm typecheck`
- `pnpm build`
- `pnpm test`

Frontend verification:

- Start `pnpm dev`.
- Open the canvas in a real browser.
- Verify empty canvas, sending, thinking, generating placeholder, selected image toolbar, rename, panel collapse, and no visible "匿名会话".
- Use screenshots for visual review when possible.

Records:

- Update `docs/development/progress.md`.
- Update `docs/development/verification-log.md`.
- Record any non-trivial decision in `docs/development/decisions.md`.

Acceptance:

- All available commands pass, or any limitation is explicitly documented.
- Frontend smoke verifies the redesigned Lovart-style UI.
- Phase 16 plan status can be changed from planned to done only after the above verification.

## 5. Agent Team Split

### Agent A: Docs and Spec Alignment

Ownership:

- `docs/specs/design.md`
- `docs/specs/README.md`
- `docs/specs/spec-map.md`
- `docs/README.md`
- `AGENTS.md`
- PRD/agent/tech doc edits needed to reference streaming and visual behavior

Deliverable:

- Specs updated and internally consistent.

Acceptance:

- No missing `design.md` references.
- Conflict order is explicit.
- Visual rules cover canvas shell, selection toolbar, generating placeholder, thinking state, and anonymous auth wording.
- Tech rules cover `turn-created` / `thinking-started` / `thinking-done` / `task-created` / `text-done` / `clarify-done` / `error` event semantics and secret-redaction requirements.
- Agent rules cover clear drawing requests not clarifying, attachment-only clarify, explicit no-image text route, Thinking brief handoff to Image Prompt Agent, and examples such as `给我画一只猫` -> `小猫` / `猫咪`.
- Agent A does not edit business code; any implementation mismatch found outside the allowed document set is reported to the owning agent or main thread.

### Agent B: Backend Streaming and Agent Behavior

Ownership:

- Message submit routes and service layer
- `lib/agents/*`
- API/agent tests

Deliverable:

- Streaming/progressive turn contract and stronger Agent rules.

Acceptance:

- Immediate turn-created/thinking/task events.
- Clarification and naming tests pass.
- Result Agent success message is not lost.

### Agent C: Frontend Chat and Status UX

Ownership:

- `components/canvas-page.tsx`
- `components/lovart-ui.tsx`
- `lib/frontend/api-client.ts`

Deliverable:

- Immediate user message, active thinking UI, generation status row, hidden/replaced anonymous auth label.

Acceptance:

- Slow request has visible message + thinking/generation state.
- No raw thinking JSON.
- No "匿名会话" in canvas chrome.

### Agent D: Canvas Visual UI

Ownership:

- `components/konva-canvas-workspace.tsx`
- canvas-related styling classes only if needed

Deliverable:

- Lovart-style selected image UI and canvas generation placeholder.

Acceptance:

- Blue selection + four corners.
- Name + original dimensions above selected image.
- Horizontal toolbar replaces right card.
- Gray generating placeholder replaces central white overlay.

### Agent E: Integration Review and Verification

Ownership:

- Review only first, then small fixes only after agents B/C/D finish.
- `tests/smoke/` additions if needed.
- `docs/development/progress.md`
- `docs/development/verification-log.md`

Deliverable:

- Phase 16 completion audit against this plan.

Acceptance:

- Reports every plan item as pass/fail with file references.
- Runs unified commands and browser smoke where environment allows.
- Records remaining gated work, especially paid provider smoke or pending Supabase migration.

### Agent F: Assistant Reply Renderer

Ownership:

- Reusable assistant message renderer component
- Minimal `components/canvas-page.tsx` integration, only if it does not conflict with Agent C
- Prompt/doc rules for visible Chat / clarify / Result formatting
- Focused frontend / agent tests

Deliverable:

- Right Agent replies use a safe controlled Markdown subset for readable paragraphs, emphasis, lists, and inline code.

Acceptance:

- `<script>alert(1)</script>` renders as text and is never injected as HTML.
- Result messages can render `message` + `你可以继续：` + list suggestions clearly inside the right panel width.
- Thinking summary / steps remain rendered by the thinking component, not by large Markdown content.
