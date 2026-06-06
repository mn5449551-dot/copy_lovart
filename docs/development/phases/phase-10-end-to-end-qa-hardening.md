# Phase 10: End-To-End QA And Hardening

## Current Context

- Previous phase result: Phase 9 passed. The canvas route now renders a client-only react-konva workspace with persisted images, canvas transforms, asset panels, preview, download, delete, copy, and put-back behavior.
- Current codebase state: The app has a runnable Next.js/Supabase MVP with backend APIs, text Agent wrappers, image Provider integration, generation task lifecycle, frontend shell, and canvas interactions. Remaining risks are mostly product contract gaps and final security/end-to-end QA.
- Specs read: `docs/specs/prd.md` MVP acceptance, project title/cover rules, attachment/reference behavior, and canvas/project page requirements; `docs/specs/tech-design.md` §3 data model, §4.6 send/generation flow, §5 canvas behavior, and §7 security; `docs/specs/agent-design.md` Title Agent behavior; Supabase current RLS and insert docs were checked for this phase.

## Small Steps For This Phase

- [x] Step 1: Add failing backend tests for message send hardening: persist `attachments` rows after a user message, reject invalid attachment paths, and reject reference element ids outside the current owner/project.
- [x] Step 2: Implement repository attachment methods plus message-turn attachment/reference validation in in-memory and Supabase repositories.
- [x] Step 3: Add failing backend tests for title derivation: homepage first message updates an untouched `Untitled` project title, manual rename wins, first conversation remains untitled, and later conversations can be titled from their first effective user message.
- [x] Step 4: Implement title derivation through the existing Title Agent runner with CAS-style repository methods where needed.
- [x] Step 5: Add failing frontend/browser checks for final MVP gaps that can be verified without provider cost: project cover thumbnails from latest generated asset, project-page multi-select behavior, keyboard focus/delete/copy on canvas, and leaving/returning while a task is active.
- [x] Step 6: Implement frontend and API hardening found by those checks, keeping the production UI desktop-first and non-marketing.
- [x] Step 7: Run security verification: no provider keys or service-role keys in client/public code, `.env` stays ignored, Supabase anonymous/RLS ownership smoke still passes, and private Storage behavior still passes.
- [x] Step 8: Run unified verification: tests, lint, typecheck, build, backend smoke, frontend smoke, canvas smoke, and explicit real-model smoke decisions.
- [x] Step 9: Update progress, decisions if needed, verification log, and final known-risk notes.

## Unified Phase Verification

Commands/checks to run after all small steps are complete:

- `pnpm test`
- `pnpm lint`
- `pnpm typecheck`
- `pnpm build`
- HTTP backend smoke against a local dev server.
- Browser smoke for Home, Projects, Canvas, canvas interactions, and final MVP flows.
- Security grep for client-exposed secrets and accidental sensitive logging.
- Supabase anonymous auth, RLS owner isolation, and private Storage checks through existing smoke scripts.
- Real text-model smoke when `LAOZHANG_API_KEY` is configured.
- Real image-provider smoke only if intentionally enabled because it may incur provider cost.

## Progress Updates Required

- Start entry in `progress.md`.
- Decision entries in `decisions.md` for non-trivial hardening choices.
- Final verification entry in `verification-log.md`.
