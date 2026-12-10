import { Database } from "bun:sqlite";
import type { Todo, TodoChanges } from "../domain/todo";

export type TodoStore = {
  list(): Todo[];
  get(id: number): Todo | null;
  create(title: string): Todo;
  update(id: number, changes: TodoChanges): Todo | null;
  remove(id: number): boolean;
  close(): void;
};

type TodoRow = { id: number; title: string; completed: number; created_at: string };

// SQLite's length() stops at the first NUL, so the CHECK bounds the UTF-8 byte
// length (1-800) and the triggers count code points exactly: every byte whose
// high nibble is not 8-B (a UTF-8 continuation byte) starts one code point.
const TITLE_CODE_POINTS = `(
  WITH RECURSIVE b(h, pos) AS (
    SELECT hex(substr(CAST(NEW.title AS BLOB), 1, 801)), 1
    UNION ALL SELECT h, pos + 2 FROM b WHERE pos + 2 <= length(h)
  )
  SELECT count(*) FROM b WHERE pos <= length(h) AND substr(h, pos, 1) NOT IN ('8', '9', 'A', 'B')
)`;

const titleTrigger = (name: string, event: string) =>
  `CREATE TRIGGER IF NOT EXISTS ${name} BEFORE ${event} ON todos
  WHEN ${TITLE_CODE_POINTS} NOT BETWEEN 1 AND 200
  BEGIN SELECT RAISE(ABORT, 'title must be 1 to 200 Unicode code points'); END`;

const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS todos (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  title TEXT NOT NULL CHECK (typeof(title) = 'text' AND length(CAST(title AS BLOB)) BETWEEN 1 AND 800),
  completed INTEGER NOT NULL DEFAULT 0 CHECK (completed IN (0, 1)),
  created_at TEXT NOT NULL
)`,
  titleTrigger("todos_title_codepoints_insert", "INSERT"),
  titleTrigger("todos_title_codepoints_update", "UPDATE OF title"),
];

const COLUMNS = "id, title, completed, created_at";

function toTodo(row: TodoRow): Todo {
  return {
    id: row.id,
    title: row.title,
    completed: row.completed === 1,
    createdAt: row.created_at,
  };
}

export function createTodoStore(dbPath = ":memory:"): TodoStore {
  const db = new Database(dbPath, { create: true, strict: true });
  if (dbPath !== ":memory:") db.run("PRAGMA journal_mode = WAL");
  for (const statement of SCHEMA) db.run(statement);

  const listStmt = db.prepare<TodoRow, []>(
    `SELECT ${COLUMNS} FROM todos`,
  );
  const getStmt = db.prepare<TodoRow, [number]>(`SELECT ${COLUMNS} FROM todos WHERE id = ?`);
  const insertStmt = db.prepare<TodoRow, [string, string]>(
    `INSERT INTO todos (title, completed, created_at) VALUES (?, 0, ?) RETURNING ${COLUMNS}`,
  );
  const updateStmt = db.prepare<TodoRow, [string | null, number | null, number]>(
    `UPDATE todos SET title = COALESCE(?1, title), completed = COALESCE(?2, completed)
     WHERE id = ?3 RETURNING ${COLUMNS}`,
  );
  const deleteStmt = db.prepare<null, [number]>("DELETE FROM todos WHERE id = ?");

  return {
    list: () => listStmt.all().map(toTodo),
    get(id) {
      const row = getStmt.get(id);
      return row ? toTodo(row) : null;
    },
    create(title) {
      const row = insertStmt.get(title, new Date().toISOString());
      if (!row) throw new Error("INSERT returned no row");
      return toTodo(row);
    },
    update(id, changes) {
      const completed = changes.completed === undefined ? null : Number(changes.completed);
      const row = updateStmt.get(changes.title ?? null, completed, id);
      return row ? toTodo(row) : null;
    },
    remove: (id) => deleteStmt.run(id).changes > 0,
    close: () => db.close(),
  };
}
