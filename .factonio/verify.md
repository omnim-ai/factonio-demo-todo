# Verification Harness: omnim-ai/factonio-demo-todo

Black-box playbook for Factonio `[verify:behavior]` cards and humans. Run every stage in order
(Launch -> Doctor -> Drive -> Evidence -> Cleanup) against a fresh checkout of the change under test.
This file describes how to run and observe the software; it is not implementation source.

- Schema: `.factonio/harness.json` (schema_version 4)
- Detected stack: node (Stack Pack `js_ts`)
- Artifact: a Bun HTTP server (`bun run start`) serving a JSON todo API under `/api/*` and a web page at `/`,
  persisted in SQLite at `TODO_DB_PATH`. Always point `TODO_DB_PATH` at a throwaway temp directory.

## Launch

Install, then start the server on port 3123 against a fresh temp database and wait until it is ready.

```bash
bun install --frozen-lockfile
export TODO_TMP="$(mktemp -d)"
PORT=3123 TODO_DB_PATH="$TODO_TMP/todos.db" bun run start > "$TODO_TMP/server.log" 2>&1 &
echo $! > "$TODO_TMP/server.pid"
until grep -q "^Listening on http://localhost:3123$" "$TODO_TMP/server.log"; do sleep 0.2; done
```

## Doctor

Prove the environment is ready before driving it (each command must exit 0).

```bash
git --version
bun --version
node --version
python3 --version
curl --version
```

## Drive

Run the full check suite, the self-contained HTTP smoke probe (it boots its own server on a free port with its
own temp database), then probe every route of the Launch server by hand.

```bash
bun run check
bun run lint:sarif
sh .factonio/smoke.sh
curl -si http://localhost:3123/api/health
curl -si http://localhost:3123/
curl -si -X POST http://localhost:3123/api/todos -H 'Content-Type: application/json' -d '{"title":"Buy milk"}'
curl -si http://localhost:3123/api/todos
curl -si -X PATCH http://localhost:3123/api/todos/1 -H 'Content-Type: application/json' -d '{"completed":true}'
curl -si -X DELETE http://localhost:3123/api/todos/1
curl -si -X POST http://localhost:3123/api/todos -H 'Content-Type: application/json' -d '{"title":"   "}'
curl -si http://localhost:3123/nope
```

Expected: `200 {"ok":true}`; `200 text/html`; `201 {"todo":{...}}` with trimmed title and `completed:false`;
`200 {"todos":[...]}` in creation order; `200` with `completed:true`; `204` empty body; `400 {"error":"..."}`;
`404 {"error":"..."}`. Then open `http://localhost:3123/` in a browser and add, toggle and delete a todo
using only the keyboard.

## Evidence

Capture what proves each behavior.

- Record every command with its exit code and the last lines of stdout/stderr.
- Capture HTTP status, Content-Type and body for each probed route, plus a screenshot of http://localhost:3123/ at 375px and desktop widths.
- Keep build/factonio/{oxlint.sarif,junit.xml,coverage/lcov.info} from bun run check / lint:sarif.

## Cleanup

Tear down everything Launch and Drive started.

```bash
kill "$(cat "$TODO_TMP/server.pid")"
rm -rf "$TODO_TMP" build/factonio
```

## Feature Map

| Feature | Surface | Paths | Verify with |
|---|---|---|---|
| `domain` | Module | `src/domain/**` | `bun test tests/domain.test.ts` |
| `persistence` | Module | `src/db/**` | `bun test tests/db.test.ts` |
| `api` | HTTP | `src/server/**`, `src/index.ts` | `bun test tests/server.test.ts`, `sh .factonio/smoke.sh` |
| `web` | UI | `src/web/**` | `bun test tests/web.test.ts` |
| `tooling` | Config | `package.json`, `bun.lock`, `tsconfig.json`, `.oxlintrc.json`, `.dependency-cruiser.cjs`, `bunfig.toml`, `.github/workflows/**` | `bun run check` |
| `tests` | Tests | `tests/**` | `bun test` |

## Hooks

Repo-defined checks, run after the `setup_steps` install (`bun install --frozen-lockfile`) so a fresh checkout
has `node_modules`. All hooks are required: a failure rejects the change. Property and mutation testing are
waived (`gap_waivers`) for this starter template.

- **typecheck-js** (`static_check`): `bun run typecheck`
- **lint-js** (`static_check`): `bun run lint:sarif` [report: SARIF `build/factonio/oxlint.sarif`, `max_error_count: 0`]
- **tests-js** (`custom`): `mkdir -p build/factonio && rm -f build/factonio/coverage-js.info && bun run test:ci && cp build/factonio/coverage/lcov.info build/factonio/coverage-js.info` [report: LCOV `build/factonio/coverage/lcov.info`, `min_line_coverage: 90`; JUnit `build/factonio/junit.xml`]
- **code-health-js** (`code_health`): `mkdir -p build/factonio && ./node_modules/.bin/oxlint -c .factonio/oxlint-complexity.json -f sarif > build/factonio/complexity-js.sarif && test -f build/factonio/coverage-js.info && python3 .factonio/crap_check.py --complexity build/factonio/complexity-js.sarif --lcov build/factonio/coverage-js.info --out build/factonio/code-health-js.json` [max_crap: `10`; changed_only: `true`; runs after tests-js]
- **architecture-js** (`architecture`): `mkdir -p build/factonio && ./node_modules/.bin/depcruise --config .dependency-cruiser.cjs --output-type json src > build/factonio/depcruise.json && python3 .factonio/depcruise_to_sarif.py build/factonio/depcruise.json build/factonio/architecture-js.sarif` [report: SARIF `build/factonio/architecture-js.sarif`, `max_error_count: 0`]
- **smoke-http** (`custom`): `sh .factonio/smoke.sh`: boots `bun run start` with `PORT=0` and a temp `TODO_DB_PATH`, probes every route, cleans up.
