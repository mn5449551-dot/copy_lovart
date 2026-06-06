# Development Records

This folder tracks implementation execution for the Lovart project. It is not a product spec. Product behavior stays in `docs/specs/prd.md`; architecture stays in `docs/specs/tech-design.md`; Agent and model details stay in `docs/specs/agent-design.md` and `docs/specs/models-api.md`.

## Files

| File | Purpose |
|---|---|
| `backend-first-plan.md` | Full-project major phase plan and phase acceptance gates |
| `phases/` | Detailed small-step plans created only when a major phase starts |
| `progress.md` | Live progress ledger updated during development |
| `decisions.md` | Implementation decisions and rationale |
| `verification-log.md` | Validation results after each major step |

## Update Rules

- Start writing `progress.md` only when implementation begins, starting with Phase 1 app scaffold. Documentation cleanup and spec organization do not need progress entries unless explicitly requested.
- Update `progress.md` after every meaningful development step.
- Record every phase completion check in `verification-log.md`.
- Record non-trivial architectural or product implementation choices in `decisions.md`.
- Do not pre-write all small implementation steps for future phases. Create phase-specific small-step plans under `docs/development/phases/` when that phase starts.
- Run unified verification after all small steps in a major phase are complete.
- If a spec and implementation diverge, update or flag the spec before continuing.
- Do not record secrets, API keys, signed URLs, base64 image payloads, or private file paths.
