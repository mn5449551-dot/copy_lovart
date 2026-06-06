# Lovart Documentation

This directory is organized by document purpose.

## Structure

```text
docs/
├─ specs/
│  ├─ README.md
│  ├─ spec-map.md
│  ├─ prd.md
│  ├─ design.md
│  ├─ tech-design.md
│  ├─ agent-design.md
│  └─ models-api.md
└─ development/
   ├─ README.md
   ├─ backend-first-plan.md
   ├─ progress.md
   ├─ decisions.md
   ├─ verification-log.md
   └─ phases/
      └─ README.md
```

## How To Read

1. Start with `../AGENTS.md` for agent working rules.
2. Read `specs/spec-map.md` to understand document responsibilities.
3. Read `specs/prd.md` for product behavior and acceptance.
4. Read `specs/design.md` for visual system, canvas shell, component styling, and UI states.
5. Read `specs/tech-design.md` for architecture, DB, API, and deployment.
6. Read `specs/agent-design.md` for text Agent behavior.
7. Read `specs/models-api.md` for LaoZhang model/provider details.
8. Use `development/` only for execution planning, progress, decisions, and verification records.

## Boundary

- `specs/` answers what to build and how the system should work.
- `development/` records how implementation is being executed and verified.
- `../页面截图/` contains UI visual references and should not be moved.
