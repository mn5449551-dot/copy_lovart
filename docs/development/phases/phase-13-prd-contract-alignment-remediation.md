# Phase 13: PRD/Contract Alignment Remediation (round 3)

Status: done — recorded retroactively. Remediation round implemented directly; plan file backfilled for continuity. Full detail and verification in `docs/development/progress.md` (Phase 13 entry).

## Current Context

- Previous phase result: Phase 12 passed (PRD alignment, round 2).
- Trigger: a third-pass agent-team audit (UI / backend-data / Agent-Provider) found remaining PRD & tech-design/agent-design contract gaps. User approved fixing all 7 code items + 2 doc syncs, and chose "change code to match docs" for the two trade-off items.
- Specs read: `prd.md`, `tech-design.md` (transactions, attachment metadata, selected_model), `agent-design.md` (placeholder-first ordering), `models-api.md` (§7.2 retry/timeout, storage path).

## Small Steps For This Phase

- [x] Step 1: Cancel-race compensation — if the final `running→succeeded` CAS loses to a cancel after asset + element were created, delete both (`deleteGeneratedAsset` added).
- [x] Step 2: History attachment thumbnails — `GET /api/conversations/[id]/attachments` (signed thumbnails grouped by message) + client + render in user bubbles.
- [x] Step 3: Agent input enrichment — recent-turn context for Intent/Thinking/Chat/Image-Prompt; reference-name summary + attachment count + model capability for Image Prompt Agent.
- [x] Step 4: Assistant placeholder created before agents run, then filled (matches agent-design ordering).
- [x] Step 5: Canvas panel "定位" = select + `centerOnElement` (图层/历史/文件列表); file-list locates on-canvas assets, previews deleted ones.
- [x] Step 6: Provider per-attempt `AbortController` timeout + retry once only on network failure or 5xx (models-api §7.2).
- [x] Step 7: from-message compensation — soft-delete the project if conversation/turn creation fails (no empty orphan project).
- [x] Step 8: Doc syncs — `tech-design.md` attachment-metadata MVP limitation + `selected_model` localStorage; `decisions.md` model-localStorage / compensation-not-transaction / placeholder-first.

## Unified Phase Verification

- `pnpm lint` / `pnpm typecheck` / `pnpm build`: exit 0.
- `pnpm test`: 94 passed, 2 skipped (added: cancel-after-create compensation, provider 4xx-no-retry / 5xx-retry / network-retry, attachment listing).

## Records

- Progress entry in `progress.md` (Phase 13); decisions in `decisions.md`.
