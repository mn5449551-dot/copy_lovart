# Phase 5: Text Agent Backend

## Current Context

- Previous phase result: Phase 4 passed. Upload signing, generated asset APIs, and canvas element lifecycle APIs are implemented and smoke-tested with a real anonymous browser session.
- Current codebase state: Backend API service/handler/repository patterns are established. Message creation still returns skeleton results and does not yet call text or image models.
- Specs read: `docs/specs/agent-design.md` full text Agent responsibilities, schemas, prompts, context rules, and fallbacks; `docs/specs/models-api.md` text model notes; `docs/specs/tech-design.md` text LLM stack guardrails.

## Small Steps For This Phase

- [x] Step 1: Add server-only Agent type definitions and Zod schemas for Intent, Thinking, Image Prompt, Title, and Result outputs.
- [x] Step 2: Write failing tests for schema validation, JSON extraction, and deterministic fallback behavior.
- [x] Step 3: Implement shared Agent parsing/fallback helpers without network calls.
- [x] Step 4: Write failing tests for Intent Agent keyword fallback and explicit `drawing` / `text` / `clarify` routing.
- [x] Step 5: Implement Intent Agent wrapper with injectable text model runner and fallback.
- [x] Step 6: Write failing tests for Thinking, Chat, Image Prompt, Title, and Result Agent wrappers.
- [x] Step 7: Implement remaining Agent wrappers and prompt builders using server-only modules.
- [x] Step 8: Add Vercel AI SDK text model adapter using `TEXT_MODEL` / `LAOZHANG_API_KEY` / base URL from server env only.
- [x] Step 9: Run unit tests and a real text-model smoke only if the required key exists.
- [x] Step 10: Run lint, typecheck, build, and update progress/verification records.

## Unified Phase Verification

Commands/checks to run after all small steps are complete:

- `pnpm test`
- `pnpm lint`
- `pnpm typecheck`
- `pnpm build`
- Text Agent unit tests for schemas and fallback behavior.
- Real text-model smoke test only when `LAOZHANG_API_KEY` exists; otherwise record as skipped.
- Confirm text model configuration is server-only and not exposed to the frontend model selector.

## Progress Updates Required

- Add a Phase 5 progress entry in `docs/development/progress.md`.
- Record non-trivial Agent/provider decisions in `docs/development/decisions.md`.
- Add final verification results in `docs/development/verification-log.md`.
