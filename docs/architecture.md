# Gramika — Architecture

## Overview

Gramika is a TypeScript monorepo for a multilingual writing assistant, with Russian and English text correction.

The application consists of a React frontend, a Fastify backend, and shared packages.

This document describes the architecture implemented in the repository. Source code, schemas, and tests take precedence if documentation becomes outdated.

## Repository Structure

- `apps/web/` — React frontend.
- `apps/server/` — Fastify backend.
- `packages/contracts/` — Shared Zod schemas and API types.
- `packages/text-diff/` — Text comparison implementation.
- `docs/` — Technical and product documentation.

The repository uses npm workspaces and a root `package-lock.json`.

## Frontend

Stack:

- React 19
- Vite 8
- TypeScript
- Tailwind CSS and local CSS
- TanStack Query
- Better Auth client
- Vitest and React Testing Library

Important locations:

- `apps/web/src/App.tsx` — Application shell and authentication boundary.
- `apps/web/src/pages/` — Application screens.
- `apps/web/src/components/` — Feature and shared UI components.
- `apps/web/src/hooks/` — Feature logic and reusable React hooks.
- `apps/web/src/api/` — Backend API clients.
- `apps/web/src/i18n/` — English, French, and Russian localization.
- `apps/web/tests/` — Unit and behavioral tests.

The frontend handles editing, text selection, result presentation, local text diffing, and browser speech synthesis.

Reuse existing components and design tokens. See `docs/DESIGN.md`.

## Backend

Stack:

- Node.js
- Fastify
- TypeScript
- Better Auth
- SQLite with Drizzle ORM
- Zod
- Undici

Important locations:

- `apps/server/src/app.ts` — Fastify application composition and route registration.
- `apps/server/src/app-resources.ts` — Runtime resources and lifecycle.
- `apps/server/src/routes/` — HTTP endpoints.
- `apps/server/src/correction/` — Grammar correction logic and prompts.
- `apps/server/src/explanation/` — AI-powered explanations.
- `apps/server/src/openrouter/` — OpenRouter transport.
- `apps/server/src/dictionary/` — Dictionary integration.
- `apps/server/src/translation/` — Translation integration.
- `apps/server/src/database/` — SQLite schema, migrations, and repositories.
- `apps/server/src/auth.ts` — Authentication and session handling.
- `apps/server/test/` — Backend tests.

Keep API validation, business logic, persistence, and external transports separated according to existing patterns.

## Authentication

Authentication is implemented using Better Auth.

Supported authentication methods:

- Google OAuth
- Email and password

Sessions are managed by Better Auth. Protected API routes use authenticated user identity, and persisted user data must remain isolated between accounts.

See `docs/container.md` for deployment settings. `apps/server/src/admin/` holds the server-side password reset and database backup commands.

## Persistence

SQLite is the current database engine, accessed through Drizzle ORM and repository modules.

Database migrations are versioned and must not be rewritten or deleted.

Persisted data includes corrections, model requests, application settings, history, and authentication records.

Any change affecting stored user data requires careful migration and regression testing.

## AI Correction

OpenRouter is accessed exclusively through the backend.

Correction requests are validated using shared contracts. The correction service handles provider communication, result validation, persistence, and error handling.

Corrections and new explanations share a per-user request allowance, defined in `apps/server/src/rate-limit/`. Counts are held in memory and reset when the server restarts, which is enough for a single family-sized deployment.

Model identifiers and the application default are defined in:

`packages/contracts/src/models.ts`

Strict correction should preserve meaning and minimize changes. The manually selected text language is independent of the interface locale. The correction and explanation services select versioned prompts for the text language, and the correction cache matches it explicitly.

The browser saves a workspace for each correction language under the signed-in account's local workspace identity. Switching languages restores that workspace's draft, mode, results, and selected result. Opening a correction from History updates the workspace for its saved language.

Correction history is not included as context in new correction requests.

The manual model benchmark is a separate, human-operated workflow. See `docs/benchmark.md`.

## Personal Mistake Analysis

The taxonomy registry in `apps/server/src/insights/taxonomy/` defines versioned English and Russian mistake hierarchies. The service in `apps/server/src/insights/analysis/` classifies approved Strict text pairs and validates exact UTF-16 anchors. The Fastify resource lifecycle owns its optional scheduler and separate OpenRouter transport. SQLite stores settings, representative selection, reusable exact-pair results, mistakes and the provider spending ledger. Corrections can add a small discovery marker; processing and backfill run independently of correction requests.

The internal Insights repositories share the eligibility rules for processing and reading observations. Personal analysis requires user opt-in. The server worker also requires explicit model and budget configuration. See the [taxonomy guide](personal-mistake-analysis/taxonomy-guide.md), [engine handoff](personal-mistake-analysis/02-analysis-engine.md#10-engine-handoff) and [processing handoff](personal-mistake-analysis/03-persistence-and-processing.md#10-handoff-to-phase-4).

Authenticated Insights routes serve live analytics, source exploration, settings, and processing status using shared contracts. Weekly reports use the same statistical definitions and persist immutable SQLite snapshots. Feedback is stored separately from dismissals. Analytics and report generation consist of local reads and computation. See the [Phase 4 API and handoff](personal-mistake-analysis/phase-4-handoff.md).

## Text Comparison

The text-diff implementation is a separate shared package:

`packages/text-diff/`

The frontend uses this package to display differences between original and corrected text.

Preserve established diff behavior and regression tests unless changes are explicitly requested.

## Dictionary

The backend integrates with a Wiktionary-derived dictionary service.

The dictionary supports Russian word lookup, morphological resolution, and detailed entries.

Integration code is located in `apps/server/src/dictionary/`.

See `docs/dictionary-api.md` for the external API contract.

## Translation

Translation is handled by the backend through an HTTP service integration currently configured using `LIBRETRANSLATE_URL`.

The frontend uses its existing translation API and hooks. Its screens are hidden by `TRANSLATION_ENABLED` in `apps/web/src/lib/features.ts` while the translation server is shut down.

Do not assume a different translation provider without an explicit implementation change.

## Speech

Text-to-speech functionality uses browser speech synthesis.

Frontend code is located in:

- `apps/web/src/lib/browser-speech.ts`
- `apps/web/src/hooks/use-speech-synthesis.tsx`

Speech availability and voices depend on the user's browser and operating system.

## Testing

Available commands from the repository root:

```bash
npm test -w apps/web
npm test -w apps/server
npm run lint -w apps/web
npm run lint -w apps/server
npm run build -w apps/web
npm run build:ts -w apps/server
```

Automated tests must mock paid model calls and other external services when appropriate.

Manual benchmarks must never be launched automatically.

## Deployment

The application supports containerized deployment.

Consult:

- `docs/container.md`

Do not deploy, change production configuration, or modify live databases without explicit approval.
