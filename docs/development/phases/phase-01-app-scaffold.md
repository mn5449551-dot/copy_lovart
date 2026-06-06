# Phase 1: App Scaffold

## Current Context

- Previous phase result: Phase 0 documentation foundation exists. `AGENTS.md` is the repository guide, specs live under `docs/specs/`, and development records live under `docs/development/`.
- Current codebase state: spec-only repository with no `package.json`, no app source, no build/lint/test scripts, and existing docs plus `页面截图/` visual references.
- Supabase state: cloud project `copy_lovart` exists with project ref `your-supabase-project-ref` in `us-west-1`; schema has not been created yet.
- Specs read: `AGENTS.md`, `docs/README.md`, `docs/development/backend-first-plan.md`, `docs/development/progress.md`, `docs/specs/tech-design.md`.

## Small Steps For This Phase

- [x] Step 1: Create the Next.js App Router project files in the existing repository without moving docs or `页面截图/`.
- [x] Step 2: Add the selected dependencies from `docs/specs/tech-design.md`: React, Next.js, TypeScript, Tailwind CSS, Supabase SSR/JS, Zustand, TanStack Query, react-konva, Vercel AI SDK, OpenAI-compatible AI SDK provider, Zod, and lucide icons.
- [x] Step 3: Add Supabase client/server helpers and proxy suitable for cookie-based anonymous auth.
- [x] Step 4: Replace any starter login surface with the Lovart app entry surface and ensure no password login page is exposed.
- [x] Step 5: Add `.env.example` with required variable names and ensure `.gitignore` ignores `.env` and `.env.*`.
- [x] Step 6: Install dependencies with pnpm and record the actual `package.json` scripts in `docs/development/progress.md`.
- [x] Step 7: Run available Phase 1 verification: dependency install, lint, build, and local dev smoke where possible.

## Unified Phase Verification

Commands/checks to run after all small steps are complete:

- `pnpm install`
- `pnpm lint`
- `pnpm build`
- Start `pnpm dev` and request the local app entry page.
- Confirm `package.json` scripts are recorded in `docs/development/progress.md`.
- Confirm docs and `页面截图/` are still present.
- Confirm no login/password MVP entry surface is exposed.

## Progress Updates Required

- Start entry in `docs/development/progress.md`.
- Decision entries in `docs/development/decisions.md` if the scaffold differs from the recommended starter.
- Final verification entry in `docs/development/verification-log.md`.
