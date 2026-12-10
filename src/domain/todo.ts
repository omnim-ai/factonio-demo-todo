// Pure domain core: every todo rule lives here. Keep this module import-free
// (enforced by `bun run arch`).

export type Todo = {
  id: number;
  title: string;
  completed: boolean;
  createdAt: string;
};

export type TodoChanges = { title?: string; completed?: boolean };

export type Result<T> = { ok: true; value: T } | { ok: false; error: string };

export const MAX_TITLE_LENGTH = 200;

const ok = <T>(value: T): Result<T> => ({ ok: true, value });
const fail = <T>(error: string): Result<T> => ({ ok: false, error });

const ID_PATTERN = /^[1-9][0-9]*$/;

export function validateTitle(raw: string): Result<string> {
  const title = raw.trim();
  if (title.length === 0) return fail("Title must not be empty");
  // SQLite's length() stops at NUL, so such titles would break the schema CHECK.
  if (title.includes("\0")) return fail("Title must not contain NUL characters");
  if ([...title].length > MAX_TITLE_LENGTH) {
    return fail(`Title must be at most ${MAX_TITLE_LENGTH} characters`);
  }
  return ok(title);
}

export function parseTodoId(raw: string): Result<number> {
  // Number() rounds monotonically, so any digit string above the limit parses above it.
  if (!ID_PATTERN.test(raw) || Number(raw) > Number.MAX_SAFE_INTEGER) {
    return fail("Todo id must be a positive integer");
  }
  return ok(Number(raw));
}

function isPlainObject(body: unknown): body is Record<string, unknown> {
  return typeof body === "object" && body !== null && !Array.isArray(body);
}

function parseTitleField(value: unknown): Result<string> {
  if (typeof value !== "string") return fail("Title must be a string");
  return validateTitle(value);
}

export function parseCreateInput(body: unknown): Result<{ title: string }> {
  if (!isPlainObject(body)) return fail("Request body must be a JSON object");
  const title = parseTitleField(body.title);
  return title.ok ? ok({ title: title.value }) : title;
}

export function parsePatchInput(body: unknown): Result<TodoChanges> {
  if (!isPlainObject(body)) return fail("Request body must be a JSON object");
  const hasTitle = Object.hasOwn(body, "title");
  const hasCompleted = Object.hasOwn(body, "completed");
  if (!hasTitle && !hasCompleted) {
    return fail("Request body must include title or completed");
  }
  const changes: TodoChanges = {};
  if (hasTitle) {
    const title = parseTitleField(body.title);
    if (!title.ok) return title;
    changes.title = title.value;
  }
  if (hasCompleted) {
    if (typeof body.completed !== "boolean") return fail("Completed must be a boolean");
    changes.completed = body.completed;
  }
  return ok(changes);
}

export function toggleTodo(todo: Todo): Todo {
  return { ...todo, completed: !todo.completed };
}

export function sortTodos(todos: readonly Todo[]): Todo[] {
  return todos.toSorted((a, b) => {
    if (a.createdAt !== b.createdAt) return a.createdAt < b.createdAt ? -1 : 1;
    return a.id - b.id;
  });
}
