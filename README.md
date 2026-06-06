# Lovart

Lovart is a desktop-first Web AI image and design agent built with Next.js App Router, Supabase, React, Tailwind CSS, TanStack Query, Zustand, react-konva, the Vercel AI SDK for text agents, and a custom image-provider integration.

Users describe a design need in natural language, optionally attach reference images, and Lovart creates or edits images on a shared project canvas.

## What Is Included

- Product workspace UI under `app/` and `components/`
- API, Supabase, agent, image-provider, and frontend helpers under `lib/`
- Supabase schema migrations under `supabase/`
- API, agent, frontend, image-provider, and smoke tests under `tests/`
- Product, design, architecture, agent, provider, phase, decision, and verification docs under `docs/`
- UI reference screenshots under `页面截图/`

The internal archive directory `docs/specs/archive/` is intentionally excluded from the public repository.

## Requirements

- Node.js compatible with Next.js 16
- pnpm 10
- A Supabase project for real persistence
- LaoZhang API credentials for real image generation

## Setup

```bash
pnpm install
cp .env.example .env
```

Fill `.env` with your own local credentials:

```bash
NEXT_PUBLIC_SUPABASE_URL=
NEXT_PUBLIC_SUPABASE_ANON_KEY=
SUPABASE_SERVICE_ROLE_KEY=
LAOZHANG_API_KEY=
LAOZHANG_BASE_URL=https://api.laozhang.ai/v1
LAOZHANG_GEMINI_BASE_URL=https://api.laozhang.ai/v1beta
TEXT_MODEL=gemini-3.5-flash
DEFAULT_IMAGE_MODEL=gpt-image-2-vip
```

Do not commit `.env`. The tracked `.env.example` file is intentionally empty of private credentials.

## Development

```bash
pnpm dev
pnpm lint
pnpm typecheck
pnpm test
pnpm build
```

Supabase migrations live in `supabase/migrations/`. Additional hardening SQL waiting for manual application is documented in `supabase/migrations-pending/`.

## Documentation

Start with:

1. `docs/README.md`
2. `docs/specs/spec-map.md`
3. `docs/specs/prd.md`
4. `docs/specs/design.md`
5. `docs/specs/tech-design.md`
6. `docs/specs/agent-design.md`
7. `docs/specs/models-api.md`
8. `docs/development/progress.md`
9. `docs/development/verification-log.md`

The phase files in `docs/development/phases/` show the implementation sequence and verification gates.

## Security Notes

- Provider keys must stay server-side.
- `.env` and `.env.*` are ignored.
- Public documentation uses placeholder project references and empty secret fields.
- Supabase RLS is part of the security model; ownership checks also exist in the service layer.
