# Phase 6: Image Provider Backend

## Current Context

- Previous phase result: Phase 5 passed. Text Agent schemas, fallbacks, runners, AI SDK adapter, and real Intent Agent smoke are implemented.
- Current codebase state: Generation tasks are not wired yet. Image Provider work can be built and tested as a server-side pure provider layer before task lifecycle orchestration.
- Specs read: `docs/specs/models-api.md` image model list, model enablement rules, provider routing, parameter whitelist, output normalization, and error mapping.

## Small Steps For This Phase

- [x] Step 1: Add image model configuration with enabled/disabled flags and defaults.
- [x] Step 2: Write failing tests for model visibility/default model selection and disabled model rejection.
- [x] Step 3: Implement model config helpers.
- [x] Step 4: Write failing tests for provider request mapping per model, parameter whitelisting, and reference clipping.
- [x] Step 5: Implement provider request builders for LaoZhang Images API and Gemini native API.
- [x] Step 6: Write failing tests for URL/base64 output normalization and provider error mapping.
- [x] Step 7: Implement output normalization and stable error mapping.
- [x] Step 8: Add raw fetch provider wrapper with injectable fetch for simulated smoke tests.
- [x] Step 9: Add real image-provider smoke test gated behind an explicit env flag.
- [x] Step 10: Run lint, typecheck, tests, build, and update progress/verification records.

## Unified Phase Verification

Commands/checks to run after all small steps are complete:

- `pnpm test`
- `pnpm lint`
- `pnpm typecheck`
- `pnpm build`
- Simulated provider smoke with mocked fetch.
- Real image-provider smoke only with an explicit opt-in flag.
- Confirm disabled/unverified models are not returned by enabled model helpers.

## Progress Updates Required

- Add a Phase 6 progress entry in `docs/development/progress.md`.
- Record provider implementation decisions in `docs/development/decisions.md`.
- Add final verification results in `docs/development/verification-log.md`.
