# AGENTS.md

TypeScript + Bun todo app (JSON API + one web page, SQLite). See `README.md` for the API and layout.

## Commands

- Install: `bun install --frozen-lockfile` (never edit `bun.lock` by hand; keep it text).
- Everything CI runs: `bun run check` (typecheck, lint, arch, test:ci). Must exit 0 before you push.
- Narrow loops: `bun test tests/<layer>.test.ts`, `bun run typecheck`, `bun run lint`, `bun run arch`.
- SARIF lint report: `bun run lint:sarif`. HTTP smoke probe: `sh .factonio/smoke.sh`.
- Run locally: `PORT=3123 TODO_DB_PATH="$(mktemp -d)/todos.db" bun run start` (never commit `*.db`).

## Boundaries (enforced; read the config, do not restate or weaken it)

- Layer direction and domain purity: `.dependency-cruiser.cjs` (`bun run arch`). Rules and validation belong in
  `src/domain/`; `src/db/`, `src/server/`, `src/web/` and `src/index.ts` are thin adapters.
- The web client in `src/web/page.ts` renders server data via `textContent`/DOM APIs and never validates, trims
  or sorts; that comes from the API.
- Types: `tsconfig.json` (strict, `noUncheckedIndexedAccess`). Lint: `.oxlintrc.json`.
- Coverage floor: `bunfig.toml` (90% lines/functions under `bun run test:ci`).
- Factonio gates and feature map: `.factonio/harness.json`; black-box playbook: `.factonio/verify.md`.
  Keep `feature_map` globs live when adding or moving files.
- Never lower thresholds, disable rules, or drop/optionalize hooks to get green; fix the code.

## Tests

Tests live in `tests/`, one suite per layer (`domain`, `db`, `server`, `web`); extend the owning suite. Test
rules once at the lowest layer (pure domain first); server tests call `createFetchHandler(store)` with an
in-memory store.
