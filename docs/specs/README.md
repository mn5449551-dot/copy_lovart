# Specs

This folder contains source-of-truth product and technical specifications.

## Files

| File | Purpose |
|---|---|
| `spec-map.md` | Documentation map, ownership boundaries, reading order, and cross-document flows |
| `prd.md` | Product requirements, user journeys, page behavior, states, errors, MVP acceptance |
| `design.md` | Visual design system, canvas shell, component styling, and UI state appearance |
| `tech-design.md` | Architecture, DB schema, RLS, API design, generation tasks, deployment |
| `agent-design.md` | Text Agent responsibilities, routing, prompts, schemas, fallback behavior |
| `models-api.md` | LaoZhang API, model list, Provider routing, parameter rules, errors, integration checklist |

## Conflict Order

1. `prd.md` for user-visible behavior.
2. `design.md` for visual system, layout, component styling, and UI state appearance.
3. `tech-design.md` for architecture, persistence, APIs, and background execution.
4. `agent-design.md` for text Agent behavior and schemas.
5. `models-api.md` for provider/model behavior and integration risks.

If a conflict affects implementation, update or flag the relevant spec before coding.
