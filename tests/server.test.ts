import { afterEach, beforeEach, describe, expect, spyOn, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createTodoStore, type TodoStore } from "../src/db/store";
import { createFetchHandler, createServer } from "../src/server/app";

let store: TodoStore;
let handle: (req: Request) => Promise<Response>;

beforeEach(() => {
  store = createTodoStore();
  handle = createFetchHandler(store);
});
afterEach(() => store.close());

function call(method: string, path: string, body?: unknown): Promise<Response> {
  const init: RequestInit = { method };
  if (body !== undefined) init.body = typeof body === "string" ? body : JSON.stringify(body);
  return handle(new Request(`http://x${path}`, init));
}

async function expectError(res: Response, status: number): Promise<string> {
  expect(res.status).toBe(status);
  expect(res.headers.get("content-type")).toStartWith("application/json");
  const body = (await res.json()) as { error: string };
  expect(Object.keys(body)).toEqual(["error"]);
  expect(body.error.length).toBeGreaterThan(0);
  return body.error;
}

describe("GET /api/health", () => {
  test("returns ok", async () => {
    const res = await call("GET", "/api/health");
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toStartWith("application/json");
    expect(await res.json()).toEqual({ ok: true });
  });
});

describe("GET /", () => {
  test("serves the HTML page", async () => {
    const res = await call("GET", "/");
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("text/html; charset=utf-8");
    expect(await res.text()).toStartWith("<!doctype html>");
  });
});

describe("/api/todos", () => {
  test("POST creates, GET lists in creation order, toggling and renaming never reorder", async () => {
    const created = await call("POST", "/api/todos", { title: "  first ", extra: true });
    expect(created.status).toBe(201);
    const { todo } = (await created.json()) as { todo: Record<string, unknown> };
    expect(Object.keys(todo).toSorted()).toEqual(["completed", "createdAt", "id", "title"]);
    expect(todo).toMatchObject({ id: 1, title: "first", completed: false });
    await call("POST", "/api/todos", { title: "second" });

    expect((await call("PATCH", "/api/todos/1", { completed: true, title: "renamed" })).status).toBe(200);
    const list = await call("GET", "/api/todos");
    expect(list.status).toBe(200);
    const { todos } = (await list.json()) as { todos: { id: number; title: string; completed: boolean }[] };
    expect(todos.map((t) => [t.id, t.title, t.completed])).toEqual([
      [1, "renamed", true],
      [2, "second", false],
    ]);
  });

  test("GET returns openCount for exactly the listed todos", async () => {
    const list = async () => (await call("GET", "/api/todos")).json();
    expect(await list()).toEqual({ todos: [], openCount: 0 });
    const first = store.create("first");
    const second = store.create("second");
    expect(await list()).toEqual({ todos: [first, second], openCount: 2 });
    await call("PATCH", "/api/todos/1", { completed: true });
    expect(await list()).toEqual({ todos: [{ ...first, completed: true }, second], openCount: 1 });
    await call("PATCH", "/api/todos/2", { completed: true });
    expect(await list()).toEqual({
      todos: [{ ...first, completed: true }, { ...second, completed: true }],
      openCount: 0,
    });
    await call("PATCH", "/api/todos/1", { completed: false });
    await call("DELETE", "/api/todos/2");
    expect(await list()).toEqual({ todos: [first], openCount: 1 });
  });

  test("GET derives todos and openCount from one store read", async () => {
    const listSpy = spyOn(store, "list");
    await call("GET", "/api/todos");
    expect(listSpy).toHaveBeenCalledTimes(1);
  });

  test.each([
    ["invalid JSON", "{nope"],
    ["empty body", ""],
    ["array body", [{ title: "x" }]],
    ["null body", "null"],
    ["missing title", {}],
    ["non-string title", { title: 1 }],
    ["whitespace title", { title: " \t " }],
    ["too-long title", { title: "x".repeat(201) }],
    ["too-long NUL title", { title: `\0${"x".repeat(200)}` }],
  ])("POST rejects %s with 400", async (_name, body) => {
    await expectError(await call("POST", "/api/todos", body), 400);
    expect(store.list()).toEqual([]);
  });
});

describe("NUL-containing titles", () => {
  test.each(["\0", "\0a", "a\0b", "A\0B"])("POST, PATCH and GET preserve %p", async (title) => {
    const created = await call("POST", "/api/todos", { title: ` ${title} ` });
    expect(created.status).toBe(201);
    const { todo } = (await created.json()) as { todo: { id: number; title: string } };
    expect(todo.title).toBe(title);

    const patched = await call("PATCH", `/api/todos/${todo.id}`, { title: `${title}${title}` });
    expect(patched.status).toBe(200);
    expect(((await patched.json()) as { todo: { title: string } }).todo.title).toBe(`${title}${title}`);

    const list = (await (await call("GET", "/api/todos")).json()) as { todos: { title: string }[] };
    expect(list.todos.map((t) => t.title)).toEqual([`${title}${title}`]);
  });
});

describe("PATCH /api/todos/:id", () => {
  test("changes only the given fields", async () => {
    const created = store.create("a");
    const res = await call("PATCH", "/api/todos/1", { completed: true });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ todo: { ...created, completed: true } });
  });

  test("checks id, then payload, then existence", async () => {
    await expectError(await call("PATCH", "/api/todos/abc", "{bad"), 400);
    await expectError(await call("PATCH", "/api/todos/99", "{bad"), 400);
    await expectError(await call("PATCH", "/api/todos/99", { completed: "true" }), 400);
    await expectError(await call("PATCH", "/api/todos/99", { completed: true }), 404);
  });

  test.each([
    ["non-object", [1]],
    ["no fields", { other: 1 }],
    ["null completed", { completed: null }],
    ["string completed", { completed: "true" }],
    ["numeric completed", { completed: 1 }],
    ["blank title", { title: "  " }],
  ])("rejects %s with 400", async (_name, body) => {
    store.create("a");
    await expectError(await call("PATCH", "/api/todos/1", body), 400);
    expect(store.get(1)?.title).toBe("a");
  });
});

describe("DELETE /api/todos/:id", () => {
  test("returns 204 with an empty body, then 404", async () => {
    store.create("a");
    const res = await call("DELETE", "/api/todos/1");
    expect(res.status).toBe(204);
    expect(await res.text()).toBe("");
    await expectError(await call("DELETE", "/api/todos/1"), 404);
  });

  test.each(["0", "-1", "1.5", "01", "abc", "1e3", "9007199254740992"])("rejects id %p with 400", async (id) => {
    await expectError(await call("DELETE", `/api/todos/${id}`), 400);
  });
});

describe("routing", () => {
  test.each([
    ["POST", "/", "GET"],
    ["DELETE", "/", "GET"],
    ["HEAD", "/", "GET"],
    ["POST", "/api/health", "GET"],
    ["DELETE", "/api/todos", "GET, POST"],
    ["PUT", "/api/todos", "GET, POST"],
    ["GET", "/api/todos/1", "PATCH, DELETE"],
    ["GET", "/api/todos/abc", "PATCH, DELETE"],
    ["POST", "/api/todos/0", "PATCH, DELETE"],
  ])("%s %s is 405 with Allow: %s", async (method, path, allow) => {
    const res = await call(method, path);
    await expectError(res, 405);
    expect(res.headers.get("allow")).toBe(allow);
  });

  test.each([
    ["GET", "/nope"],
    ["GET", "/index.html"],
    ["GET", "/api/todos/"],
    ["GET", "/api/health/"],
    ["PATCH", "/api/todos/1/x"],
    ["DELETE", "/api/todos//1"],
  ])("%s %s is 404", async (method, path) => {
    await expectError(await call(method, path), 404);
  });
});

const leaky = (): never => {
  throw new Error("SQLITE_ERROR near SELECT at /secret/path/todos.db");
};

describe("unexpected faults", () => {
  test("return a generic 500 without leaking details", async () => {
    const failing: TodoStore = { ...store, list: leaky, create: leaky };
    const errorSpy = spyOn(console, "error").mockImplementation(() => {});
    try {
      const failingHandle = createFetchHandler(failing);
      for (const req of [
        new Request("http://x/api/todos"),
        new Request("http://x/api/todos", { method: "POST", body: '{"title":"x"}' }),
      ]) {
        const res = await failingHandle(req);
        expect(res.status).toBe(500);
        const text = await res.text();
        expect(JSON.parse(text)).toEqual({ error: "Internal server error" });
        expect(text).not.toMatch(/SQLITE|SELECT|secret|at /);
      }
      expect(errorSpy).toHaveBeenCalledTimes(2);
    } finally {
      errorSpy.mockRestore();
    }
  });
});

describe("createServer", () => {
  test("serves the API over HTTP on an ephemeral port", async () => {
    const server = createServer(store, { port: 0, hostname: "127.0.0.1" });
    try {
      expect(server.port).toBeGreaterThan(0);
      const created = await fetch(new URL("/api/todos", server.url), {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ title: "over the wire" }),
      });
      expect(created.status).toBe(201);
      const list = await fetch(new URL("/api/todos", server.url));
      expect(((await list.json()) as { todos: { title: string }[] }).todos[0]?.title).toBe("over the wire");
      const page = await fetch(new URL("/", server.url));
      expect(page.status).toBe(200);
      expect(page.headers.get("content-type")).toBe("text/html; charset=utf-8");
      const missing = await fetch(new URL("/nope", server.url));
      expect(missing.status).toBe(404);
    } finally {
      await server.stop(true);
    }
  });

  test("defaults to an ephemeral port", async () => {
    const server = createServer(store);
    try {
      expect(server.port).toBeGreaterThan(0);
    } finally {
      await server.stop(true);
    }
  });
});

describe("entrypoint (src/index.ts)", () => {
  let dir: string;
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "todo-entry-"));
  });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  const spawn = (port: string | undefined) => {
    const env: Record<string, string | undefined> = { ...process.env, TODO_DB_PATH: join(dir, "todos.db") };
    if (port === undefined) delete env.PORT;
    else env.PORT = port;
    return Bun.spawn([process.execPath, "src/index.ts"], {
      cwd: join(import.meta.dir, ".."),
      env,
      stdout: "pipe",
      stderr: "pipe",
    });
  };

  test.each(["abc", "-1", "65536", "1.5", "", " 80", "3000x", "1e3"])(
    "exits 1 on invalid PORT %p before listening",
    async (port) => {
      const proc = spawn(port);
      expect(await proc.exited).toBe(1);
      expect(await new Response(proc.stdout).text()).toBe("");
      expect(await new Response(proc.stderr).text()).toContain("PORT");
    },
  );

  test("PORT=0 listens, logs the bound port, and persists to TODO_DB_PATH", async () => {
    const proc = spawn("0");
    try {
      const reader = proc.stdout.getReader();
      let out = "";
      while (!out.includes("\n")) {
        const { value, done } = await reader.read();
        if (done) break;
        out += new TextDecoder().decode(value);
      }
      const match = /^Listening on http:\/\/localhost:(\d+)\n/.exec(out);
      expect(match).not.toBeNull();
      const base = `http://localhost:${match?.[1]}`;
      expect((await fetch(`${base}/api/health`)).status).toBe(200);
      const res = await fetch(`${base}/api/todos`, { method: "POST", body: '{"title":"saved"}' });
      expect(res.status).toBe(201);
    } finally {
      proc.kill("SIGTERM");
      await proc.exited;
    }
    const reopened = createTodoStore(join(dir, "todos.db"));
    expect(reopened.list().map((t) => t.title)).toEqual(["saved"]);
    reopened.close();
  });
});
