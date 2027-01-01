# Factonio Demo: Todo App

A small **TypeScript + Bun** todo app (JSON API + one self-contained web page, persisted in SQLite) that serves as
the starter template for Factonio's
[Feature Delivery Cookbook](https://factonio.omnim.ai/docs/cookbooks/feature-delivery/)
(*Idea -> `/grill-me` -> Design Preview -> Autonomous Delivery*). It ships plain todo CRUD only; the cookbook
adds due dates, priority tags and smart filters on top.

## Prerequisites

- [Bun](https://bun.sh) 1.4.4 (pinned in `package.json` `packageManager` and CI)
- Git
- For the Factonio harness hooks: Node.js (runs `dependency-cruiser`), Python 3 and `curl`
- For the cookbook: [Hermes](https://hermes-agent.nousresearch.com/docs) with the Factonio plugin enabled

No database server is needed: storage is `bun:sqlite`.

## Getting started

```bash
bun install --frozen-lockfile
bun run dev                      # http://localhost:3000, restarts on file changes
```

Open <http://localhost:3000/> to use the UI. Configuration is by environment variable:

| Variable | Default | Meaning |
|---|---|---|
| `PORT` | `3000` | Listen port; must be an integer `0..65535` (otherwise the process exits `1`). |
| `TODO_DB_PATH` | `./todos.db` | SQLite file (WAL mode). Use `:memory:` for a throwaway store. |

## Package scripts

| Script | What it does |
|---|---|
| `bun run dev` | Start the server with `--watch` (reloads on change). |
| `bun run start` | Start the server; prints `Listening on http://localhost:<port>` when ready. |
| `bun run typecheck` | `tsc -p .` in strict, no-emit mode (`tsconfig.json`). |
| `bun run lint` | `oxlint` with `.oxlintrc.json`. |
| `bun run lint:sarif` | `oxlint` as SARIF 2.1.0 to `build/factonio/oxlint.sarif`. |
| `bun run arch` | `dependency-cruiser` layer rules (`.dependency-cruiser.cjs`) over `src/`. |
| `bun run test` | `bun test` (all suites in `tests/`). |
| `bun run test:ci` | Tests with coverage (LCOV `build/factonio/coverage/lcov.info`) and JUnit (`build/factonio/junit.xml`); fails below 90% line/function coverage (`bunfig.toml`). |
| `bun run check` | `typecheck` + `lint` + `arch` + `test:ci`: exactly what CI runs. |

Run one suite with `bun test tests/server.test.ts`.

## API

All bodies are JSON. A todo is `{ "id": number, "title": string, "completed": boolean, "createdAt": string }`
(`createdAt` is ISO-8601 UTC, set once by the server). Errors are `{ "error": "<message>" }`.

| Method & path | Success | Errors |
|---|---|---|
| `GET /` | `200` HTML page | `405` for other methods |
| `GET /api/health` | `200 {"ok": true}` | `405` |
| `GET /api/todos` | `200 {"todos": [...], "openCount": number}`; todos in creation order, `openCount` is how many of them are not completed | `405` |
| `POST /api/todos` `{"title"}` | `201 {"todo": {...}}` | `400` invalid JSON / body / title |
| `PATCH /api/todos/:id` `{"title"?, "completed"?}` | `200 {"todo": {...}}` | `400` invalid id or payload, `404` missing |
| `DELETE /api/todos/:id` | `204` empty body | `400` invalid id, `404` missing |

Titles are trimmed and must be 1-200 characters (Unicode code points). Ids are positive integers that are never
reused. A wrong method on a known path returns `405` with an `Allow` header; unknown paths return `404`;
unexpected faults return `500 {"error": "Internal server error"}` without internals.

```bash
curl -s -X POST localhost:3000/api/todos -H 'Content-Type: application/json' -d '{"title":"Buy milk"}'
curl -s -X PATCH localhost:3000/api/todos/1 -H 'Content-Type: application/json' -d '{"completed":true}'
```

## Architecture and layer boundaries

A functional core with thin adapters around it:

```
src/domain/todo.ts   pure core: Todo type, validation/parsing (Result), toggleTodo, countOpenTodos, sortTodos; no imports
src/db/store.ts      SQLite adapter (bun:sqlite), stores already-valid data
src/server/app.ts    HTTP adapter: route -> domain parser -> store -> JSON response
src/web/page.ts      renderPage(): the self-contained HTML/CSS/JS page served at GET /
src/index.ts         entrypoint: env -> store -> server
tests/               one suite per layer (domain, db, server, web)
```

Rules, enforced by `bun run arch` (`.dependency-cruiser.cjs`):

- `src/domain` imports nothing outside `src/domain`: no `bun:*`, `node:*`, packages or other layers.
- `src/db` never imports `src/server`, `src/web` or `src/index.ts`.
- `src/web` never imports `src/db`, `src/server` or `src/index.ts`.
- No import cycles; every import must resolve.

Business rules (validation, ordering, counting) live only in `src/domain`. The browser client never validates, trims,
sorts or counts; it shows whatever the API returns.

## Quality gates

`bun run check` runs in CI (`.github/workflows/ci.yml`) on every pull request and push to `main`. Factonio
additionally reads its repository harness:

- `.factonio/harness.json` (schema v4): required hooks for typecheck, oxlint SARIF, tests with LCOV/JUnit
  (>= 90% line coverage), dependency-cruiser SARIF, changed-function CRAP (<= 10) and an HTTP smoke probe
  (`.factonio/smoke.sh`, which boots the server against a temp `TODO_DB_PATH`), plus the feature map.
  Property and mutation testing are explicitly waived for this starter.
- `.factonio/verify.md`: the black-box Launch / Doctor / Drive / Evidence / Cleanup playbook.

## Feature Delivery Cookbook quick start

1. Click **Use this template** on GitHub to create `<you>/factonio-demo-todo` (or clone it for `--local` mode).
2. Check it builds: `bun install --frozen-lockfile && bun run check`.
3. Register the repository with Factonio and approve its harness commands (owner-only):
   ```bash
   hermes factonio add <you>/factonio-demo-todo
   hermes factonio harness check <you>/factonio-demo-todo
   hermes factonio harness approve <you>/factonio-demo-todo
   ```
4. Follow the [cookbook](https://factonio.omnim.ai/docs/cookbooks/feature-delivery/): describe the feature
   (due dates, priority tags, smart filters), refine it with `/grill-me`, approve the Design preview, then let
   Factonio deliver it as verified pull requests.

## License

MIT
