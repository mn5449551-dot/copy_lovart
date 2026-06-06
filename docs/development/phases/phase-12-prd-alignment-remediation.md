# Phase 12: PRD Alignment Remediation (round 2)

Status: done — recorded retroactively. Remediation round implemented directly; plan file backfilled for continuity. Full detail and verification in `docs/development/progress.md` (Phase 12 entry).

## Current Context

- Previous phase result: Phase 11 passed (PRD/UI review remediation).
- Trigger: a second-pass PRD-vs-code gap audit (four parallel area audits: home, canvas, projects, backend/global rules), then fix confirmed gaps. The most impactful gaps were backend "wiring" that unit tests using injected fakes had not exercised.
- Specs read: `docs/specs/prd.md` (global rules, error口径, MVP acceptance), `agent-design.md` (Result Agent §10, fallbacks), `models-api.md` (§5.3 reference passing, §7.1 errors, referenceImageLimit).

## Small Steps For This Phase

- [x] Step 1: Resolve reference images (attachments + referenced element assets) to signed URLs, clip to model `referenceImageLimit`, and pass to the image generator (was hardcoded `referenceImages: []`).
- [x] Step 2: Implement GPT `/images/edits` multipart (fetch each reference signed URL to a Blob, `form.append("image", blob)`); failed reference download → `attachment_invalid`.
- [x] Step 3: Wire the Result Agent — compose the success message from `runResultAgent` (说明 + 可继续修改方向); thread `textRunner` through route-context → scheduler → background service.
- [x] Step 4: Differentiated failure copy via `generation-error-text.ts` (限流/超时/模型不可用/内容审核/附件失效); `mapProviderError` detects content moderation from the response body.
- [x] Step 5: referenceImageLimit notice in the success message; canvas pre-send hint counts attachments + references.
- [x] Step 6: `touchProject` repository method; bump project time on send / AI-text-reply / generation-failure; element create/update/delete switched from empty-patch to `touchProject`.
- [x] Step 7: Map DB unique-violation (23505) on task create to the contractual `task_in_progress` 409.
- [x] Step 8: Frontend — remove the PRD-excluded "项目" rail entry (reorder 新建项目 → 首页); undo/load-failure retry preserve loaded pages; canvas fit-to-content on open without spurious auto-select; stale failed placeholder no longer lingers; native selection size + on-canvas size badge; failure shows mapped copy; background HSV picker (gradient + hue strip); home/projects copy + bracket + date-year + cover onError fixes.

## Unified Phase Verification

- `pnpm lint` / `pnpm typecheck` / `pnpm build`: exit 0.
- `pnpm test`: 90 passed, 2 skipped (added: reference resolution/clip/ignored-notice, Result Agent, error mapping, multipart edits, attachment_invalid, duplicate-name download suffix).

## Records

- Progress entry in `progress.md` (Phase 12); decisions in `decisions.md`; doc syncs in `tech-design.md` (attachment metadata + selected_model localStorage).
