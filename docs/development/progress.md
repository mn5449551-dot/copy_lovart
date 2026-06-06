# Development Progress

Implementation has started with Phase 1: App Scaffold.

## Status Legend

- `not_started`
- `in_progress`
- `blocked`
- `verification_pending`
- `done`

## Current Phase

| Field | Value |
|---|---|
| Current phase | Comprehensive review + streaming/status hardening |
| Status | done |
| Last updated | 2026-06-05 |
| Next action | Apply `supabase/migrations-pending/` against Supabase + verify; optionally run real image-provider smoke with provider-cost approval |

## Progress Log

### 2026-06-05 — Comprehensive code review, interaction hardening, and streaming status follow-up

Status: done

Trigger: user requested a broad code/interaction review using an agent team, to verify subagent findings before fixing real bugs, and separately asked to make all feasible response/status paths stream while preserving existing logic.

Changes:

- Ran a split agent-team review across frontend/UI, API/data/security, generation/provider lifecycle, tests/docs/config, plus a separate streaming-status review; confirmed findings against the current code before changing behavior.
- Fixed confirmed UI interaction defects: missing project-create error handling while auth is not ready, 404 project pages stuck on `加载画布`, same-file attachment reselects, space-pan stuck state on blur/key-up, disabled no-op layer reorder boundary buttons, and nested generated-file `放回画布` buttons.
- Hardened API validation and security boundaries: invalid project cursors now fail fast, empty project/element PATCH requests are rejected, generated-image remote URLs must be HTTPS/non-local and capped by size, provider reference fetches share abort signals, and SSE event delivery can no longer abort persisted turn/task creation.
- Added generation compensation cleanup for late cancellation/failure/race windows so stored image bytes, generated assets, and canvas elements are removed when the task is not committed.
- Fixed retry race UX so a blocked retry does not leave an empty assistant placeholder.
- Expanded existing SSE behavior: message streams now include accumulated `thinking-delta`, `text-delta`, and `clarify-delta` events while preserving the final persisted message contract; generation tasks now expose a sanitized `GET /api/tasks/[taskId]/events` stream with `task-updated` events and React Query polling fallback.
- Fixed SSE error handling so frontend `ApiClientError.status` uses the event's real `status` instead of the always-200 stream HTTP status.
- Updated Phase 8/9/10 browser smoke scripts for the current UI copy, icon/title controls, long-lived task SSE connections, and service-role generated-asset fixtures compatible with pending RLS hardening.

Verification:

- `pnpm test`: exit 0; 36 test files passed and 2 smoke/provider files skipped by default; 212 tests passed and 2 skipped.
- `pnpm lint`: exit 0.
- `pnpm typecheck`: exit 0.
- `pnpm build`: exit 0; production route table includes `/api/tasks/[taskId]/events`.
- `python3 -m py_compile tests/smoke/phase8_frontend_smoke.py tests/smoke/phase9_canvas_smoke.py tests/smoke/phase10_final_smoke.py`: exit 0.
- `LOVART_BASE_URL=http://127.0.0.1:3002 python3 tests/smoke/phase8_frontend_smoke.py`: exit 0.
- `LOVART_BASE_URL=http://127.0.0.1:3002 python3 tests/smoke/phase9_canvas_smoke.py`: exit 0.
- `LOVART_BASE_URL=http://127.0.0.1:3002 python3 tests/smoke/phase10_final_smoke.py`: exit 0.

Remaining:

- `supabase/migrations-pending/` still needs manual review, live apply, and live RLS verification.
- Real LaoZhang image-provider smoke was not enabled because it can incur provider cost.
- Image bytes themselves are not streamed; generation remains background task + task status stream + signed download, matching the current provider architecture.

### 2026-06-05 — Phase 17 follow-up — Conversation creation and canvas image loading

Status: done

Trigger: user reported that clicking thinking mode could create empty conversations, the top-right `+` should confirm before creating a conversation, switching/new conversation states could leave the canvas behind the right chat panel, and generated images sometimes appeared in chat while the Konva canvas stayed as blank frames.

Changes:

- Thinking mode toggle no longer creates a conversation immediately or shows the old "切换模式会新建对话" confirm. It only changes the next-send mode.
- If the current conversation already has messages and the next send uses a different thinking mode, the client creates the new conversation at send time and sends the message into that conversation; no empty history row is created by merely toggling the mode.
- The header `+` opens a `新建对话？` confirmation before creating a conversation when there is no current conversation or the current conversation has content/draft; an existing empty conversation with no draft is not duplicated.
- Optimistic local conversations remain selected while the server conversation is being created, so the right panel does not fall back to the first old conversation during send.
- Project-level active-task transitions now refresh project details, assets, messages, and conversation tasks even if the user has switched conversations before the task finishes.
- Canvas image loading now tracks in-flight signed URLs by `assetId + signedUrl`, retries when a newer signed URL arrives, and no longer forces `crossOrigin="anonymous"` for display-only signed storage images.
- PRD was updated to match the new thinking-mode and new-conversation rules.

Verification:

- `pnpm test tests/frontend/conversation-mode-ui.test.ts`: exit 0.
- `pnpm test tests/frontend/canvas-image-loading.test.ts`: exit 0.
- `pnpm test tests/frontend/conversation-mode-ui.test.ts tests/frontend/canvas-image-loading.test.ts tests/frontend/canvas-visual-ui.test.ts`: exit 0; 22 tests passed.
- `pnpm typecheck`: exit 0.
- `pnpm lint`: exit 0.
- `pnpm test`: exit 0; 34 files passed, 2 skipped; 160 tests passed, 2 skipped.
- `pnpm build`: exit 0.
- Playwright smoke at `http://localhost:3000`: passed; blank project opened, thinking toggle did not add a history item, `+` showed `新建对话？`, and draft-new-conversation confirm showed the discard warning. No provider generation was triggered.

### 2026-06-05 — Phase 17 — PRD/doc/code review remediation

Status: done

Trigger: user asked to fix the agent-team review findings, prioritizing PRD behavior over other documents and code.

Changes:

- Generation success now writes the assistant result message before committing the task to `succeeded`, matching the task terminal-state contract.
- Task GET, generated asset download, and canvas element update/delete now reject after the parent project is soft-deleted.
- Cancel and project-delete task transitions use status-guarded updates and do not overwrite terminal timeout/success states; project deletion also resolves the assistant placeholder copy when it cancels an active task.
- Batch project restore returns restored project rows, and the Projects page merges those fresh rows instead of stale deleted cards.
- Pending Supabase hardening migration is safer to apply: existing `generation_tasks_owner_pair_unique` is skipped, generated Storage write policies are dropped, and composite FKs only set nullable reference columns to null on delete.
- Canvas UI now refreshes shared project/assets/messages when a project-level task completes in another conversation, catches cancel/retry errors with PRD-friendly copy, shows a transient canceled status row, opens an upload menu from `+`, wraps long user messages, and confirms generated-history put-back.

Verification:

- `pnpm test`: exit 0; 34 files passed, 2 skipped; 160 tests passed, 2 skipped.
- `pnpm lint`: exit 0.
- `pnpm typecheck`: exit 0.
- `pnpm build`: exit 0.
- `curl -I http://127.0.0.1:3000`: exit 0; HTTP 200 from the existing local dev server.

Remaining:

- `supabase/migrations-pending/` still needs manual review, apply, and live Supabase verification.
- Real image-provider smoke remains opt-in because it may incur provider cost.
- In-app Browser was blocked by `net::ERR_BLOCKED_BY_CLIENT`; Phase 8 browser smoke was updated for current UI copy but could not complete because headless Chrome did not establish the Supabase anonymous-auth cookie.

### 2026-06-05 — Phase 16 follow-up — Retry supersedes old failure cards

Status: done

Trigger: user noticed that after retry generation succeeds, the earlier failed message still shows a retry button above the successful result.

Changes:

- Added frontend retry-supersession logic: once a later generation task with the same locked snapshot exists, the older failed assistant message is filtered from the chat render.
- Latest retry failure remains visible so the user can retry again; canceled retry does not suppress the original failed card.
- PRD updated so retry-created tasks supersede older same-snapshot failure cards.

Verification:

- `pnpm test tests/frontend/task-supersession.test.ts`: exit 0.
- `pnpm test tests/frontend/canvas-visual-ui.test.ts`: exit 0.
- `pnpm lint`: exit 0.
- `pnpm typecheck`: exit 0.
- `pnpm test`: exit 0; 31 files passed, 2 skipped; 140 tests passed, 2 skipped.
- `pnpm build`: exit 0.

### 2026-06-05 — Phase 16 follow-up — Project card menu and preview polish

Status: done

Trigger: user reported that project-card rename/delete menus were clipped near the bottom of the viewport, the Home new-project card height did not visually match adjacent project cards, and image preview opened too large for the current screen.

Changes:

- Image preview modals now fit the current viewport by default; users can see the full image without scrolling at 100%.
- Home recent-project cards and Projects grid cards now use the same cover-based 16:9 anatomy; the new-project card reuses the same cover ratio instead of a mismatched fixed-height tile.
- Project cards no longer use a persistent bottom operation bar. The `···` menu button floats in the title area and appears on hover / focus / menu-open state.
- Project-card menus use viewport-aware positioning, opening upward when there is not enough space below, so rename/delete menus are not clipped by the browser bottom edge.
- PRD and `design.md` were updated to match the new project-card/menu behavior.

Verification:

- `pnpm test tests/frontend/project-card-ui.test.ts`: exit 0.
- `pnpm test tests/frontend/canvas-visual-ui.test.ts`: exit 0.
- `pnpm lint`: exit 0.
- `pnpm typecheck`: exit 0.
- `pnpm test`: exit 0; 30 files passed, 2 skipped; 137 tests passed, 2 skipped.
- `pnpm build`: exit 0.
- Playwright smoke at `http://localhost:3000`: new-project and project-card cover boxes both measured `320 x 180`; project menu stayed inside the viewport. Screenshot captured at `/tmp/lovart-project-card-menu-smoke.png`.

### 2026-06-05 — Phase 16 follow-up — Live UI inspection polish

Status: done

Trigger: user clarified that `页面截图/` is a reference set, then asked to inspect the actually running project before deciding UI changes. The running app was checked at `http://localhost:3000` for Home, Projects, and Canvas empty-project states.

Changes:

- Removed the global page grid from `body`; Home and Projects now render as cleaner neutral app surfaces instead of inheriting canvas-like graph paper.
- Removed the low-value saved/auth badge from Home and Projects chrome; canvas still keeps a low-prominence saved indicator near the project title.
- Kept project covers data-driven: no seed/demo cover images are inserted. Empty projects show a neutral generated-asset placeholder until the project has a real successful generated asset cover.
- Refined project cards with subtle rounding and neutral placeholders.
- Refined the canvas right-panel composer into a rounded, single-surface input area closer to the Lovart reference.

Verification:

- `pnpm lint`: exit 0.
- `pnpm typecheck`: exit 0.
- `pnpm build`: exit 0.
- Browser screenshots captured in `/tmp/lovart-current-ui-audit/` for before/after Home, Projects, and Canvas states.

### 2026-06-05 — Phase 16 follow-up — Review cleanup and interaction fixes

Status: done

Trigger: user reported remaining Phase 16 UX mismatches after review: duplicate generation timers, lingering canvas generating prompt, fake quick-operation copy, homepage first-message entry latency, Logo/brand requests generating without clarification, and global design-token drift on non-canvas surfaces. Work was split across the agent team, then integrated and re-reviewed in the main thread.

Agent-team fixes integrated:

- Global visual system: landed the `design.md` token vocabulary in `globals.css`, removed green/orange decorative remnants from app surfaces, neutralized project cards, and unified danger styling.
- Canvas workspace: removed fake `快捷操作/快捷编辑 Tab` affordances, kept only real copy/download/preview/delete actions, hid the empty-canvas hint while a generation placeholder is active, and made the `C` shortcut focus the real chat input.
- Generation status: right-side generation message cards now show only model/placeholder/generating copy; the single elapsed-time/estimate/cancel control lives in the bottom project-level task row.
- Homepage entry: first-message submission now uses the streaming `from-message?stream=1` transport and navigates as soon as `turn-created` provides the project/conversation/user/assistant payload, instead of waiting for the whole Agent/task chain.
- Agent clarification: underspecified Logo / brand identity / VI / brand-suite requests now clarify first, including in Thinking mode; complete Logo briefs can still proceed directly to generation.
- Thinking / fallback routing: `thinking-started` is emitted before slow Intent work creates a blank wait; fallback mixed-intent routing now prefers explicit drawing goals unless the user says not to generate.
- Specs were tightened so PRD, `agent-design.md`, and `design.md` agree on the Logo clarification exception and the single generation timer/cancel location.

Verification:

- `pnpm lint`: exit 0.
- `pnpm typecheck`: exit 0.
- `pnpm test`: exit 0; 29 files passed, 2 skipped; 132 tests passed, 2 skipped.
- `pnpm build`: exit 0.
- Source scan: app/components/lib contain no old green/orange/danger literals (`rgba(18,108,87,...)`, `rgba(215,110,61,...)`, old red tokens), no fake `快捷操作` / `快捷编辑` UI strings.
- Playwright smoke at `http://localhost:3000`: Home loaded without `匿名会话`; empty project creation opened the canvas; empty-canvas C prompt was visible; fake quick-operation text absent; no full-width canvas header. Screenshot captured at `/tmp/lovart-followup-empty-canvas.png`.

Remaining risk / deferred:

- Real paid image generation was not triggered; live provider latency/result copy still requires explicit provider-cost approval.
- `supabase/migrations-pending/` still needs manual review, apply, and live Supabase verification.

### 2026-06-05 — Phase 16 — Streaming response and visual system alignment

Status: done

Trigger: user requested a deeper PRD/technical-doc/code alignment pass, specifically for Lovart-like streaming/thinking UX, visual shell, selected image UI, generating state, asset naming, project-title editing, anonymous-session wording, a new canonical design spec, and formatted right-panel Agent replies. Work was split across the agent team for docs, backend streaming/Agent behavior, frontend realtime UX, canvas visual UI, assistant reply rendering, then integrated and reviewed in the main thread.

Docs/specs:

- Added `docs/specs/design.md` as the visual source of truth, subordinate to PRD and above code styling details.
- Updated docs navigation/source-of-truth references in `docs/specs/README.md`, `docs/specs/spec-map.md`, `docs/README.md`, and `AGENTS.md`.
- Updated PRD / tech design / agent design to cover progressive turn events, Lovart-style floating canvas chrome, blue selection and horizontal toolbar, gray generating placeholder, noun-like asset names, clarification rules, Thinking brief handoff to Image Prompt Agent, and safe formatted assistant replies.

Backend / Agent behavior:

- Added streaming/progressive message submission mode (`?stream=1`) for message turns and homepage first-message project creation, while preserving the existing JSON response path.
- Streaming events now cover `turn-created`, `thinking-started`, `thinking-done`, `task-created`, `text-done`, `clarify-done`, `error`, and `done`; events are sanitized and do not expose signed URLs, provider payloads, base64 data, or API keys.
- Improved Intent / Thinking / Image Prompt / Result prompt/fallback rules: clear drawing requests proceed, attachment/reference-only requests clarify, explicit no-image requests route to text, Thinking produces visible design-brief content only, and Result Agent writes a visible success/suggestion message.
- Asset names are normalized into short noun phrases (`给我画一只猫` -> `小猫` / `猫咪`, `生成一只小狗` -> `小狗`, etc.).
- Generation success ordering now writes the assistant result message before the task is marked `succeeded`; if the final CAS loses to cancel after asset/element creation, the created rows are compensated and the assistant message is rolled back to canceled copy.

Frontend / canvas:

- Sending now inserts the user message and assistant placeholder immediately and patches them from stream events.
- Active Thinking shows a compact `思考中...` state, then renders parsed summary/steps instead of raw JSON.
- Active generation uses a bottom status row near the input with model name, elapsed/estimate time, and cancel.
- Canvas removed the full-width left header; LV logo, editable project title, and saved indicator now float over the canvas.
- Canvas no longer exposes the product-facing `匿名会话` label; ready state uses low-prominence saved/connection wording.
- Selected generated images now use Lovart-style blue selection, four corner anchors, name + original dimensions above the image, and a horizontal floating toolbar for copy/download/preview/delete.
- Canvas generating state now uses a gray placeholder with a `Generating` pill instead of a large central white modal.
- Right Agent replies render with a safe controlled Markdown subset (paragraphs, bold, bullet/numbered lists, inline code) without HTML injection; thinking remains rendered by the dedicated thinking component.

Verification:

- `pnpm lint`: exit 0.
- `pnpm typecheck`: exit 0.
- `pnpm test`: exit 0; 28 files passed, 2 skipped; 119 tests passed, 2 skipped.
- `pnpm build`: exit 0.
- Browser/Playwright smoke at `http://localhost:3000`: Home loaded without `匿名会话`; new project opened; canvas showed floating LV/project-title controls, no full-width `section > header`, and no server-side bad responses. Screenshot captured at `/tmp/lovart-phase16-canvas-smoke.png`.

Remaining risk / deferred:

- Real paid image generation was not triggered in this phase; live Result Agent/provider behavior remains gated behind explicit provider-cost approval.
- `supabase/migrations-pending/` still needs manual review, apply, and live Supabase verification.

### 2026-06-05 — Phase 15 — Codex review remediation (round 4)

Status: done

Trigger: a Codex agent-team review (verified against the current working tree, not the stale commit). Several headline items were already fixed (cancel-race compensation, async title, caret-`@`) and one contradicted the PRD (selection shows native size — kept). The remaining real items were fixed here.

Frontend (user-visible):

- Conversation-level thinking mode is synced into local state once per conversation (render-time guard), so the "深度思考" carried from Home is used by the next send instead of the local `false` default.
- The first (oldest) conversation now shows the project title (header, history list, search) instead of "新对话"; later untitled conversations still show "新对话".
- `thinking_content` (stored as `{summary, steps}` JSON) is parsed and rendered as summary + step list, with a raw-text fallback.
- Transformer restricted to four corner anchors (`enabledAnchors`).
- First image generated in a project opened empty now auto-selects + centers (tracked via `sawEmptyRef`), while opening an existing project still only fits.

Backend:

- Reference elements are snapshotted to their generated-asset ids at submit time (`input_refs.referenceAssetIds`); the background resolves references from those assets (which persist) so deleting the element before generation no longer drops the reference. Legacy element-id fallback retained.
- Soft-deleted projects: `assertProjectActive` guard added to send (createMessageTurn), message/task/attachment reads, and cancel/retry — they now 404 once the parent project is soft-deleted.
- Disabled/unknown model → `model_unavailable` 400 with PRD copy (was a generic 500), in both the message turn and `PATCH /projects` selected-model.
- Stuck-task recovery: `getProjectActiveTask` fails a pending/running task older than 5 min (timeout copy) so the project lock can't stay held forever; wired into the polled active-task endpoint. `maxDuration=300` exported on the from-message / messages / retry routes.
- DB unique-violation (racing second task) now backfills the assistant placeholder before surfacing `task_in_progress`.
- Image Prompt Agent now sees only the references that survive the model's referenceImageLimit (attachments-first clip).
- Result Agent system prompt hardened ("不暴露 prompt/API/路径…").
- Server-side attachment cap (≤5) added.
- Structured agents retry once before falling back (intent/thinking/chat/imagePrompt/title/result).
- `input_too_large` copy corrected to "上传图片过大，请压缩后重试".
- Signed download URLs extended to 1h and re-signed by the client before expiry (downloadsQuery refetch).

Security/infra (gated + pending):

- Background generation now uses a service-role Supabase client when `SUPABASE_SERVICE_ROLE_KEY` is set (falls back to the user client otherwise) for trusted generated-asset/element/task writes.
- `supabase/migrations-pending/20260605_harden_generated_writes_and_owner_fks.sql` (NOT auto-applied) locks generated-asset writes to service-role and makes the circular FKs owner-scoped; needs manual review + apply + verification (see that folder's README).

Doc sync:

- Storage path: `models-api.md` updated so the attachment path is owner-level (`${ownerId}/attachments/...`) — uploads happen before a project exists; code was already correct.

Tests added: thinking sync / first-conversation label / thinking parse are covered by build + logic; backend additions covered by new unit tests — stuck-task recovery (+ fresh-task no-recover), soft-delete guard on cancel/retry and send, disabled-model 400, reference-snapshot-survives-deletion. (101 passed, 2 skipped.)

Verification:

- `pnpm lint` / `pnpm typecheck` / `pnpm build`: exit 0.
- `pnpm test`: 101 passed, 2 skipped.

Remaining risk / deferred:

- The pending migration + service-role RLS tightening are NOT verified against a live Supabase (gated, fall back to current behavior until the key + migration are applied).
- Real paid image generation still not run (multipart edits, Result Agent over real model, real timeout/retry).

### 2026-06-05 — Phase 14 — Async project title + caret-aware @ mention

Status: done

Trigger: user asked to finish the two previously-deferred items.

Async project title (PRD: 进入时显示「Untitled」占位，后台总结完成后自动替换):

- `createProjectFromMessageTurn` no longer derives the title inline; it returns the project as "Untitled".
- `handleCreateProjectFromMessage` schedules `deriveProjectTitle` via a new `context.runInBackground` (wired to Next `after()` in `route-context.ts`), so the response returns immediately.
- Home appends `titlePending=1` to the canvas URL when the submission had text; the canvas reads it and polls the project (≤6×, 1.5s) until the title is no longer "Untitled", then stops. A genuinely blank project (no text) never polls.

Caret-aware @ mention:

- `handleDraftChange(value, caret)` now opens the mention picker whenever an "@" is typed at the caret anywhere in the text (not only at the end) and strips that "@"; the textarea passes `selectionStart`.

Tests:

- message-turn-service: updated the title test — the turn returns "Untitled", and `deriveProjectTitle` derives "商业主图" separately.
- route-handlers: new test asserts from-message returns "Untitled" + schedules background derivation, and running the scheduled callback persists the derived title.

Verification:

- `pnpm lint`: exit 0.
- `pnpm typecheck`: exit 0.
- `pnpm test`: exit 0; 95 passed, 2 skipped.
- `pnpm build`: exit 0.

### 2026-06-05 — Phase 13 — PRD/contract alignment remediation (round 3)

Status: done

Trigger: a third-pass agent-team audit (UI / backend-data / Agent-Provider) found remaining PRD & tech-design/agent-design contract gaps. User approved fixing all 7 code items + 2 doc syncs, and chose "change code to match docs" for the two trade-off items.

Code:

- Cancel race (HIGH): `executeGenerationTask` now compensates — if the final `running -> succeeded` CAS loses to a cancel after the asset + element were created, it deletes both so a canceled task leaves no canvas product (models-api.md §7.3). Added `deleteGeneratedAsset` to the repository.
- History attachment thumbnails: added `GET /api/conversations/[id]/attachments` (`listConversationAttachments` service → signed thumbnails grouped by message) + client method; canvas user-message bubbles now render attachment thumbnails (click to preview).
- Agent input enrichment: prompt builders now receive recent-turn context (last ~6 messages) for Intent/Thinking/Chat/Image-Prompt, plus reference-element name summary, attachment count, and model capability (referenceImageLimit / default size/ratio) for the Image Prompt Agent.
- Assistant placeholder ordering (changed code to match agent-design): `createMessageTurn` creates the assistant placeholder immediately after the user message, before running agents, then fills it (text) or attaches the task (drawing).
- Canvas panel "定位": 图层 / 历史记录 / 已生成文件列表 now locate = select **and** `centerOnElement`; the file-list item locates an on-canvas asset (preview only for deleted assets).
- Provider timeout + retry: `generateImageWithProvider` adds a per-attempt `AbortController` timeout and retries once only on network failure or 5xx (never 4xx / content-policy / timeout), per models-api.md §7.2.
- from-message atomicity (changed code to match docs): `createProjectFromMessageTurn` soft-deletes the project if conversation/turn creation fails, so a failed first send leaves no empty orphan project.

Docs:

- `tech-design.md`: noted the MVP attachment-metadata limitation (`file_size` sentinel `1`, `width/height` NULL, mime by extension) and the `selected_model` localStorage-until-send behavior.
- `decisions.md`: recorded model-preference-in-localStorage, compensation-not-transaction, and assistant-placeholder-first decisions.

Tests added:

- generation-background-service: cancel-after-create compensation removes asset + element.
- provider: 4xx does not retry, 5xx retries once then succeeds, network failure retries once then `provider_error`.
- messages-service: `listConversationAttachments` returns signed thumbnails grouped per message and rejects cross-owner access.

Verification:

- `pnpm lint`: exit 0.
- `pnpm typecheck`: exit 0.
- `pnpm test`: exit 0; 94 passed, 2 skipped.
- `pnpm build`: exit 0 (new `/api/conversations/[id]/attachments` route included).

Remaining risk / deferred:

- Real paid image generation still not run (reference-edit multipart, Result Agent over the real text model, real timeout/retry against the provider) — gated behind explicit provider-cost approval.
- Compensation is best-effort, not transactional: a crash between a failing step and its compensation can still orphan rows (a reconciliation/GC job would be the durable fix). The late-cancel Storage blob is intentionally left (storage GC out of MVP scope).

### 2026-06-05 — Phase 12 — PRD alignment remediation (round 2)

Status: done

Trigger: user-requested second-pass PRD-vs-code gap audit (four parallel area audits: home, canvas, projects, backend/global rules), then fix the confirmed gaps. The most impactful gaps were backend "wiring" that unit tests using injected fakes had not exercised.

Backend (generation pipeline):

- Reference images now resolved and passed to the model. `generation-background-service.ts` resolves `input_refs.attachments` (bucket `attachments`) and referenced canvas-element assets (bucket `generated`) to signed URLs, ordered attachments-first, clipped to the model `referenceImageLimit`; previously `referenceImages: []` was hardcoded so image-editing / reference generation never worked.
- GPT `/images/edits` now sent as multipart: `provider.ts` fetches each reference signedUrl to a Blob and `form.append("image", blob)` (per models-api.md §5.3); a failed reference download maps to `attachment_invalid`.
- Result Agent wired: success message content is composed from `runResultAgent` (说明 + 可继续修改方向) instead of a fixed string; `textRunner` threaded through `route-context` → `generation-scheduler` → `executeGenerationTask`.
- Differentiated failure copy: `generation-error-text.ts` maps error codes to PRD「错误与提示口径」strings (限流 / 超时 / 模型不可用 / 内容审核 / 附件失效); `mapProviderError` now detects content-moderation from the response body (`content_policy`). The failed assistant message and the canvas failure placeholder both use the mapped copy.
- referenceImageLimit notice: when references exceed the model limit, the success message appends「当前模型最多使用 N 张参考图，已忽略其余 M 张」; the canvas pre-send hint now counts attachments + references.
- Project update-time: added `touchProject` repository method (concrete `updated_at` write, not an empty `.update({})`); send-message, AI-text-reply, and generation-failure now bump it; element create/update/delete switched from empty-patch to `touchProject`.
- `task_in_progress` race: `createGenerationTask` maps the DB unique-violation (23505) to the contractual `task_in_progress` 409.

Frontend:

- Projects rail: removed the PRD-excluded "项目" nav entry and reordered to 新建项目 → 首页.
- Projects undo + load-failure retry no longer reset to page 1; undo merges restored rows back into the loaded grid (sorted by recency), load-failure retry resumes `loadMore` and preserves loaded pages; "加载失败，点击重试" moved to the list bottom; "到底了" hidden in the empty state; "选择项目" gained an icon; single-delete toast copy fixed to「已删除 · 撤销」; delete-confirm brackets `『』`.
- Canvas: opening an existing project now fits-to-content without spuriously auto-selecting/auto-referencing an element (fixed the async-load race); a stale failed task no longer lingers as a centered canvas placeholder; selection shows native asset size (e.g. 2048 × 2048) plus an on-canvas size badge; reference-limit hint counts attachments; failure message shows the mapped PRD copy; background picker replaced the native color input with an inline saturation/value field + hue strip.
- Home: recent strip capped at 4 cards defensively; "查看全部" shown during loading (no longer conflated with empty state); upload validation surfaces every distinct rejection reason; blank-project creation has error handling; cover `<img>` falls back to the placeholder on load error; card date includes the year; delete-confirm brackets `『』`.

Tests added/updated:

- `generation-background-service.test.ts`: Result Agent content composition, reference resolution + clip + ignored-notice, error-code → PRD copy.
- `provider.test.ts`: multipart edits with reference blobs, `attachment_invalid` on failed reference download.
- `normalize-errors.test.ts`: content-moderation detection.
- `assets-elements-service.test.ts`: duplicate-name download suffix.
- `message-turn-service.test.ts`: `input_refs.userText` snapshot.

Verification:

- `pnpm lint`: exit 0.
- `pnpm typecheck`: exit 0.
- `pnpm test`: exit 0; 90 passed, 2 skipped.
- `pnpm build`: exit 0.

Remaining risk / deferred:

- Real paid image generation (reference-edit multipart, Result Agent over the real text model) was NOT run; covered by unit tests with injected fetch/runner, gated behind explicit provider-cost approval.
- Async/旁路 title summarization was intentionally kept synchronous: it already yields the correct title via CAS (no overwrite after manual rename); only the PRD's "先显示 Untitled 占位再异步替换" micro-UX differs.
- `@` mention still triggers on a trailing `@` (functional); full mid-text caret-aware mention not reworked.

### 2026-06-05 — Phase 11 — PRD/UI review remediation

Status: done

Trigger: user-requested review of PRD feature coverage and UI fidelity against `页面截图/`, then fix confirmed gaps. Each gap was confirmed from four angles (PRD text, reference screenshots, code trace, live runtime render + Playwright DOM probe) before changing code.

Files changed:

- `app/api/conversations/[conversationId]/tasks/route.ts` (new)
- `components/lovart-home.tsx`
- `components/canvas-page.tsx`
- `components/konva-canvas-workspace.tsx`
- `components/lovart-ui.tsx`
- `components/projects-page.tsx`
- `lib/api/types.ts`
- `lib/api/messages-service.ts`
- `lib/api/route-handlers.ts`
- `lib/api/supabase-repository.ts`
- `lib/api/test-repository.ts`
- `lib/frontend/api-client.ts`

What changed:

- Backend: added an additive read-only `listGenerationTasksByConversation` repository method + `listConversationTasks` service + `GET /api/conversations/[id]/tasks` route + client method, so the conversation can map assistant messages to their generation task/result asset. No schema or existing-contract change.
- Home: rebuilt to match the reference screenshot — removed the left rail and the leftover "对话预览/共享画布" panel, centered brand + single input box with one-row toolbar (+ / thinking / model popover / send), recent projects as a bottom horizontal strip with 查看全部, attachment thumbnails, per-card rename/delete with confirm + 5s undo.
- Canvas: removed the extra rail (clickable LV logo returns home), removed the "共享画布" scaffolding box, added conversation-title header with history dropdown + search (∨) and collapse/expand (→|), in-input thinking toggle with "新建对话?" confirm + draft-protection confirms, named reference tags, @ mention picker, attachment thumbnails, hexagon model popover, and in-chat generation rendering (generating + elapsed/estimate + cancel; failed + retry; success image + model badge + download). Send button disabled while a task is active (project-level lock).
- Canvas workspace: empty-hint text completed ("…或按 C 开始对话"); background picker gained preset swatches + invalid-hex error state that blocks apply; Layers panel split into 图层 (with z-index up/down reorder + locate) and 历史记录 (locate / 放回画布); zoom % opens a 50/100/200/适应内容 menu; minimap shows a viewport rectangle; preview modal gained zoom in/out + download; removed the debug 右移/放大尺寸 buttons.
- Projects: delete now requires a confirm dialog (single + batch); undo toast auto-expires after 5s.
- Shared UI: added `ModelSelect` (hexagon popover), `ThinkingToggle`, `AttachmentThumbs`, and `ConfirmDialog` to `lovart-ui.tsx`.

Verification:

- `pnpm typecheck`: exit 0.
- `pnpm lint`: exit 0.
- `pnpm test`: exit 0; 74 passed, 2 skipped.
- `pnpm build`: exit 0; new tasks route included.
- Playwright (real browser, anonymous session ready, no console errors): confirmed home layout (no rail/no preview panel, model popover, thinking toggle), canvas controls (logo home, history dropdown + search, collapse/expand, thinking toggle, removed scaffolding, full empty-hint, @ picker opens and consumes "@"), projects delete-confirm (`DELETE 200`) + undo restore (`restore 200`) + 5s toast auto-expire, and P2 panels (background presets + invalid-hex blocks apply, layers/history split, zoom menu 50/100/200/适应内容, minimap).

Remaining risk:

- Real paid image generation was NOT triggered from the browser; generation-dependent visuals (in-chat real image, thinking-confirm with populated conversation) are covered by typecheck/build/unit tests + logic, not by a live generated image.
- Reference-tag emoji uses a fixed 🐶 prefix; multi-reference uses add-and-dedupe (cap 5) rather than PRD's "replace current auto reference" nuance.

### 2026-06-05 — Phase 10 — Start end-to-end QA and hardening

Status: done

Files changed:

- `components/canvas-page.tsx`
- `components/konva-canvas-workspace.tsx`
- `components/lovart-home.tsx`
- `components/lovart-ui.tsx`
- `components/projects-page.tsx`
- `docs/development/phases/phase-10-end-to-end-qa-hardening.md`
- `docs/development/decisions.md`
- `docs/development/progress.md`
- `docs/development/verification-log.md`
- `lib/api/message-turn-service.ts`
- `lib/api/projects-service.ts`
- `lib/api/supabase-repository.ts`
- `lib/api/test-repository.ts`
- `lib/api/types.ts`
- `tests/api/message-turn-service.test.ts`
- `tests/api/projects-service.test.ts`
- `tests/api/tasks-service.test.ts`
- `tests/smoke/phase10_final_smoke.py`

What changed:

- Created the current phase execution plan for final MVP acceptance, message send hardening, title derivation, frontend QA gaps, security checks, and full verification.
- Identified remaining high-risk gaps from the current code and specs: attachment row persistence, reference ownership/project validation, automatic title derivation, project cover thumbnails, keyboard/cross-page workflow QA, and final Supabase/security verification.
- Added attachment row persistence for send-message turns with owner-prefix path validation and allowed image mime inference.
- Added server-side canvas reference validation so referenced elements must belong to the current owner and project.
- Added Title Agent-backed project and conversation title derivation with CAS-style persistence helpers.
- Added service-level active-task cancellation when projects are soft-deleted, matching the database trigger behavior.
- Added project card cover thumbnails from signed private generated-asset URLs.
- Wired the rail "new project" control on Home, Projects, and Canvas.
- Added canvas workspace keyboard behavior for C focus, Delete removal, and Cmd/Ctrl+C then Cmd/Ctrl+V copy/paste.
- Added Phase 10 browser smoke for project cover thumbnails, rail new project, prompt focus, and canvas keyboard copy/paste/delete.

Verification:

- `pnpm test`: exit 0; 24 test files passed and 2 skipped; 74 tests passed and 2 skipped.
- `pnpm lint`: exit 0.
- `pnpm typecheck`: exit 0.
- `pnpm build`: exit 0.
- Backend smoke against `http://localhost:3001` with `LOVART_DISABLE_GENERATION_BACKGROUND=1`: exit 0.
- `LOVART_BASE_URL=http://localhost:3001 python3 -u tests/smoke/phase8_frontend_smoke.py`: exit 0.
- `LOVART_BASE_URL=http://localhost:3001 python3 -u tests/smoke/phase9_canvas_smoke.py`: exit 0.
- `LOVART_BASE_URL=http://localhost:3001 python3 -u tests/smoke/phase10_final_smoke.py`: exit 0.
- `RUN_TEXT_MODEL_SMOKE=1 pnpm test tests/smoke/text-agent-smoke.test.ts`: exit 0.
- `pnpm test tests/smoke/image-provider-smoke.test.ts`: exit 0 with 1 skipped test by default.
- Security grep: no provider or service-role key references in `app`, `components`, `lib/frontend`, or browser Supabase helpers.

Remaining risk:

- Real LaoZhang image-provider smoke remains explicit opt-in because it generates an image and may incur provider cost.

Next action:

- Optional: run `RUN_IMAGE_PROVIDER_SMOKE=1 pnpm test tests/smoke/image-provider-smoke.test.ts` only with explicit provider-cost approval.

### 2026-06-05 — Phase 1 — Start app scaffold

Status: done

Files changed:

- `.env.example`
- `.gitignore`
- `app/globals.css`
- `app/layout.tsx`
- `app/page.tsx`
- `app/providers.tsx`
- `components/lovart-home.tsx`
- `docs/development/phases/phase-01-app-scaffold.md`
- `docs/development/progress.md`
- `eslint.config.mjs`
- `lib/supabase/anonymous.ts`
- `lib/supabase/client.ts`
- `lib/supabase/config.ts`
- `lib/supabase/middleware.ts`
- `lib/supabase/server.ts`
- `next.config.ts`
- `package.json`
- `pnpm-lock.yaml`
- `postcss.config.mjs`
- `proxy.ts`
- `tsconfig.json`

What changed:

- Created the current phase execution plan for the app scaffold.
- Added a runnable Next.js App Router application shell.
- Added Supabase browser/server/proxy helpers and anonymous-session bootstrap.
- Added a Lovart workspace entry screen with prompt input, model selector, attachment control, recent-project panel, and conversation/canvas shell placeholders.
- Added `.env.example`; `.gitignore` ignores `.env` and `.env.*` while keeping `.env.example`.
- Confirmed Supabase project `copy_lovart` exists with ref `your-supabase-project-ref`.
- Actual `package.json` scripts: `dev`, `build`, `lint`, `typecheck`.

Verification:

- Supabase project check: `ACTIVE_HEALTHY`.
- `pnpm install`: exit 0.
- `pnpm lint`: exit 0.
- `pnpm typecheck`: exit 0.
- `pnpm build`: exit 0.
- `pnpm dev`: local server ready at `http://localhost:3000`.
- Browser check: page rendered; no browser console errors/warnings; no login/password entry found.
- Repository check: docs and `页面截图/` files are still present.

Remaining risk:

- `.env` exists locally but its contents were not read; `.env` is ignored by `.gitignore`.
- Supabase anonymous auth cannot be fully verified until `NEXT_PUBLIC_SUPABASE_ANON_KEY` is configured and Phase 2 schema/RLS is applied.

Next action:

- Start Phase 2: Supabase schema, RLS, storage buckets, and owner-isolation verification.

### 2026-06-05 — Phase 2 — Start Supabase schema

Status: blocked

Files changed:

- `docs/development/phases/phase-02-supabase-schema.md`
- `docs/development/progress.md`
- `docs/development/verification-log.md`
- `supabase/migrations/20260605070000_initial_schema.sql`
- `supabase/migrations/20260605073000_harden_schema_advisors.sql`

What changed:

- Created the current phase execution plan for Supabase schema and security.
- Confirmed schema work targets Supabase project `your-supabase-project-ref`.
- Added and applied the initial schema migration for projects, conversations, messages, attachments, generation tasks, generated assets, and canvas elements.
- Added and applied a hardening migration to revoke public execution on the trigger function and add covering indexes for foreign keys.
- Created private `attachments` and `generated` storage buckets with owner-prefix policies.

Verification:

- Supabase project check from Phase 1 remains current: `ACTIVE_HEALTHY`.
- `initial_schema` migration: applied successfully.
- `harden_schema_advisors` migration: applied successfully.
- Public business tables: 7 tables exist with RLS enabled.
- Storage buckets: `attachments` and `generated` exist with `public=false`.
- SQL RLS behavior checks: owner can select own project, another owner cannot select or insert as that owner.
- Active task uniqueness check: second pending task for one project rejected with `23505`.
- Soft delete trigger check: active task moved to `canceled`.
- Supabase security advisor: no lints after hardening.
- Supabase performance advisor: only unused-index INFO entries remain, expected for a new empty schema.
- Real client anonymous-auth check: failed because Supabase Auth returned `Anonymous sign-ins are disabled`.

Remaining risk:

- Phase 2 cannot fully pass until Anonymous Sign-Ins are enabled in the Supabase Dashboard Auth Providers settings.
- Real client storage upload/download RLS verification is pending because anonymous sign-in is disabled.

Next action:

- Enable Anonymous Sign-Ins for Supabase project `your-supabase-project-ref`, then rerun real client anonymous session and storage owner-prefix checks.

### 2026-06-05 — Phase 3 — Start backend API foundation

Status: in_progress

Files changed:

- `docs/development/phases/phase-03-backend-api-foundation.md`
- `docs/development/progress.md`

What changed:

- Created the current phase execution plan for project, conversation, and message skeleton APIs.
- Rechecked Supabase anonymous auth; it still returns `Anonymous sign-ins are disabled`.

Verification:

- `pnpm lint && pnpm typecheck`: exit 0 before API work.
- Supabase anonymous sign-in recheck: still disabled.

Remaining risk:

- Full route smoke checks with a real anonymous browser session remain blocked until Anonymous Sign-Ins is enabled in Supabase.

Next action:

- Add tests and implement the Phase 3 API service layer and route handlers.

### 2026-06-05 — Phase 3 — Implement backend API foundation

Status: done

Files changed:

- `app/api/conversations/[conversationId]/messages/route.ts`
- `app/api/projects/route.ts`
- `app/api/projects/[projectId]/conversations/route.ts`
- `app/api/projects/[projectId]/restore/route.ts`
- `app/api/projects/[projectId]/route.ts`
- `app/api/projects/batch-delete/route.ts`
- `app/api/projects/batch-restore/route.ts`
- `app/api/projects/from-message/route.ts`
- `app/api/projects/recent/route.ts`
- `docs/development/decisions.md`
- `docs/development/phases/phase-03-backend-api-foundation.md`
- `docs/development/progress.md`
- `docs/development/verification-log.md`
- `lib/api/conversations-service.ts`
- `lib/api/errors.ts`
- `lib/api/http.ts`
- `lib/api/messages-service.ts`
- `lib/api/projects-service.ts`
- `lib/api/route-context.ts`
- `lib/api/route-handlers.ts`
- `lib/api/supabase-repository.ts`
- `lib/api/test-repository.ts`
- `lib/api/types.ts`
- `package.json`
- `pnpm-lock.yaml`
- `tests/api/conversations-service.test.ts`
- `tests/api/errors.test.ts`
- `tests/api/http.test.ts`
- `tests/api/messages-service.test.ts`
- `tests/api/projects-service.test.ts`
- `tests/api/route-handlers.test.ts`
- `vitest.config.ts`

What changed:

- Added Vitest and API unit test coverage.
- Added stable API error helpers and request parsing helpers.
- Added project service behavior for list/recent/create/detail/update/soft-delete/restore/batch operations.
- Added conversation service behavior for list/search/create.
- Added message skeleton behavior for existing conversations and home `from-message` submissions without model calls.
- Added in-memory repository tests and a Supabase repository implementation for production routes.
- Added App Router route handlers for Phase 3 project, conversation, and message skeleton APIs.

Verification:

- `pnpm test`: exit 0; 6 files and 20 tests passed.
- `pnpm lint`: exit 0.
- `pnpm typecheck`: exit 0.
- `pnpm build`: exit 0; Next build included all Phase 3 API routes.
- Supabase SQL follow-up: business table RLS, private buckets, and owner-prefix policies still exist.
- Real Supabase client follow-up: anonymous sign-in, owner RLS isolation, and Storage owner-prefix checks passed.
- Real browser route smoke: `tests/smoke/phase3_api_smoke.py` passed against `http://localhost:3000`.

Remaining risk:

- None for the Phase 3 gate; generation behavior remains intentionally out of scope until later phases.

Next action:

- Start Phase 4: upload, asset, and canvas-element backend.

### 2026-06-05 — Phase 4 — Start upload, asset, and canvas backend

Status: done

Files changed:

- `docs/development/phases/phase-04-upload-asset-canvas-backend.md`
- `docs/development/progress.md`
- `app/api/assets/[assetId]/download/route.ts`
- `app/api/elements/[elementId]/route.ts`
- `app/api/projects/[projectId]/assets/route.ts`
- `app/api/projects/[projectId]/elements/route.ts`
- `app/api/uploads/sign/route.ts`
- `docs/development/decisions.md`
- `docs/development/verification-log.md`
- `lib/api/assets-elements-service.ts`
- `lib/api/route-handlers.ts`
- `lib/api/supabase-repository.ts`
- `lib/api/test-repository.ts`
- `lib/api/types.ts`
- `lib/api/uploads-service.ts`
- `tests/api/assets-elements-service.test.ts`
- `tests/api/route-handlers.test.ts`
- `tests/api/uploads-service.test.ts`
- `tests/smoke/phase3_api_smoke.py`

What changed:

- Created the current phase execution plan for private upload signing, generated asset APIs, and canvas element lifecycle APIs.
- Confirmed this phase keeps generation model calls out of scope and focuses on backend persistence/contracts.
- Added upload signing validation for jpg/png/webp up to 10MB with owner-prefixed Storage paths.
- Added generated asset list and signed download APIs.
- Added canvas element create/put-back, geometry/z-index patch, and delete APIs.
- Extended the Supabase repository for generated assets, canvas elements, and Storage signed URLs.
- Extended browser smoke coverage for real anonymous upload signing and asset/element lifecycle.

Verification:

- `pnpm test`: exit 0; 8 files and 27 tests passed.
- `pnpm lint`: exit 0.
- `pnpm typecheck`: exit 0.
- `pnpm build`: exit 0.
- Real browser smoke against `http://localhost:3000`: passed upload signing acceptance/rejection, generated asset fixture upload/list/download, element create/patch/delete, asset preservation, and put-back.

Remaining risk:

- None for the Phase 4 gate; real generation-created asset flow remains intentionally out of scope until generation phases.

Next action:

- Start Phase 5: Text Agent backend.

### 2026-06-05 — Phase 5 — Start text Agent backend

Status: done

Files changed:

- `docs/development/phases/phase-05-text-agent-backend.md`
- `docs/development/progress.md`
- `docs/development/decisions.md`
- `docs/development/verification-log.md`
- `lib/agents/ai-sdk-runner.ts`
- `lib/agents/fallbacks.ts`
- `lib/agents/prompts.ts`
- `lib/agents/runners.ts`
- `lib/agents/schemas.ts`
- `lib/agents/types.ts`
- `tests/agents/runners.test.ts`
- `tests/agents/schemas-fallbacks.test.ts`
- `tests/smoke/text-agent-smoke.test.ts`

What changed:

- Created the current phase execution plan for server-only text Agent schemas, prompts, fallback behavior, and optional real text-model smoke.
- Added Zod schemas for Intent, Thinking, Image Prompt, Title, and Result Agent outputs.
- Added JSON extraction and deterministic fallback helpers.
- Added injectable Agent runners for Intent, Thinking, Chat, Image Prompt, Title, and Result.
- Added an AI SDK text runner using LaoZhang/OpenAI-compatible chat completions.
- Added default-skipped real text model smoke test.

Verification:

- `pnpm test`: exit 0; 33 tests passed, 1 real-model smoke skipped by default.
- `RUN_TEXT_MODEL_SMOKE=1 pnpm test tests/smoke/text-agent-smoke.test.ts`: exit 0.
- `pnpm lint`: exit 0.
- `pnpm typecheck`: exit 0.
- `pnpm build`: exit 0.
- Frontend/API search for text model env strings: no matches in `app`, `components`, `lib/supabase`, or `lib/api`.

Remaining risk:

- None for the Phase 5 gate; message APIs still return skeleton responses until the generation lifecycle phase wires orchestration.

Next action:

- Start Phase 6: Image Provider backend.

### 2026-06-05 — Phase 6 — Start image Provider backend

Status: done

Files changed:

- `docs/development/phases/phase-06-image-provider-backend.md`
- `docs/development/progress.md`
- `docs/development/verification-log.md`
- `lib/image-provider/models.ts`
- `lib/image-provider/provider.ts`
- `lib/image-provider/request-mapping.ts`
- `lib/image-provider/results.ts`
- `tests/image-provider/model-config.test.ts`
- `tests/image-provider/normalize-errors.test.ts`
- `tests/image-provider/provider.test.ts`
- `tests/image-provider/request-mapping.test.ts`
- `tests/smoke/image-provider-smoke.test.ts`

What changed:

- Created the current phase execution plan for LaoZhang image Provider configuration, request mapping, output normalization, and error mapping.
- Confirmed this phase focuses on Provider code; task lifecycle orchestration remains Phase 7.
- Added image model config with enabled models `gpt-image-2-vip` and `gemini-3-pro-image-preview`; unverified `gpt-image-1.5` and `seedream-5-0-260128` remain disabled.
- Added provider request mapping with per-model parameter whitelists and reference clipping.
- Added output normalization for Images API URL/base64 responses and Gemini native inline image responses.
- Added stable provider error mapping and a raw fetch wrapper with injected fetch for simulated tests.
- Added an explicit opt-in real image Provider smoke test.

Verification:

- `pnpm test`: exit 0; 43 tests passed, 2 real smoke tests skipped by default.
- `pnpm lint`: exit 0.
- `pnpm typecheck`: exit 0.
- `pnpm build`: exit 0.
- Simulated provider smoke via mocked fetch: passed.

Remaining risk:

- Real image generation smoke has not been executed; it is gated behind `RUN_IMAGE_PROVIDER_SMOKE=1` to avoid accidental provider cost.

Next action:

- Start Phase 7: Generation task lifecycle.

### 2026-06-05 — Phase 7 — Start generation task lifecycle

Status: done

Files changed:

- `app/api/tasks/[taskId]/route.ts`
- `app/api/tasks/[taskId]/cancel/route.ts`
- `app/api/tasks/[taskId]/retry/route.ts`
- `docs/development/phases/phase-07-generation-task-lifecycle.md`
- `docs/development/progress.md`
- `docs/development/decisions.md`
- `docs/development/verification-log.md`
- `lib/api/generated-image-storage.ts`
- `lib/api/generation-background-service.ts`
- `lib/api/generation-config.ts`
- `lib/api/generation-scheduler.ts`
- `lib/api/message-turn-service.ts`
- `lib/api/route-context.ts`
- `lib/api/route-handlers.ts`
- `lib/api/supabase-repository.ts`
- `lib/api/tasks-service.ts`
- `lib/api/test-repository.ts`
- `lib/api/types.ts`
- `lib/image-provider/env-generator.ts`
- `tests/api/generated-image-storage.test.ts`
- `tests/api/generation-background-service.test.ts`
- `tests/api/generation-config.test.ts`
- `tests/api/generation-scheduler.test.ts`
- `tests/api/message-turn-service.test.ts`
- `tests/api/route-handlers.test.ts`
- `tests/api/tasks-service.test.ts`
- `tests/image-provider/env-generator.test.ts`
- `tests/smoke/phase3_api_smoke.py`

What changed:

- Created the current phase execution plan for text/clarify orchestration, drawing task creation, polling, cancel, retry, background execution, and terminal-state handling.
- Replaced message skeleton behavior with full text/clarify orchestration using injectable text Agent runners.
- Added drawing turn handling that creates user message, assistant placeholder, locked generation task snapshot, model/provider estimate, and active-task conflict behavior.
- Added generation task polling, cancel, and retry services plus App Router endpoints.
- Added background task execution with pending-to-running CAS, provider/storage injection, success/failure terminal states, late-cancel result ignoring, generated asset and canvas element creation, assistant message result/failure updates, and project cover updates.
- Added Supabase generated-image storage adapter for provider URL/base64 results with image metadata parsing.
- Wired route context to schedule generation work through Next `after()` and LaoZhang image provider env, with `LOVART_DISABLE_GENERATION_BACKGROUND=1` for safe route smoke.

Verification:

- `pnpm test`: exit 0; 21 test files passed and 2 smoke test files skipped by default; 59 tests passed and 2 skipped.
- `pnpm lint`: exit 0.
- `pnpm typecheck`: exit 0.
- `pnpm build`: exit 0.
- HTTP route smoke: exit 0 against `http://localhost:3001` with `LOVART_DISABLE_GENERATION_BACKGROUND=1`; covered anonymous-auth API calls, text turns, task poll/cancel/retry, asset routes, and canvas element routes.

Remaining risk:

- Real image generation remains explicit opt-in because it may incur provider cost; simulated provider/storage paths passed.
- Attachment rows are still not persisted from `attachmentPaths`; upload signing remains Storage-only until the attachment persistence subtask is started.

Next action:

- Start Phase 8: workspace frontend data integration.

### 2026-06-05 — Phase 8 — Start frontend shell and API wiring

Status: done

Files changed:

- `app/projects/page.tsx`
- `app/projects/[projectId]/page.tsx`
- `components/canvas-page.tsx`
- `components/lovart-home.tsx`
- `components/lovart-ui.tsx`
- `components/projects-page.tsx`
- `components/use-anonymous-session.ts`
- `docs/development/phases/phase-08-frontend-shell-api-wiring.md`
- `docs/development/progress.md`
- `docs/development/decisions.md`
- `docs/development/verification-log.md`
- `lib/frontend/api-client.ts`
- `lib/frontend/upload-validation.ts`
- `tests/frontend/api-client.test.ts`
- `tests/frontend/upload-validation.test.ts`
- `tests/smoke/phase8_frontend_smoke.py`

What changed:

- Created the current phase execution plan for Home, Projects, and Canvas shell routing and API wiring.
- Confirmed Phase 8 scope is frontend data loading/navigation/task state display, not full react-konva canvas operations.
- Added a typed frontend API client covering project lists, recent projects, message sends, task poll/cancel/retry, and upload signing/upload.
- Replaced hardcoded Home data with anonymous-session-gated React Query loading, enabled image model selector, thinking toggle, attachment validation/upload, prompt submission, blank project creation, and navigation into the canvas route.
- Added `/projects` shell with project grid, load-more pagination, rename, single delete, batch delete, and undo restore.
- Added `/projects/[projectId]` canvas shell with project title editing, shared canvas placeholder from persisted elements, conversation list, message list, send form, model selector, attachment upload, active task polling, cancel, and retry display.
- Added browser smoke for Home, Projects, Canvas, and pending-task cancellation state.

Verification:

- `pnpm test`: exit 0; 23 test files passed and 2 smoke test files skipped by default; 64 tests passed and 2 skipped.
- `pnpm lint`: exit 0.
- `pnpm typecheck`: exit 0.
- `pnpm build`: exit 0; Next build includes `/projects` and `/projects/[projectId]`.
- `LOVART_BASE_URL=http://localhost:3000 python3 tests/smoke/phase8_frontend_smoke.py`: exit 0; covered Home, Projects, Canvas, and task cancel state.

Remaining risk:

- Full react-konva canvas operations remain Phase 9 scope.
- Real drawing submission from the browser can call the configured image provider; routine frontend smoke uses task fixtures to avoid provider cost.

Next action:

- Start Phase 9: canvas workspace interactions.

### 2026-06-05 — Phase 9 — Start canvas workspace interactions

Status: done

Files changed:

- `components/canvas-page.tsx`
- `components/konva-canvas-workspace.tsx`
- `docs/development/phases/phase-09-canvas-workspace-interactions.md`
- `docs/development/progress.md`
- `docs/development/decisions.md`
- `docs/development/verification-log.md`
- `lib/frontend/api-client.ts`
- `lib/frontend/canvas-math.ts`
- `tests/frontend/api-client.test.ts`
- `tests/frontend/canvas-math.test.ts`
- `tests/smoke/phase9_canvas_smoke.py`

What changed:

- Created the current phase execution plan for react-konva canvas interactions, asset panels, minimap, preview, download, and put-back.
- Confirmed Phase 9 must replace the Phase 8 placeholder canvas while preserving API wiring and task state.
- Added frontend canvas API methods for signed asset downloads, generated asset lists, element create/patch/delete, and project background updates.
- Added canvas math helpers for fit-to-content, cursor-anchored zoom, scale clamping, and resize normalization.
- Replaced placeholder canvas with a dynamic react-konva workspace rendering persisted elements from signed asset URLs.
- Added selection, reference tag wiring, zoom, pan, fit, direct drag, Transformer resize, copy, delete, preview, download, background color updates, layer/history panel, generated file list, minimap, and put-back.
- Added browser smoke for persisted element rendering, zoom/pan/minimap, select/reference, move/resize persistence, copy/delete, asset preservation, preview, put-back, and background color.

Verification:

- `pnpm test`: exit 0; 24 test files passed and 2 smoke test files skipped by default; 67 tests passed and 2 skipped.
- `pnpm lint`: exit 0.
- `pnpm typecheck`: exit 0.
- `pnpm build`: exit 0.
- `LOVART_BASE_URL=http://localhost:3000 python3 tests/smoke/phase8_frontend_smoke.py`: exit 0.
- `LOVART_BASE_URL=http://localhost:3000 python3 tests/smoke/phase9_canvas_smoke.py`: exit 0.

Remaining risk:

- Direct pointer drag/Transformer interactions are implemented; browser smoke uses stable command buttons for move/resize assertions in addition to a canvas pan drag.
- Full final MVP acceptance and security/hardening audit remain Phase 10 scope.

Next action:

- Start Phase 10: end-to-end QA and hardening.

## Phase 18 — Tool-Calling Planner Agent (feature-flagged)

Status: implemented + verified behind `LOVART_USE_PLANNER_AGENT` (default OFF). Full record in `docs/development/phases/phase-18-tool-calling-planner-agent.md`.

- Replaced (flag-on) the Intent+Chat+ImagePrompt chain with a single tool-calling Planner (`generate_image` | `reply`) + a server-side `adjudicate()` hard-rule layer; legacy chain remains default + fallback and is byte-identical when the flag is off.
- Verification: `pnpm typecheck`/`lint`/`build` exit 0; `pnpm test` 180 passed / 2 skipped. Two review rounds (agent-team + independent) + a confirmation pass; all findings fixed (commits f7ea06a, d7e6613, 70d1f42, 85cbd94).

Remaining: real-traffic/local provider smoke + the decision to flip the default and fold the design into `agent-design.md`/`tech-design.md` are deferred (proposal §8 step 10).

Next action: run the §6 validation matrix against a live model before flipping the default.
