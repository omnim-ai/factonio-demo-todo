import type { Server } from "bun";
import { countOpenTodos, parseCreateInput, parsePatchInput, parseTodoId, sortTodos } from "../domain/todo";
import type { Result } from "../domain/todo";
import type { TodoStore } from "../db/store";
import { renderPage } from "../web/page";

type Handler = (req: Request) => Promise<Response>;

const TODO_ITEM_PATH = /^\/api\/todos\/([^/]+)$/;

const json = (status: number, body: unknown, headers?: Record<string, string>) =>
  Response.json(body, { status, headers });

const error = (status: number, message: string, headers?: Record<string, string>) =>
  json(status, { error: message }, headers);

const methodNotAllowed = (allow: string) =>
  error(405, "Method not allowed", { Allow: allow });

const notFound = () => error(404, "Not found");

async function readJson(req: Request): Promise<Result<unknown>> {
  try {
    return { ok: true, value: await req.json() };
  } catch {
    return { ok: false, error: "Request body must be valid JSON" };
  }
}

const health = async (req: Request) =>
  req.method === "GET" ? json(200, { ok: true }) : methodNotAllowed("GET");

const page = async (req: Request) =>
  req.method === "GET"
    ? new Response(renderPage(), { headers: { "Content-Type": "text/html; charset=utf-8" } })
    : methodNotAllowed("GET");

function route(store: TodoStore): Handler {
  const collection = async (req: Request) => {
    if (req.method === "GET") {
      const todos = store.list();
      return json(200, { todos: sortTodos(todos), openCount: countOpenTodos(todos) });
    }
    if (req.method !== "POST") return methodNotAllowed("GET, POST");
    const body = await readJson(req);
    if (!body.ok) return error(400, body.error);
    const input = parseCreateInput(body.value);
    if (!input.ok) return error(400, input.error);
    return json(201, { todo: store.create(input.value.title) });
  };

  const item = async (req: Request, rawId: string) => {
    if (req.method !== "PATCH" && req.method !== "DELETE") {
      return methodNotAllowed("PATCH, DELETE");
    }
    const id = parseTodoId(rawId);
    if (!id.ok) return error(400, id.error);
    if (req.method === "DELETE") {
      return store.remove(id.value) ? new Response(null, { status: 204 }) : notFound();
    }
    const body = await readJson(req);
    if (!body.ok) return error(400, body.error);
    const changes = parsePatchInput(body.value);
    if (!changes.ok) return error(400, changes.error);
    const todo = store.update(id.value, changes.value);
    return todo ? json(200, { todo }) : notFound();
  };

  return async (req) => {
    const { pathname } = new URL(req.url);
    if (pathname === "/") return page(req);
    if (pathname === "/api/health") return health(req);
    if (pathname === "/api/todos") return collection(req);
    const match = TODO_ITEM_PATH.exec(pathname);
    if (match?.[1] !== undefined) return item(req, match[1]);
    return notFound();
  };
}

export function createFetchHandler(store: TodoStore): Handler {
  const handle = route(store);
  return async (req) => {
    try {
      return await handle(req);
    } catch (err) {
      console.error(err);
      return error(500, "Internal server error");
    }
  };
}

export type ServerOptions = { port?: number; hostname?: string };

export function createServer(store: TodoStore, opts: ServerOptions = {}): Server<undefined> {
  return Bun.serve({
    port: opts.port ?? 0,
    ...(opts.hostname === undefined ? {} : { hostname: opts.hostname }),
    fetch: createFetchHandler(store),
  });
}
