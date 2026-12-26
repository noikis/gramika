# Gramika

Gramika is a web application for writing assistance, with a focus on Russian grammar correction and language-learning tools. Version 1 is a personal app for family use.

It corrects Russian and English text, explains changes, keeps a history and looks up Russian words. Translation is hidden while its server is shut down; `apps/web/src/lib/features.ts` turns it back on.

## Tech Stack

- Frontend: React, Vite, TypeScript, Tailwind CSS
- Backend: Node.js, Fastify
- Database: SQLite, Drizzle ORM
- Authentication: Better Auth
- AI: OpenRouter
- Monorepo: npm workspaces

## Getting Started

Install dependencies:

```bash
npm ci
```

Create the environment configuration:

```bash
cp .env.example .env
```

Configure the required environment variables.

Start the backend:

```bash
npm run dev:server
```

Start the frontend in another terminal:

```bash
npm run dev:web
```

## Development

| Task         | Command                           |
| ------------ | --------------------------------- |
| Web tests    | `npm test -w apps/web`            |
| Server tests | `npm test -w apps/server`         |
| Web lint     | `npm run lint -w apps/web`        |
| Server lint  | `npm run lint -w apps/server`     |
| Web build    | `npm run build -w apps/web`       |
| Server build | `npm run build:ts -w apps/server` |

Automated testing must not make live paid AI requests. Model benchmarking is performed manually.

## Documentation

- [Architecture](docs/architecture.md)
- [Design system](docs/DESIGN.md)
- [Development tasks](docs/TODO.md)
- [Future plans](docs/plans/)
- [Manual benchmarking](docs/benchmark.md)
- [Deployment](docs/container.md)
- [Dictionary API](docs/dictionary-api.md)

AI coding-agent instructions are defined in [AGENTS.md](AGENTS.md).
