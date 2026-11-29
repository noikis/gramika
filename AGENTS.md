# Gramika — Agent Instructions

## Project

Gramika is a TypeScript monorepo containing a React frontend, Fastify backend, and shared packages.

The source code and tests are the source of truth for implemented behavior.

## Repository

- `apps/web/` — React, Vite, TypeScript, Tailwind CSS, TanStack Query.
- `apps/server/` — Fastify, Better Auth, SQLite, Drizzle ORM, external services.
- `packages/contracts/` — Shared Zod schemas and API contracts.
- `packages/text-diff/` — Text comparison logic.
- `docs/architecture.md` — Architecture and codebase structure.
- `docs/DESIGN.md` — UI components, design tokens, and visual conventions.

Read only documentation relevant to the current task.

## Development Principles

- Prefer simple, maintainable solutions.
- Follow existing patterns before introducing new ones.
- Reuse existing components, utilities, and dependencies.
- Avoid unnecessary abstractions, dependencies, and speculative future-proofing.
- Keep changes focused; do not refactor unrelated code.
- Preserve existing behavior unless explicitly requested otherwise.
- Keep frontend and backend contracts consistent.
- Follow existing TypeScript, ESLint, and Prettier conventions.
- Prefer stable dependencies over prerelease versions.
- Write self-explanatory code; comment why, not what.

## Application Constraints

- Preserve correction accuracy, meaning, and minimal edits in Strict mode.
- Do not change AI prompts or model behavior without an explicit requirement.
- Keep OpenRouter integration and credentials server-side.
- Never expose provider reasoning, credentials, or private user data.
- Preserve authentication, user-data isolation, and authorization boundaries.
- Never rewrite existing database migrations.
- Protect stored user data during database changes.
- Preserve text-diff behavior unless explicitly changing it.
- Maintain responsive layouts, accessibility, and RU/EN/FR localization.
- Follow the existing UI design system.

## Google Stitch

- Use Google Stitch only when explicitly requested. Follow `docs/DESIGN.md` and use `.stitch/DESIGN.md` as the Stitch design brief.
- Present proposed designs for approval before implementing them.
- Reuse Gramika's existing React, Tailwind CSS, and shadcn/ui components in `apps/web/src/components/ui/`.
- Preserve application functionality, architecture, accessibility, and RU/EN/FR localization.

## SQLite database and migration policy

Gramika uses SQLite. Database design and migrations must account for SQLite's capabilities and limitations.

- Prefer simple, additive, non-destructive schema migrations.
- Prefer supported `ALTER TABLE` operations over table reconstruction.
- Enforce evolving business and domain constraints through TypeScript and Zod rather than SQL CHECK constraints.
- Do not hardcode supported languages, model identifiers, correction modes, or other evolving enumerations in database constraints.
- Preserve essential database integrity constraints, including primary keys, foreign keys, uniqueness, and nullability.
- Treat table reconstruction as a last resort and justify its necessity.
- Preserve existing data, relationships, indexes, and migration history.
- Keep Drizzle schemas, SQL migrations, snapshots, and migration journals synchronized.
- Test migrations against both fresh and populated databases.
- Never modify previously applied migrations.
- Never disable foreign key enforcement without restoring it and verifying referential integrity.

Avoid unnecessary database migrations when introducing new application-level functionality.

## External API and Cost Restrictions

### OpenRouter — Strictly Prohibited for Agents

Agents must NEVER initiate live OpenRouter API requests.

This includes:

- Direct HTTP requests to OpenRouter endpoints.
- Executing scripts that make real OpenRouter requests.
- Running manual benchmarks, evaluations, or model comparisons.
- Triggering application functionality that sends real OpenRouter requests.
- Running integration tests against live AI providers.
- Using another tool, subagent, or service to make these requests indirectly.

These restrictions apply even when API credentials are available.

Always use mocked transports, fixtures, and synthetic test data when testing AI-related functionality.

Do not run commands that could trigger paid requests unless their external calls are reliably mocked or disabled.

The human user performs live model testing and manual benchmarks independently. Agents must not execute these operations.

### Playwright and Browser Automation — Permission Required

Always request explicit user permission BEFORE invoking:

- Playwright MCP tools.
- Playwright browser automation.
- Other browser automation or browser-control tools.

State briefly what will be tested and which tools will be used.

Do not treat previously granted permission for an unrelated browser task as authorization.

Browser interactions must not trigger live paid AI requests.

### Expensive Skills and Agent Operations — Permission Required

Do not automatically invoke potentially expensive or token-intensive operations, including:

- Specialized skills involving extensive multi-step workflows.
- Subagents or parallel agent execution.
- Independent AI code reviews or audits.
- Multiple model consultations or agent orchestration.
- Large-scale repository analysis unrelated to the requested scope.
- External AI-powered generation or analysis services.

Before using one, explain:

1. What operation or skill would be used.
2. Why it is necessary.
3. Whether it may incur monetary costs or significant token usage.

Wait for explicit approval.

Installed skills are optional capabilities, not mandatory workflows.

Prefer direct code inspection, focused edits, and ordinary local verification.

Do not request approval for routine code reading, file editing, or safe local tests.

## Testing

Run relevant existing checks after making changes:

- Web tests: `npm test -w apps/web`
- Server tests: `npm test -w apps/server`
- Web lint: `npm run lint -w apps/web`
- Server lint: `npm run lint -w apps/server`
- Web build: `npm run build -w apps/web`
- Server build: `npm run build:ts -w apps/server`

Add or update focused tests when behavior changes.

Use mocks for paid APIs and external services.

Never run manual model benchmarks or live paid API tests.

Report failed or unexecuted checks accurately.

Avoid unnecessarily repeating expensive checks when existing results remain valid for unchanged code.

## Workflow

- Small tasks: investigate, implement, and verify directly.
- Complex tasks: present a concise plan before implementation.
- Break large changes into independently verifiable parts.
- Do not generate formal specifications, review reports, or workflow artifacts by default.
- Do not launch additional review agents unless explicitly authorized.
- Preserve unrelated working-tree changes.
- Do not commit, merge, push, deploy, or perform destructive operations without authorization.

## Documentation and Planning

- Code and tests define implemented behavior.
- `docs/TODO.md` tracks concrete pending tasks.
- `docs/plans/` contains optional detailed plans and feature specifications.
- Plans and ideas are not implementation instructions unless explicitly selected.
- Do not automatically select or implement the next task.
- Do not maintain a duplicate feature inventory or development history.
- Update documentation only when existing documentation becomes inaccurate or when requested.
- Record significant architectural decisions when their rationale would otherwise be lost.

## Communication

- Be concise and technical.
- Ask questions only when a decision materially affects implementation.
- Request permission before expensive operations, as defined above.
- After changes, summarize what changed, checks performed, and remaining issues.
- Do not add AI attribution to commits or pull requests.
