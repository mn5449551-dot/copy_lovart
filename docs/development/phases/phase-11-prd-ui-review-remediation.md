# Phase 11: PRD/UI Review Remediation

Status: done — recorded retroactively. This was a remediation round implemented directly (not pre-planned with a phase file); this file is backfilled for phase-numbering continuity. Full detail and verification are in `docs/development/progress.md` (Phase 11 entry).

## Current Context

- Previous phase result: Phase 10 passed (end-to-end QA + hardening). Runnable Next.js/Supabase MVP with backend APIs, text Agent, image Provider, generation lifecycle, frontend shell, and canvas interactions.
- Trigger: user-requested review of PRD feature coverage and UI fidelity against `页面截图/`, then fix confirmed gaps. Each gap was confirmed from four angles (PRD text, reference screenshots, code trace, live runtime render + Playwright DOM probe) before changing code.
- Specs read: `docs/specs/prd.md` (home/canvas/projects pages, states), reference screenshots in `页面截图/`.

## Small Steps For This Phase

- [x] Step 1: Add additive read-only `GET /api/conversations/[id]/tasks` (repository method + service + route + client) so the conversation can map assistant messages to their generation task/result asset. No schema or existing-contract change.
- [x] Step 2: Rebuild Home to the reference screenshot — remove the left rail and leftover preview panel; centered brand + single input with one-row toolbar; recent-projects bottom strip with 查看全部, attachment thumbs, per-card rename/delete + 5s undo.
- [x] Step 3: Canvas conversation header — history dropdown + search (∨), collapse/expand (→|), in-input thinking toggle with "新建对话?" + draft-protection confirms, named reference tags, @ mention picker, attachment thumbs, hexagon model popover, in-chat generation rendering (generating/elapsed/cancel, failed/retry, success image + model badge + download), send disabled during project lock.
- [x] Step 4: Canvas workspace polish — full empty hint, background presets + invalid-hex error blocking apply, Layers split into 图层 + 历史记录, zoom % menu (50/100/200/适应内容), minimap viewport rectangle, preview zoom/download; removed debug buttons.
- [x] Step 5: Projects — delete confirm dialog (single + batch) + 5s auto-expiring undo toast.
- [x] Step 6: Shared UI — `ModelSelect`, `ThinkingToggle`, `AttachmentThumbs`, `ConfirmDialog` in `lovart-ui.tsx`.

## Unified Phase Verification

- `pnpm typecheck` / `pnpm lint` / `pnpm build`: exit 0.
- `pnpm test`: 74 passed, 2 skipped.
- Playwright (real browser, anonymous session): home layout, canvas controls, projects delete-confirm + undo, P2 panels confirmed.

## Records

- Progress entry in `progress.md` (Phase 11).
- Remaining risk recorded: real paid image generation not triggered from the browser.
