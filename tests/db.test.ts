import { Database } from "bun:sqlite";
import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createTodoStore, type TodoStore } from "../src/db/store";

const ISO_UTC = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;

describe("in-memory store", () => {
  let store: TodoStore;
  beforeEach(() => {
    store = createTodoStore();
  });
  afterEach(() => store.close());

  test("create returns an incomplete todo with a UTC ISO createdAt", () => {
    const todo = store.create("Buy milk");
    expect(todo).toEqual({ id: 1, title: "Buy milk", completed: false, createdAt: expect.any(String) });
    expect(todo.createdAt).toMatch(ISO_UTC);
    expect(store.get(1)).toEqual(todo);
    expect(store.list()).toEqual([todo]);
  });

  test("get returns null for a missing id", () => {
    expect(store.get(99)).toBeNull();
  });

  test("update changes only the given fields and keeps createdAt", () => {
    const created = store.create("a");
    expect(store.update(created.id, { completed: true })).toEqual({ ...created, completed: true });
    expect(store.update(created.id, { title: "b" })).toEqual({ ...created, title: "b", completed: true });
    expect(store.update(created.id, { title: "c", completed: false })).toEqual({ ...created, title: "c" });
    expect(store.update(created.id, {})).toEqual({ ...created, title: "c" });
    expect(store.update(404, { completed: true })).toBeNull();
  });

  test("remove reports whether a row was deleted and ids are never reused", () => {
    const first = store.create("one");
    const second = store.create("two");
    expect(store.remove(second.id)).toBe(true);
    expect(store.remove(second.id)).toBe(false);
    expect(store.create("three").id).toBe(3);
    expect(store.list().map((t) => t.id)).toEqual([first.id, 3]);
  });

  test("schema CHECK constraints reject invalid titles", () => {
    expect(() => store.create("")).toThrow();
    expect(() => store.create("x".repeat(201))).toThrow();
    expect(() => store.create(`\0${"😀".repeat(200)}`)).toThrow();
    expect(store.create("😀".repeat(200)).title).toBe("😀".repeat(200));
  });

  test.each(["\0", "\0a", "a\0b", `\0${"😀".repeat(199)}`])("round-trips NUL titles %#", (title) => {
    const created = store.create(title);
    expect(created.title).toBe(title);
    expect(store.get(created.id)?.title).toBe(title);
    const updated = `${[...title].slice(0, 199).join("")}!`;
    expect(store.update(created.id, { title: updated })?.title).toBe(updated);
  });

  test("titles are bound as parameters, not interpolated", () => {
    const title = "'); DROP TABLE todos; --";
    expect(store.create(title).title).toBe(title);
    expect(store.list()).toHaveLength(1);
  });
});

describe("file-backed store", () => {
  let dir: string;
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "todo-db-"));
  });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  test("persists across reopen with WAL mode and an idempotent schema", () => {
    const path = join(dir, "todos.db");
    const first = createTodoStore(path);
    const created = first.create("persist me");
    first.update(created.id, { completed: true });
    first.remove(first.create("gone").id);
    first.close();

    const second = createTodoStore(path);
    expect(second.list()).toEqual([{ ...created, completed: true }]);
    expect(second.create("next").id).toBe(3);
    second.close();

    const raw = new Database(path, { readonly: true });
    expect(raw.query<{ journal_mode: string }, []>("PRAGMA journal_mode").get()).toEqual({
      journal_mode: "wal",
    });
    raw.close();
  });

  test("NUL-containing titles persist across reopen", () => {
    const path = join(dir, "nul.db");
    const titles = ["\0", "\0a", "a\0b"];
    const first = createTodoStore(path);
    for (const title of titles) first.create(title);
    first.close();

    const second = createTodoStore(path);
    expect(second.list().map((t) => t.title)).toEqual(titles);
    second.close();
  });

  test("schema enforces 1-200 code points for independent writers", () => {
    const path = join(dir, "codepoints.db");
    createTodoStore(path).close();
    const raw = new Database(path);
    const insert = (title: string) =>
      raw.run("INSERT INTO todos (title, created_at) VALUES (?, 'now')", [title]);
    const id = Number(insert("seed").lastInsertRowid);
    const update = (title: string) => raw.run("UPDATE todos SET title = ? WHERE id = ?", [title, id]);
    const accepted = ["\0", `\0${"a".repeat(199)}`, "😀".repeat(200), `\0${"😀".repeat(199)}`, "é".repeat(200)];
    const rejected = ["", `\0${"a".repeat(200)}`, `\0${"😀".repeat(200)}`, "a".repeat(201), "é".repeat(201)];
    for (const title of accepted) {
      expect(() => insert(title)).not.toThrow();
      expect(() => update(title)).not.toThrow();
    }
    for (const title of rejected) {
      expect(() => insert(title)).toThrow();
      expect(() => update(title)).toThrow();
    }
    expect(() => raw.run("INSERT INTO todos (title, created_at) VALUES (x'61', 'now')")).toThrow();
    const titles = raw.query<{ title: string }, []>("SELECT title FROM todos ORDER BY id").all();
    expect(titles.map((r) => r.title)).toEqual(["é".repeat(200), ...accepted]);
    raw.close();
  });

  test("CHECK constraint rejects completed outside 0/1", () => {
    const path = join(dir, "check.db");
    createTodoStore(path).close();
    const raw = new Database(path);
    expect(() => raw.run("INSERT INTO todos (title, completed, created_at) VALUES ('x', 2, 'now')")).toThrow();
    raw.close();
  });
});
