# Development Decisions

Record implementation decisions that affect architecture, product behavior, or future maintenance.

## Decision Format

```text
Date:
Context:
Decision:
Reason:
Consequence:
```

## Decisions

### 2026-06-05 — Clarify underspecified Logo and brand-system requests

Context:

Ordinary image prompts should not stop for missing style or composition details, but Logo / brand identity / VI / brand-suite work has stricter constraints. A request like "我要设计 logo" lacks the brand name, industry/business, tone, usage context, and required text needed to avoid arbitrary output.

Decision:

Treat underspecified Logo / brand identity / VI / brand-suite requests as `clarify`, including in Thinking mode. Complete brand briefs can still route to `drawing`.

Reason:

This preserves fast direct generation for normal drawing requests while avoiding low-quality brand work when the missing information materially changes the design.

Consequence:

Prompts, fallbacks, PRD, and tests must keep this exception aligned. Future brand workflows can expand the clarification question set, but should still create no generation task until the blocking context is supplied.

### 2026-06-05 — Navigate homepage first-message submissions on `turn-created`

Context:

The homepage first-message entry previously waited for the full Agent/generation pipeline before the project page appeared, producing a long blank delay.

Decision:

Use the streaming `POST /api/projects/from-message?stream=1` path on Home and navigate as soon as `turn-created` carries the created project, conversation, user message, and assistant placeholder.

Reason:

The project shell is durable once the turn is created; later Thinking/task/text events can be reflected by the canvas page through stream state, polling, and persisted task/message rows.

Consequence:

The Home stream must not expose provider payloads or signed URLs, and the canvas page must recover from persisted state if navigation happens before later stream events arrive.

### 2026-06-05 — Keep generation time and cancel in one project-level status row

Context:

Showing elapsed/estimate/cancel in both the message card and the bottom task row made the UI look like there were two independent timers.

Decision:

The right-side generation message card is a render placeholder only: model label, thumbnail placeholder, and "生成中" copy. The input-adjacent project-level status row is the only UI that shows elapsed/estimate time and cancel.

Reason:

There is exactly one active project generation lock, so timer/cancel should have one visible owner.

Consequence:

Future generation UI changes should update `GenerationStatusRow` for timer/cancel behavior and keep `GenerationMessageCard` free of duplicate controls.

### 2026-06-05 — Use application-level SSE for progressive message turns

Context:

The UI needs immediate visible feedback for user messages, Thinking, clarification, and task creation. Image generation still runs through a custom provider that returns final image results rather than useful token chunks.

Decision:

Add an optional `?stream=1` mode on message-submission routes that emits sanitized SSE turn events (`turn-created`, `thinking-started`, `thinking-done`, `task-created`, `text-done`, `clarify-done`, `error`, `done`) while keeping the existing JSON response contract.

Reason:

This gives the Lovart-style live interaction without changing the durable background-task architecture for image generation.

Consequence:

Frontend send flows can optimistically render and patch the turn in place. Image bytes, signed URLs, provider raw payloads, base64 data, and API keys must never be included in stream events.

### 2026-06-05 — Add `design.md` as the canonical visual spec

Context:

The product had PRD requirements and reference screenshots, but no single design-system document for layout, chrome, selection styling, generating placeholders, formatted replies, or visual QA rules.

Decision:

Add `docs/specs/design.md` to the spec set. PRD remains the highest source of truth, and `design.md` is the visual/style authority below PRD and above implementation styling details.

Reason:

The user requested a unified visual update and asked to use `awesome-design-md` as a design-spec reference. A markdown design spec gives future agents a stable visual contract to read before code.

Consequence:

Future UI work should update `design.md` when visual rules change, then align code and screenshots against it.

### 2026-06-05 — Render assistant replies with a controlled safe Markdown subset

Context:

Right-panel Agent replies were rendered as long plain paragraphs, making Result Agent guidance hard to scan. Rendering arbitrary Markdown/HTML would introduce unnecessary XSS risk.

Decision:

Introduce a small assistant reply renderer for paragraphs, bold text, bullet/numbered lists, and inline code. HTML is not parsed and `dangerouslySetInnerHTML` is not used.

Reason:

This improves readability for Chat / clarify / Result messages while keeping the rendering surface intentionally small and safe.

Consequence:

Prompts should ask visible assistant replies to use only the supported formatting subset. Thinking summary/steps remain rendered by the dedicated thinking component rather than the Markdown renderer.

### 2026-06-05 — Mark generation succeeded only after writing the result message

Context:

The UI can reload or poll immediately after a task becomes `succeeded`. If the task reaches `succeeded` before the Result Agent message is written, the generated image may appear without the expected assistant follow-up text.

Decision:

Write the assistant result message after asset/element creation and before the final `running -> succeeded` task CAS. If that CAS loses to cancel, compensate the just-created asset/element and roll the assistant message back to canceled copy.

Reason:

The conversation should not observe a successful task without its visible Agent response.

Consequence:

There is one more operation in the pre-success path, but the user-visible success state is now internally consistent.

### 2026-06-05 — Snapshot referenced elements to asset ids at submit time

Context:

PRD locks the references used by a generation at submit time. The task previously stored only `referenceElementIds` and the background re-resolved the live element, so deleting the element before generation dropped the reference.

Decision:

`createMessageTurn` resolves `referenceElementIds` → generated-asset ids and stores `input_refs.referenceAssetIds`. The background resolves references from those assets (which persist even if the element is deleted), with a legacy fallback to element ids for older tasks.

Reason:

Generated assets outlive canvas elements, so an asset-id snapshot is a stable lock for the in-flight generation.

Consequence:

`input_refs` now carries both `referenceElementIds` (for summaries) and `referenceAssetIds` (the snapshot used for generation).

### 2026-06-05 — Opportunistic stuck-task recovery + maxDuration

Context:

A pending/running task that never finishes (e.g. the serverless function was reclaimed before `after()` completed) would hold the project-level lock forever. Tech-design calls for a running-timeout recovery and `maxDuration ≳ 180s`.

Decision:

`getProjectActiveTask` (polled by the canvas) fails any pending/running task older than 5 minutes with a `timeout` error, releasing the lock without a separate cron. Generation-triggering routes export `maxDuration = 300`.

Reason:

The active-task poll is already running, so recovering there needs no extra infrastructure; `maxDuration` keeps the `after()` generation alive on the platform.

Consequence:

A genuinely slow (>5 min) generation would be marked failed; the 5-minute window is generous vs the ~120s estimates and 180s provider timeout.

### 2026-06-05 — Service-role writes for background generation + pending RLS migration

Context:

RLS enforces owner isolation, but an owner could still write/delete their own `generated_assets` rows directly, bypassing the BFF generation flow. Tightening that needs both a trusted server writer and an RLS change that can only be verified against a live Supabase.

Decision:

Background generation uses a service-role Supabase client when `SUPABASE_SERVICE_ROLE_KEY` is set (else falls back to the request user client — current behavior). The RLS tightening (generated-asset writes → service-role only) and owner-scoped composite FKs are shipped as a NON-auto-applied draft under `supabase/migrations-pending/`, to be reviewed/applied/verified by hand.

Reason:

The code half is forward-compatible and safe (no-op without the key/migration); the DB half is risky to apply blind, so it is delivered as a reviewable artifact instead.

Consequence:

Until the key is set and the migration applied, generated-asset writes remain owner-RLS (unchanged). All generation-flow repository calls must keep scoping by `owner_id` since the service role bypasses RLS.

### 2026-06-05 — Reject access to soft-deleted projects' children

Context:

Conversation/task/asset ids of a soft-deleted project remained readable/writable/retriable because only owner (not parent-project-deleted) was checked.

Decision:

A shared `assertProjectActive` guard (uses `findProjectByOwner`, which excludes deleted) is applied to send, message/task/attachment reads, and cancel/retry, returning 404 once the parent project is soft-deleted.

Reason:

A soft-deleted project should behave as gone for all its child entry points, not just in the project list.

Consequence:

Restoring the project (within the 5s window) restores access; the guard adds one project lookup per guarded call.

### 2026-06-05 — Derive the homepage project title asynchronously

Context:

The PRD requires a homepage submission to land on the canvas with an "Untitled" placeholder that is replaced by the summarized title shortly after, without blocking the send. Title derivation was previously awaited inside `createProjectFromMessageTurn`.

Decision:

`createProjectFromMessageTurn` returns the "Untitled" project immediately. The route schedules `deriveProjectTitle` via `context.runInBackground` (Next `after()`). The client signals intent with a `titlePending=1` URL param (set by Home only when text was submitted) and the canvas polls the project (bounded: ≤6 × 1.5s) until the title changes. CAS (`updateProjectTitleIfUntitled`) still prevents overwriting a manual rename.

Reason:

Matches the PRD placeholder UX and removes the title-LLM latency from the send path, while keeping the manual-rename guarantee at the persistence boundary.

Consequence:

The derived title appears a moment after navigation. If background execution is unavailable (e.g. some headless contexts where `after()` doesn't run), the title stays "Untitled" until the next project write; the bounded client poll then simply stops.

### 2026-06-05 — Persist model preference in localStorage to honor the "no time bump" rule

Context:

`projects.selected_model` is documented as a project-level preference updated when the user switches models. But the PRD says switching the model WITHOUT sending a message must not update the project's time or its order in "最近项目". Any DB write to `projects` fires the `set_updated_at` trigger.

Decision:

Switching the model without sending only updates browser `localStorage` (keyed by project id); `selected_model` is persisted to the DB only when the next message is actually sent (it is carried on the generation task). `tech-design.md` was updated to describe this MVP behavior.

Reason:

This satisfies the PRD ordering rule without a schema change. The app's data is already browser-scoped (anonymous identity), so a browser-local preference is acceptable for the MVP.

Consequence:

The selected model can differ across browsers for the same project until a message is sent. If cross-device model preference becomes required, add a dedicated update path that writes `selected_model` without touching `updated_at`.

### 2026-06-05 — Compensate (not transact) for multi-step write flows

Context:

Supabase REST calls are not wrapped in a single transaction. Two flows create multiple rows in sequence: `from-message` (project → conversation → message turn) and a successful generation (asset → element → task CAS to succeeded). A failure or a late cancel between steps can leave orphans (an empty project, or an asset/element for a canceled task).

Decision:

Use best-effort compensation. `createProjectFromMessageTurn` soft-deletes the project if the conversation/turn fails. `executeGenerationTask` deletes the just-created generated asset + canvas element if the final `running -> succeeded` CAS loses to a cancel. (The orphaned Storage blob from a late cancel is left; storage GC is out of MVP scope.)

Reason:

Compensation closes the user-visible correctness gaps (no empty orphan project; a canceled task leaves nothing on the canvas) without introducing a transaction/RPC layer.

Consequence:

A crash between the failing step and its compensation can still orphan rows; a periodic reconciliation/GC job would be the durable fix if this matters in production.

### 2026-06-05 — Create the assistant placeholder before running agents

Context:

agent-design.md specifies each turn first persists the user message and an assistant placeholder, then runs Intent/Thinking/Image-Prompt and fills the placeholder. The earlier implementation created the assistant message only after the agents ran.

Decision:

`createMessageTurn` now creates the assistant placeholder immediately after the user message (and project touch), then updates it with thinking/content (text path) or attaches the generation task to it (drawing path).

Reason:

A persisted placeholder makes a "思考中 / 生成中" turn recoverable if the request is interrupted, and matches the spec ordering.

Consequence:

The text/clarify path now performs one extra `updateMessage` write (create placeholder + update) instead of a single create.

### 2026-06-05 — Surface generation state in the conversation via an additive tasks endpoint

Context:

The PRD requires generated images and generation state (生成中 / 失败 / 完成) to appear inside the conversation thread, but `MessageRow` carries only text and `listMessages` returned `MessageRow[]`, so the frontend could not map an assistant message to its generation task or result asset after a reload.

Decision:

Add a read-only `listGenerationTasksByConversation` repository method exposed through `GET /api/conversations/[conversationId]/tasks`, and have the canvas page join messages ↔ tasks ↔ assets client-side. The existing `listMessages` contract and the DB schema are left unchanged.

Reason:

`generation_tasks` already stores `message_id` and `result_asset_id`, so the mapping needs no migration. An additive endpoint avoids changing the `MessageRow[]` return type that existing tests and callers depend on.

Consequence:

In-chat rendering polls a second per-conversation query while a task is pending/running. If chat-image needs grow, a future option is to embed the task summary directly in the messages payload.

### 2026-06-05 — Rebuild Home to the reference screenshot (no rail, no preview panel)

Context:

The implemented Home page had a left navigation rail and a leftover "对话预览/共享画布" panel, contradicting the PRD ("页面无导航栏") and `页面截图/首页.png`. The user explicitly chose to align Home to the screenshot.

Decision:

Home is a centered single-column hero (brand + one input box with a one-row toolbar) with recent projects as a bottom horizontal strip. Navigation to the projects grid is via 查看全部; new project via the card. The rail remains only on the Projects page (where the screenshot shows it).

Reason:

Match the product reference and the PRD's "no nav bar" rule for Home.

Consequence:

Home no longer renders `AppRail`; the rail component is still used by Projects and is gone from Canvas (which uses a clickable logo instead).

### 2026-06-05 — Use Supabase project `copy_lovart`

Context:

The Lovart MVP needs a Supabase backend for Postgres, Auth, and Storage. A new Supabase project was created before app scaffolding.

Decision:

Use Supabase project `copy_lovart` with project ref `your-supabase-project-ref` in `us-west-1` as the development cloud backend.

Reason:

The repository requires a real Supabase target for schema, RLS, storage, and anonymous-auth verification.

Consequence:

Future Supabase migrations and verification should target project ref `your-supabase-project-ref` unless a later decision records a backend change.

### 2026-06-05 — Use `AGENTS.md` as the single agent work guide

Context:

Codex automatically reads `AGENTS.md`; Claude Code reads `CLAUDE.md`. A lowercase `agent.md` would create another manual entry file and increase duplication.

Decision:

Use uppercase `AGENTS.md` as the single detailed agent work guide. Keep `CLAUDE.md` as a short pointer to `AGENTS.md`. Do not create lowercase `agent.md`.

Reason:

This keeps automatic tool entry points intact while avoiding duplicated guidance.

Consequence:

All future agent rules and development record rules should be updated in `AGENTS.md`.

### 2026-06-05 — Split docs into specs and development records

Context:

The root `docs/` folder mixed source specifications with development execution records, making it harder for an AI agent to know which files define requirements and which files record implementation progress.

Decision:

Move source specifications into `docs/specs/` and keep execution records under `docs/development/`. Add `docs/README.md` and `docs/specs/README.md` as directory indexes.

Reason:

This creates a clear boundary: `docs/specs/` defines what to build and how the system should behave; `docs/development/` records how implementation is executed, verified, and adjusted.

Consequence:

All future references to PRD, tech design, Agent design, model API, and spec map should use `docs/specs/...` paths. `页面截图/` remains at the repository root and should not be moved.

### 2026-06-05 — Keep backend API behavior in service and handler layers

Context:

Phase 3 needs project, conversation, and message skeleton APIs before model generation exists. The same behavior must be testable without a live Supabase session while still using Supabase RLS in production routes.

Decision:

Put business behavior in API service functions, expose a small `LovartRepository` interface, test against an in-memory repository, and keep Next.js Route Handlers as authentication/parameter glue around shared handler functions.

Reason:

This lets owner validation, soft-delete filtering, restore windows, request parsing, and response shapes be covered by unit tests before live anonymous-auth smoke checks are available.

Consequence:

Future generation/task APIs should reuse this pattern: add failing service/handler tests first, implement against the repository interface, then connect the App Router route to Supabase session context.

### 2026-06-05 — Treat upload signing as Storage-only until messages attach files

Context:

Phase 4 introduces private upload signing before the full generation send flow exists. The technical design says attachments are message references, and the message/generation flow will later persist attachment rows after a message exists.

Decision:

`POST /api/uploads/sign` validates mime type and size, returns an owner-prefixed private Storage path plus signed upload URL, but does not create an `attachments` row by itself.

Reason:

An attachment row requires a message id. Creating rows during pre-upload would either violate the data model or require temporary orphan records.

Consequence:

Phase 7 send/generation work must validate submitted `attachmentPaths` and create `attachments` rows when it creates the user message.

### 2026-06-05 — Use OpenAI chat-completions adapter for LaoZhang text Agents

Context:

The selected text model is exposed by LaoZhang through the OpenAI-compatible `/chat/completions` API. AI SDK v6's OpenAI provider default callable uses the Responses API, which LaoZhang rejected during smoke testing.

Decision:

The text Agent AI SDK adapter uses `createOpenAI(...).chat(TEXT_MODEL)` instead of the provider's default callable model.

Reason:

This maps AI SDK text calls to `/chat/completions`, matching `docs/specs/models-api.md` and the provider behavior verified by the real Intent Agent smoke test.

Consequence:

Future text Agent code should keep using the shared `createAiSdkTextAgentRunner()` adapter instead of constructing OpenAI models directly.

### 2026-06-05 — Schedule image generation through injectable task execution

Context:

Phase 7 needs generation routes to return immediately with a durable task while the image provider runs after the response. Unit tests and smoke tests must not call the real image provider accidentally.

Decision:

Route handlers schedule tasks through an optional `scheduleGenerationTask` context hook. Production route context wires that hook to Next `after()`, `executeGenerationTask()`, the LaoZhang env image generator, and Supabase generated-image storage. Tests inject fake schedulers/providers/storage. HTTP smoke can set `LOVART_DISABLE_GENERATION_BACKGROUND=1` so task creation and retry are testable without image-provider calls.

Reason:

This keeps task creation, retry, and background execution independently testable, avoids provider cost during routine verification, and preserves the production behavior required by the tech design.

Consequence:

Future queue/worker implementations can replace the scheduler hook without changing route handler behavior. Smoke runs that cover retry must keep the background disable flag enabled unless real image generation is intentionally being verified.

### 2026-06-05 — Use repository-level CAS for generation task state transitions

Context:

Generation tasks can be canceled while a provider request is in flight, and duplicate background execution must not double-call the provider or overwrite terminal states.

Decision:

The repository exposes `updateGenerationTaskIfStatus()`. Background execution uses it for `pending -> running` and `running -> terminal` transitions. The service rechecks the task before storing provider results and ignores late results if the task is no longer running.

Reason:

The status predicate belongs in the database update, not just in application memory, because Supabase/Postgres is the durable source of truth for task state.

Consequence:

Future timeout cleanup and worker retry logic should use the same conditional update method for terminal writes.

### 2026-06-05 — Keep Phase 8 canvas as a data-wired shell

Context:

Phase 8's gate is frontend shell and API wiring. Full canvas interactions such as zoom, pan, selection, movement, resizing, copy, minimap, and asset panels are Phase 9 scope.

Decision:

Add `/projects/[projectId]` as a real project workspace route that loads project detail, conversations, messages, canvas elements, and task state, but render persisted elements as simple positioned placeholders until the Phase 9 react-konva implementation.

Reason:

This proves navigation, authentication, API contracts, task polling, cancel/retry, and shared project/conversation state before adding canvas interaction complexity.

Consequence:

Phase 9 should replace the placeholder canvas area with the react-konva workspace while preserving the Phase 8 route, API client, conversation panel, and task state wiring.

### 2026-06-05 — Load react-konva workspace client-only

Context:

The canvas workspace needs react-konva and image objects, which depend on browser DOM/canvas APIs. Next.js still builds route modules on the server.

Decision:

Keep `/projects/[projectId]` as the data-owning client route and load `KonvaCanvasWorkspace` through `next/dynamic` with `ssr: false`.

Reason:

This avoids server-side DOM assumptions while preserving the existing route, query, task, and conversation wiring.

Consequence:

Future canvas-specific features should live inside `components/konva-canvas-workspace.tsx` or child client-only modules unless they are pure math/helpers.

### 2026-06-05 — Pair direct canvas manipulation with command controls

Context:

The PRD requires direct canvas interactions such as drag, resize, delete, copy, preview, and put-back. Browser smoke checks also need stable selectors that do not depend entirely on canvas coordinates.

Decision:

Implement direct react-konva drag and Transformer resize, and expose selected-element command buttons for move, resize, copy, download, preview, and delete. Browser smoke uses the command buttons for deterministic persistence assertions while also exercising canvas pan and Konva rendering.

Reason:

This keeps the real canvas interaction model intact and gives QA stable, repeatable handles for backend persistence checks.

Consequence:

Future polish can refine or hide some command controls, but equivalent accessible controls should remain available for keyboard and automated QA coverage.

### 2026-06-05 — Persist attachment rows from validated Storage paths

Context:

The send-message API currently receives `attachmentPaths` because uploads are signed and transferred before the message exists. The schema requires `attachments` rows to be tied to a message id, with mime type and file size fields.

Decision:

After creating the user message, persist one `attachments` row per validated path. Validation requires the path to live under the current owner's `attachments` prefix and to use an allowed image extension. Since the request does not carry upload metadata, the row stores the inferred mime type and the minimum valid file size sentinel.

Reason:

This closes the MVP data-model contract without changing the public send-message request shape late in the build. Owner-prefix validation keeps attachments as private message references instead of canvas elements.

Consequence:

If precise attachment metadata becomes product-visible, the upload/send protocol should be extended to pass signed-upload metadata or query Storage object metadata before insert.

### 2026-06-05 — Use CAS-style title derivation helpers

Context:

Project titles are generated from the homepage first message, but manual project renames must win. First conversations stay untitled, while later conversations can be titled from their first effective user message.

Decision:

Add repository helpers for `updateProjectTitleIfUntitled()` and `updateConversationTitleIfUnset()`. Message-turn code uses the existing Title Agent runner and only writes derived titles through those helpers.

Reason:

The title-write condition belongs near the persistence boundary so late title results cannot overwrite an explicit project rename.

Consequence:

Future asynchronous title scheduling can reuse the same helpers without changing UI or route contracts.

### 2026-06-05 — Fetch project card covers with signed asset URLs

Context:

Project cards only store `cover_asset_id`, while generated images live in a private Storage bucket. The browser cannot access private Storage paths directly.

Decision:

Project cards fetch a short-lived download URL from `/api/assets/:id/download` when `cover_asset_id` is present and render the image from that signed URL.

Reason:

This preserves private Storage and RLS ownership checks while letting Home and Projects cards show the latest generated image.

Consequence:

Large project grids will issue one signed-url request per visible covered card. If this becomes a performance problem, the project list API should include server-created cover download URLs.

### 2026-06-05 — Commit generation success only after result copy is readable

Context:

`generation_tasks.status = succeeded` is polled by the UI and documented as the point where the generated result is ready for the user. Writing `succeeded` before the assistant result message creates a small window where pollers can observe success while the chat still has an empty placeholder.

Decision:

Background generation writes the assistant success/result message before the final `running -> succeeded` CAS. If that CAS loses to cancel/timeout, the compensation path deletes the late asset/element and rewrites the assistant message to the real terminal copy.

Reason:

This keeps the task terminal-state contract user-visible and still preserves race safety.

Consequence:

Future generation finalization changes must keep the message/result copy and task terminal status ordered together, with compensation for lost CAS races.

### 2026-06-05 — Treat project-delete task cancellation as CAS plus trigger reconciliation

Context:

Project soft-delete is protected by both service-layer code and a database trigger that cancels active generation tasks. The trigger may update the task before service code can run its own cancellation write.

Decision:

The service captures the active task before soft-delete, attempts a status-guarded cancellation after the project update, and if the CAS loses, re-reads that task to reconcile the assistant placeholder when the terminal state is the expected `project_deleted` cancellation.

Reason:

This keeps app behavior correct in the in-memory repository and in Supabase, without allowing a delete request to overwrite a concurrent timeout/success terminal state.

Consequence:

Future delete/restore work must preserve the preloaded task id or add repository support for reading recently canceled project tasks; otherwise restored projects can show empty assistant placeholders.
