# Phase 7: Generation Task Lifecycle

## Current Context

- Previous phase result: Phase 6 passed for simulated provider verification. Real image generation smoke exists but is explicit opt-in because it may incur provider cost.
- Current codebase state: Project/conversation/message skeleton APIs exist; text Agents and image Provider exist as separate server-side modules; generation task table and active-task DB constraint already exist.
- Specs read: `docs/specs/tech-design.md` §4.4, §4.6, §5.2-§5.7; `docs/specs/agent-design.md` §3.4 message lifecycle; `docs/specs/models-api.md` provider output and error behavior.

## Small Steps For This Phase

- [x] Step 1: Extend row/repository types for generation tasks, attachment rows, assistant message updates, task CAS updates, and project cover updates.
- [x] Step 2: Write failing service tests for text/clarify message flow: user + assistant messages, optional thinking content, no generation task.
- [x] Step 3: Implement text/clarify orchestration using injectable text Agent runner.
- [x] Step 4: Write failing service tests for drawing flow: user message, assistant placeholder, locked task snapshot, one active task per project, and immediate response.
- [x] Step 5: Implement task creation and active-task conflict handling.
- [x] Step 6: Write failing tests for task polling, cancel, retry from original snapshot, and terminal state transitions.
- [x] Step 7: Implement task API services and routes: `GET /api/tasks/:id`, `POST /api/tasks/:id/cancel`, `POST /api/tasks/:id/retry`.
- [x] Step 8: Write failing tests for background execution success/failure/canceled-late-result behavior using injected image Provider and storage adapter.
- [x] Step 9: Implement local background execution path that creates generated asset + canvas element, updates task and assistant message, and ignores late canceled results.
- [x] Step 10: Run lint, typecheck, tests, build, route smoke, and update progress/verification records.

## Unified Phase Verification

Commands/checks to run after all small steps are complete:

- `pnpm test`
- `pnpm lint`
- `pnpm typecheck`
- `pnpm build`
- Route smoke for text, clarify, drawing-task creation, polling, cancel, retry, and terminal states using injected/simulated providers.
- Real image generation smoke remains explicit opt-in.

## Progress Updates Required

- Add a Phase 7 progress entry in `docs/development/progress.md`.
- Record task lifecycle decisions in `docs/development/decisions.md`.
- Add final verification results in `docs/development/verification-log.md`.
