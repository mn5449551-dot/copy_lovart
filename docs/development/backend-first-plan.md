# Lovart Backend-First Development Plan

> This document defines the full-project **major phases** for an AI agent to build the Lovart MVP. It intentionally does not lock every small implementation step upfront. At the start of each major phase, create a phase-specific execution plan based on the current codebase state, previous phase results, and any updated specs.

## 1. Execution Principles

- Backend first: stabilize data model, API contracts, task lifecycle, and model integration before frontend polish.
- Prefer open-source foundations and mature libraries already selected in `docs/specs/tech-design.md`.
- Keep `AGENTS.md` as the single agent work guide.
- Keep product behavior in `docs/specs/prd.md`, technical architecture in `docs/specs/tech-design.md`, Agent behavior in `docs/specs/agent-design.md`, and model/provider details in `docs/specs/models-api.md`.
- Use `docs/development/` for progress, decisions, and verification records.
- Do not commit secrets, signed URLs, base64 image payloads, or private local file paths.

## 2. Phase Planning Rule

At the start of each major phase:

1. Read the current source specs and all previous development records.
2. Inspect the current codebase state.
3. Create or update a phase execution file under `docs/development/phases/`, for example:
   - `docs/development/phases/phase-01-app-scaffold.md`
   - `docs/development/phases/phase-02-supabase-schema.md`
4. Break only that current major phase into small implementation steps.
5. Update `docs/development/progress.md` to mark the phase as `in_progress`.

Within a major phase:

- Complete the small implementation steps for that phase.
- Record important decisions in `docs/development/decisions.md`.
- Keep progress entries current after meaningful changes or blockers.

At the end of a major phase:

1. Run one unified phase verification after all small steps in that phase are complete.
2. Record commands, manual checks, result, and remaining risk in `docs/development/verification-log.md`.
3. Update `docs/development/progress.md` to `done`, `blocked`, or `verification_pending`.
4. Do not start the next major phase until the current phase gate passes or the blocker is explicitly recorded.

## 3. Major Phase Overview

| Phase | Name | Purpose | Completion Gate |
|---:|---|---|---|
| 0 | Documentation and repo foundation | Prepare agent instructions, env placeholders, progress records, and spec map | Development records exist and reference checks pass |
| 1 | App scaffold | Create runnable Next.js + Supabase foundation from open-source starter | App runs locally; package scripts documented |
| 2 | Supabase schema and security | Add database schema, RLS, private buckets, anonymous auth | Owner isolation and private storage assumptions verified |
| 3 | Backend API foundation | Implement project, conversation, message, restore, and ownership APIs | Backend contract checks pass without model calls |
| 4 | Upload, asset, and canvas-element backend | Implement private uploads, generated assets, canvas elements, download and put-back APIs | Asset/element lifecycle passes backend verification |
| 5 | Text Agent backend | Implement Intent, Thinking, Chat, ImagePrompt, Title, Result functions | Agent schemas, fallbacks, and smoke checks pass |
| 6 | Image Provider backend | Implement LaoZhang image Provider, model config, param whitelist, error mapping | Provider request mapping and real/simulated smoke checks pass |
| 7 | Generation task lifecycle | Implement durable send/generate/poll/retry/cancel/timeout flow | Task terminal states and retry/cancel semantics pass |
| 8 | Frontend shell and API wiring | Build Home, Projects, Canvas shells on stable backend contracts | Browser navigation and data-loading smoke checks pass |
| 9 | Canvas workspace interactions | Implement react-konva canvas tools, panels, element operations, references | Canvas behavior matches PRD checks |
| 10 | End-to-end QA and hardening | Verify the MVP as one product and close remaining risks | Final MVP acceptance passes |

## 4. Phase Gates

### Phase 0: Documentation And Repo Foundation

Gate:

- `AGENTS.md` is the single detailed agent work guide.
- `CLAUDE.md` points to `AGENTS.md`.
- `docs/development/` contains progress, decision, verification, and phase-plan structure.
- `.env` exists with model variable names but no committed secret.
- `.gitignore` excludes `.env` and app build artifacts.

Unified verification:

- Confirm no lowercase `agent.md` file exists.
- Confirm no stale references require lowercase `agent.md`.
- Confirm required development record files exist.

### Phase 1: App Scaffold

Gate:

- A Next.js App Router + Supabase starter is running locally.
- Actual `package.json` scripts are recorded in `progress.md`.
- Existing specs and screenshots are preserved.
- Default login/password UI is not exposed as the MVP entry surface.

Unified verification:

- Install dependencies.
- Run available lint/build/dev checks.
- Record exact commands and results.

### Phase 2: Supabase Schema And Security

Gate:

- Core business tables exist.
- RLS policies isolate rows by anonymous owner.
- Private Storage buckets exist for attachments and generated images.
- Active generation task uniqueness is DB-enforced.

Unified verification:

- Apply migrations.
- Verify owner can access own data.
- Verify another anonymous owner cannot access that data.
- Verify storage is private by default.

### Phase 3: Backend API Foundation

Gate:

- Project CRUD, recent projects, restore, batch operations, conversations, and message skeleton APIs work.
- Server ownership validation is explicit.
- API errors use a stable `code + message` shape.

Unified verification:

- Run route tests or manual HTTP checks for all phase routes.
- Verify soft-deleted projects are excluded from normal lists.
- Verify invalid ownership fails.

### Phase 4: Upload, Asset, And Canvas-Element Backend

Gate:

- Upload signing validates type/size limits.
- Attachments remain message-only references.
- Generated assets and canvas elements are separate.
- Deleting an element preserves the asset.
- Put-back creates a new element from an existing asset.

Unified verification:

- Verify upload acceptance/rejection cases.
- Verify asset list after element deletion.
- Verify put-back behavior.

### Phase 5: Text Agent Backend

Gate:

- Text Agent functions exist and are server-only.
- Structured outputs are schema-validated.
- JSON failure and model failure fallbacks work.
- Text model is not exposed to the frontend model selector.

Unified verification:

- Run unit tests for schemas and fallback behavior.
- Run real text-model smoke test only when `LAOZHANG_API_KEY` exists.

### Phase 6: Image Provider Backend

Gate:

- Enabled image models are configured.
- Disabled/unverified models are hidden.
- Provider builds per-model whitelisted request params.
- Provider normalizes URL/base64 output.
- Provider errors map to stable project error codes.

Unified verification:

- Verify param mapping for each enabled model.
- Verify unsupported params are dropped.
- Run real image-provider smoke test only when `LAOZHANG_API_KEY` exists.

### Phase 7: Generation Task Lifecycle

Gate:

- Drawing send flow creates user message, assistant placeholder, locked task snapshot, and background execution.
- Polling exposes task state.
- Retry uses the original snapshot.
- Cancel and timeout ignore late provider results.
- Only one active generation task can exist per project.

Unified verification:

- Verify `succeeded`, `failed`, and `canceled` terminal states.
- Verify retry snapshot behavior.
- Verify cancel late-result behavior.
- Verify leaving frontend is not required for task completion.

### Phase 8: Frontend Shell And API Wiring

Gate:

- Home page supports prompt, attachments, thinking toggle, enabled model selector, and recent projects.
- Projects page supports grid, pagination, rename, delete, batch delete, undo.
- Canvas page shell supports project title, conversation panel, and task state display.
- No marketing landing page is introduced.

Unified verification:

- Run browser smoke checks for primary navigation.
- Verify loading, empty, error, and basic task states.

### Phase 9: Canvas Workspace Interactions

Gate:

- Canvas renders persisted elements.
- Zoom, pan, fit-to-content, select, move, resize, delete, copy work.
- Generated asset list, layer/history panel, minimap, preview, download, background color, and put-back work.
- Selected element can become a prompt reference.

Unified verification:

- Run browser checks for all canvas operations.
- Verify element deletion preserves generated asset.
- Verify text/control layout at desktop width >= 1280px.

### Phase 10: End-To-End QA And Hardening

Gate:

- Final MVP acceptance from `docs/specs/prd.md` passes.
- Automated checks pass where scripts exist.
- Real model smoke tests pass or are explicitly skipped because `.env` lacks a key.
- Security checks pass: no client-exposed API key, no secret logs, RLS isolation verified.
- Development records are current.

Unified verification:

- Run lint/typecheck/build/tests.
- Run manual browser QA for all core user journeys.
- Record remaining known risks.

## 5. Required Phase Execution File Template

Create this only when starting a major phase:

```md
# Phase N: Phase Name

## Current Context

- Previous phase result:
- Current codebase state:
- Specs read:

## Small Steps For This Phase

- [ ] Step 1
- [ ] Step 2
- [ ] Step 3

## Unified Phase Verification

Commands/checks to run after all small steps are complete:

- 

## Progress Updates Required

- Start entry in `progress.md`
- Decision entries in `decisions.md` if needed
- Final verification entry in `verification-log.md`
```

## 6. Required Progress Entry Template

```md
### YYYY-MM-DD — Phase N — Short title

Status: in_progress | blocked | verification_pending | done

Files changed:

- `path/to/file`

What changed:

- Concrete change 1.
- Concrete change 2.

Verification:

- Command or manual check: result.

Remaining risk:

- Risk or `None`.

Next action:

- Concrete next step.
```

## 7. Required Verification Entry Template

```md
## YYYY-MM-DD — Phase N Verification

Status: passed | failed | partial | skipped

Commands / checks:

- `command`
  - Result:
  - Notes:

Manual checks:

- Check:
  - Result:

Remaining risk:

- Risk or `None`.
```
