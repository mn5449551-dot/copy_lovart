# Phase 9: Canvas Workspace Interactions

## Current Context

- Previous phase result: Phase 8 passed. Home, Projects, and Canvas shell routes load real API data and display basic task state.
- Current codebase state: `/projects/[projectId]` renders persisted canvas elements as simple placeholders. It does not yet use react-konva, signed image downloads, element transforms, panels, minimap, preview, download, copy, delete, or put-back.
- Specs read: `docs/specs/prd.md` canvas page interaction logic and MVP canvas acceptance; `docs/specs/tech-design.md` §5.1 infinite canvas math and local-state rules.

## Small Steps For This Phase

- [x] Step 1: Add failing tests for frontend canvas API calls: asset download, list assets, create element from asset, patch element geometry, delete element.
- [x] Step 2: Add failing tests for canvas math: fit-to-content, zoom-at-point, bounds, and resize normalization.
- [x] Step 3: Implement frontend API additions and canvas math helpers.
- [x] Step 4: Replace placeholder canvas with a react-konva workspace that renders persisted image elements from signed URLs and supports select, zoom, pan, fit, drag, resize, delete, and copy.
- [x] Step 5: Add selected-element reference tag wiring into the prompt input and enforce reference ids in message submission.
- [x] Step 6: Add left-bottom toolbar for background color, layers/history, generated file list, minimap, zoom menu, preview, download, and put-back.
- [x] Step 7: Add browser canvas smoke covering render, zoom, pan, select, move, resize, delete, copy, asset preservation, put-back, background color, minimap/panels, preview, download, and reference tag.
- [x] Step 8: Run lint, typecheck, tests, build, browser smoke, and update progress/verification records.

## Unified Phase Verification

Commands/checks to run after all small steps are complete:

- `pnpm test`
- `pnpm lint`
- `pnpm typecheck`
- `pnpm build`
- Browser smoke against local dev server for canvas operations at desktop width >= 1280px.

## Progress Updates Required

- Update `docs/development/progress.md` current phase and Phase 9 entry.
- Record canvas implementation decisions in `docs/development/decisions.md` if needed.
- Add final Phase 9 verification results in `docs/development/verification-log.md`.
