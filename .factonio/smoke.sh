#!/bin/sh
# HTTP smoke probe: boots `bun run start` on a free port against a throwaway SQLite file
# and exercises every route once. Exits non-zero on the first unexpected status or body.
set -eu

tmp=$(mktemp -d)
pid=""
cleanup() {
  if [ -n "$pid" ]; then kill "$pid" 2>/dev/null || true; wait "$pid" 2>/dev/null || true; fi
  rm -rf "$tmp"
}
trap cleanup EXIT INT TERM

PORT=0 TODO_DB_PATH="$tmp/todos.db" bun run start >"$tmp/server.log" 2>&1 &
pid=$!

base=""
for _ in $(seq 1 100); do
  base=$(sed -n 's/^Listening on \(http:\/\/localhost:[0-9]*\)$/\1/p' "$tmp/server.log")
  [ -n "$base" ] && break
  kill -0 "$pid" 2>/dev/null || { cat "$tmp/server.log" >&2; exit 1; }
  sleep 0.1
done
[ -n "$base" ] || { echo "smoke: server did not report readiness" >&2; exit 1; }

fail() { echo "smoke: $*" >&2; exit 1; }

# expect METHOD PATH STATUS [BODY] -> response body left in $tmp/body
expect() {
  if [ $# -ge 4 ]; then
    code=$(curl -sS -o "$tmp/body" -w '%{http_code}' -X "$1" -H 'Content-Type: application/json' --data "$4" "$base$2")
  else
    code=$(curl -sS -o "$tmp/body" -w '%{http_code}' -X "$1" "$base$2")
  fi
  [ "$code" = "$3" ] || fail "$1 $2 -> $code, want $3: $(cat "$tmp/body")"
}
contains() { grep -q -- "$1" "$tmp/body" || fail "body lacks '$1': $(cat "$tmp/body")"; }

expect GET /api/health 200; contains '"ok":true'
expect GET / 200; contains '<html'
expect GET /api/todos 200; contains '"todos":\[\]'
expect POST /api/todos 201 '{"title":"  Buy milk  "}'; contains '"title":"Buy milk"'
id=$(sed -n 's/.*"id":\([0-9]*\).*/\1/p' "$tmp/body")
[ -n "$id" ] || fail "POST returned no id"
expect POST /api/todos 400 '{"title":"   "}'; contains '"error":'
expect PATCH "/api/todos/$id" 200 '{"completed":true}'; contains '"completed":true'
expect PATCH "/api/todos/$id" 400 '{"completed":"true"}'
expect GET /api/todos 200; contains '"title":"Buy milk"'
expect GET "/api/todos/$id" 405
expect DELETE "/api/todos/$id" 204
expect DELETE "/api/todos/$id" 404
expect DELETE /api/todos/0 400
expect GET /nope 404; contains '"error":'
echo "smoke: ok ($base)"
