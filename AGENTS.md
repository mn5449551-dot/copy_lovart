# Lovart Agent Guide

Codex reads this file automatically. Treat it as the agent behavior guide and document navigator for this repository.

## Current State

Lovart is a desktop Web AI image/design agent. Users describe a design need in natural language, optionally attach reference images, and the app creates or edits images on a shared project canvas.

Implementation has started. This repository now contains:

- A runnable Next.js App Router application under `app/`.
- React UI and canvas components under `components/`.
- Service-layer API, Supabase, text Agent, image Provider, and frontend helper code under `lib/`.
- Supabase schema/security migrations under `supabase/migrations/`.
- API, Agent, image Provider, frontend, and smoke tests under `tests/`.
- pnpm package manager setup with `package.json` and `pnpm-lock.yaml`.

Current implementation status lives in `docs/development/progress.md`. As of 2026-06-05, it records Phase 16: Streaming Response and Visual System Alignment as `done`; the listed next action is to apply `supabase/migrations-pending/` against Supabase and verify, plus optional real image-provider smoke with explicit provider-cost approval. Per-phase plan files live in `docs/development/phases/` (phase-01 … phase-16).

Use the scripts actually present in `package.json`; do not invent build/lint/test commands. Current scripts:

- `pnpm dev`
- `pnpm build`
- `pnpm lint`
- `pnpm test`
- `pnpm typecheck`

## Documentation Map

Read `docs/README.md` first if you need the full directory overview.

| Need | Read |
|---|---|
| Document responsibilities and reading order | `docs/specs/spec-map.md` |
| Product behavior, user journeys, page states, MVP acceptance | `docs/specs/prd.md` |
| Visual design system, canvas shell, component styling, UI states | `docs/specs/design.md` |
| Architecture, DB, RLS, API, background tasks, deployment | `docs/specs/tech-design.md` |
| Text Agent routing, prompts, schemas, fallbacks | `docs/specs/agent-design.md` |
| LaoZhang API, image models, Provider params, errors, integration checklist | `docs/specs/models-api.md` |
| Development phase plan and gates | `docs/development/backend-first-plan.md` |
| Development progress | `docs/development/progress.md` |
| Development decisions | `docs/development/decisions.md` |
| Phase verification records | `docs/development/verification-log.md` |
| UI screenshots | `页面截图/` |

## Source Of Truth

When documents conflict, use this order:

1. `docs/specs/prd.md` for user-visible behavior.
2. `docs/specs/design.md` for visual system, layout, component styling, and UI state appearance.
3. `docs/specs/tech-design.md` for architecture, persistence, APIs, and background execution.
4. `docs/specs/agent-design.md` for text Agent behavior and schemas.
5. `docs/specs/models-api.md` for provider/model behavior and integration risks.

If a conflict affects implementation behavior, update or flag the relevant spec before coding further.

## Product Guardrails

Keep these high-level rules in mind; full details live in the specs.

- Build the actual Lovart workspace app, not a marketing landing page.
- Desktop-first; PRD minimum usable width is 1280px.
- A project owns one shared canvas.
- A project can contain multiple conversations; all conversations in the same project share that canvas.
- Attachments are message references only. They do not become canvas elements and cannot be `@`-mentioned.
- A successful image generation creates both a permanent `generated_asset` and a `canvas_element`.
- Deleting a canvas element does not delete the generated asset.
- "Put back on canvas" creates a new element from an existing asset.
- Only one pending/running generation task is allowed per project.
- Retry uses the original locked task snapshot.
- Leaving the page must not cancel an in-progress generation.
- Provider API keys must never be exposed to the browser.

## Stack Guardrails

Follow the stack selected in `docs/specs/tech-design.md`:

- Next.js App Router
- TypeScript
- Tailwind CSS
- React
- Zustand
- TanStack Query
- Supabase Postgres, Auth, and Storage
- react-konva
- LaoZhang API
- Vercel AI SDK only for text Agents
- Custom Provider for image generation

Do not introduce a different core stack without updating `docs/specs/tech-design.md` and recording the decision in `docs/development/decisions.md`.

## Development Workflow

Use a backend-first sequence. The major phase plan and gates live in `docs/development/backend-first-plan.md`.

Rules:

- Do not pre-write detailed small steps for future phases.
- At the start of a major phase, create that phase's small-step plan under `docs/development/phases/`.
- Generate small steps from the current codebase state, previous phase result, and current specs.
- Run unified verification only after all small steps in the current major phase are complete.
- Record phase verification in `docs/development/verification-log.md`.
- Implementation has started; keep `docs/development/progress.md` current after meaningful development changes, blockers, or verification.
- Record non-trivial implementation decisions in `docs/development/decisions.md`.

## Verification Rules

Before claiming a feature or phase is done:

- Run available lint/typecheck/build/test commands if they exist.
- For API work, test the relevant route contracts.
- For data-touching work, verify anonymous auth and RLS ownership behavior.
- For generation work, verify task terminal states: `succeeded`, `failed`, `canceled`.
- For retry/cancel work, verify retry uses the original snapshot and canceled late results are ignored.
- For frontend work, open the local app and inspect the real UI.
- For canvas work, verify zoom, pan, select, move, resize, delete, copy, and asset persistence.

If a verification cannot run because a required script, scaffold, or external dependency does not exist, say so clearly and record the limitation in the relevant development record.
If a verification cannot run because required environment variables, Supabase settings, browser state, or provider-cost approval are missing, say so clearly and record the limitation in the relevant development record.

## Security Rules

- Never expose provider keys in client code or `NEXT_PUBLIC_*`.
- Never log API keys, signed URLs, base64 image payloads, or full private file paths.
- Keep `.env` local; `.gitignore` must continue to ignore `.env` and `.env.*`.
- Use Supabase RLS as a second layer, not the only ownership check.

## Working Style

- Keep edits scoped.
- Prefer existing specs over assumptions.
- Prefer mature open-source scaffolds/libraries that match the selected stack.
- Update specs when implementation necessarily changes behavior.
- Do not rename or move `页面截图/` unless explicitly asked.
- Avoid broad refactors outside the current task or phase scope.
- If a provider capability is uncertain, hide/disable it until integration is proven.
