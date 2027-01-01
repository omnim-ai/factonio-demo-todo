import { describe, expect, test } from "bun:test";
import {
  countOpenTodos,
  MAX_TITLE_LENGTH,
  parseCreateInput,
  parsePatchInput,
  parseTodoId,
  sortTodos,
  toggleTodo,
  validateTitle,
  type Todo,
} from "../src/domain/todo";

const todo = (id: number, createdAt: string, extra: Partial<Todo> = {}): Todo => ({
  id,
  title: `t${id}`,
  completed: false,
  createdAt,
  ...extra,
});

describe("validateTitle", () => {
  test("trims ASCII and Unicode whitespace", () => {
    expect(validateTitle("  Buy milk \n")).toEqual({ ok: true, value: "Buy milk" });
    expect(validateTitle("\u00a0\u3000Tea\u2003")).toEqual({ ok: true, value: "Tea" });
  });

  test.each(["", "   ", "\t\n", "\u00a0\u2003"])("rejects empty/whitespace %#", (raw) => {
    expect(validateTitle(raw)).toEqual({ ok: false, error: "Title must not be empty" });
  });

  test.each([
    ["\0", "\0"],
    ["a\0b", "a\0b"],
    [" \0 ", "\0"],
    [`\0${"a".repeat(199)}`, `\0${"a".repeat(199)}`],
  ])("accepts NUL characters as ordinary code points %#", (raw, value) => {
    expect(validateTitle(raw)).toEqual({ ok: true, value });
  });

  test("counts NUL toward the 200 code-point limit", () => {
    expect(validateTitle(`\0${"a".repeat(200)}`).ok).toBe(false);
  });

  test("counts Unicode code points, not UTF-16 units", () => {
    expect(MAX_TITLE_LENGTH).toBe(200);
    expect(validateTitle("😀".repeat(200))).toEqual({ ok: true, value: "😀".repeat(200) });
    expect(validateTitle("a".repeat(200)).ok).toBe(true);
    expect(validateTitle(` ${"a".repeat(200)} `).ok).toBe(true);
    const tooLong = validateTitle("😀".repeat(201));
    expect(tooLong).toEqual({ ok: false, error: "Title must be at most 200 characters" });
    expect(validateTitle("a".repeat(201)).ok).toBe(false);
  });
});

describe("parseTodoId", () => {
  test.each([
    ["1", 1],
    ["42", 42],
    ["9007199254740991", 9007199254740991],
  ])("accepts %s", (raw, id) => {
    expect(parseTodoId(raw)).toEqual({ ok: true, value: id });
  });

  test.each([
    "0", "-1", "1.5", "01", "abc", "1e3", "", " 1", "1 ", "+1", "0x10",
    "9007199254740992", "99999999999999999999", "١",
  ])("rejects %p", (raw) => {
    expect(parseTodoId(raw)).toEqual({ ok: false, error: "Todo id must be a positive integer" });
  });
});

describe("parseCreateInput", () => {
  test("returns the trimmed title and ignores unknown fields", () => {
    expect(parseCreateInput({ title: "  Walk dog ", completed: true, id: 9 })).toEqual({
      ok: true,
      value: { title: "Walk dog" },
    });
  });

  test.each([[null], [[]], ["title"], [3], [true]])("rejects non-object body %p", (body) => {
    expect(parseCreateInput(body)).toEqual({ ok: false, error: "Request body must be a JSON object" });
  });

  test.each([{}, { title: null }, { title: 5 }, { title: ["x"] }])("rejects non-string title %p", (body) => {
    expect(parseCreateInput(body)).toEqual({ ok: false, error: "Title must be a string" });
  });

  test("rejects invalid titles", () => {
    expect(parseCreateInput({ title: "  " }).ok).toBe(false);
    expect(parseCreateInput({ title: "x".repeat(201) }).ok).toBe(false);
  });
});

describe("parsePatchInput", () => {
  test("accepts title only, completed only, or both", () => {
    expect(parsePatchInput({ title: " New " })).toEqual({ ok: true, value: { title: "New" } });
    expect(parsePatchInput({ completed: false })).toEqual({ ok: true, value: { completed: false } });
    expect(parsePatchInput({ title: "x", completed: true, extra: 1 })).toEqual({
      ok: true,
      value: { title: "x", completed: true },
    });
  });

  test.each([[null], [[]], ["x"], [1]])("rejects non-object body %p", (body) => {
    expect(parsePatchInput(body)).toEqual({ ok: false, error: "Request body must be a JSON object" });
  });

  test("rejects a body with neither field", () => {
    expect(parsePatchInput({ other: 1 })).toEqual({
      ok: false,
      error: "Request body must include title or completed",
    });
  });

  test.each([[null], ["true"], [1], [0], ["false"], [[]]])("rejects non-boolean completed %p", (completed) => {
    expect(parsePatchInput({ completed })).toEqual({ ok: false, error: "Completed must be a boolean" });
  });

  test("rejects invalid titles even when completed is valid", () => {
    expect(parsePatchInput({ title: null, completed: true })).toEqual({
      ok: false,
      error: "Title must be a string",
    });
    expect(parsePatchInput({ title: " ", completed: true }).ok).toBe(false);
  });

  test("does not treat inherited properties as fields", () => {
    const body = Object.create({ completed: true }) as object;
    expect(parsePatchInput(body).ok).toBe(false);
  });
});

describe("toggleTodo", () => {
  test("returns a new todo with completed flipped and leaves the input untouched", () => {
    const original = todo(1, "2026-01-01T00:00:00.000Z");
    const toggled = toggleTodo(original);
    expect(toggled).toEqual({ ...original, completed: true });
    expect(toggled).not.toBe(original);
    expect(original.completed).toBe(false);
    expect(toggleTodo(toggled).completed).toBe(false);
  });
});

const open = (id: number) => todo(id, "2026-01-01T00:00:00.000Z");
const done = (id: number) => todo(id, "2026-01-01T00:00:00.000Z", { completed: true });

describe("countOpenTodos", () => {
  test.each([
    ["empty", [], 0],
    ["all completed", [done(1), done(2)], 0],
    ["mixed", [open(1), done(2), open(3)], 2],
    ["mixed, reordered", [done(2), open(3), open(1)], 2],
  ])("counts only uncompleted todos: %s", (_name, todos, expected) => {
    expect(countOpenTodos(todos)).toBe(expected);
  });
});

describe("sortTodos", () => {
  test("orders by createdAt ascending, then id ascending, without mutating input", () => {
    const input = [
      todo(3, "2026-01-02T00:00:00.000Z"),
      todo(2, "2026-01-01T00:00:00.000Z"),
      todo(1, "2026-01-01T00:00:00.000Z", { completed: true }),
      todo(4, "2025-12-31T23:59:59.999Z"),
    ];
    const snapshot = [...input];
    expect(sortTodos(input).map((t) => t.id)).toEqual([4, 1, 2, 3]);
    expect(input).toEqual(snapshot);
    expect(sortTodos([])).toEqual([]);
  });
});
