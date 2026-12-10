# Factonio Demo: Todo App (`omnim-ai/factonio-demo-todo`)

A pre-configured **TypeScript + Bun** todo-list template repository built to accompany Factonio's **End-to-End Feature Delivery Cookbook** (*Idea → `/grill-me` → Design Preview → Autonomous Delivery*) at [factonio.omnim.ai](https://factonio.omnim.ai/docs/cookbooks/feature-delivery).

## What's Inside
- **Runtime & Storage:** Bun + TypeScript + `bun:sqlite` (zero external database services required)
- **Architecture:** Clean separation between a pure domain core (`src/domain/`), SQLite repository adapter (`src/db/`), HTTP API (`src/server/`), and minimal web UI (`src/web/`)
- **Quality & Verification Harness:** Pre-configured `.factonio/harness.json` (schema v4) and `.factonio/verify.md` enforcing `bun test` (JUnit + LCOV), `oxlint` (SARIF), TypeScript typecheck, `dependency-cruiser` architecture boundary rules, and code health checks

## Quick Start with Factonio
1. Click **Use this template** on GitHub (or clone locally for `--local` mode).
2. Register your repository:
   ```bash
   hermes factonio add <your-user>/factonio-demo-todo
   hermes factonio harness approve <your-user>/factonio-demo-todo
   ```
3. Follow the cookbook at `https://factonio.omnim.ai/docs/cookbooks/feature-delivery` to deliver **Due Dates, Priority Tags & Smart Filters** end to end.

## License
MIT
