import { describe, expect, test } from "bun:test";
import { renderPage } from "../src/web/page";

const html = renderPage();
const style = /<style>([\s\S]*?)<\/style>/.exec(html)?.[1] ?? "";
const script = /<script>([\s\S]*?)<\/script>/.exec(html)?.[1] ?? "";
const markup = html.replace(/<style>[\s\S]*?<\/style>/, "").replace(/<script>[\s\S]*?<\/script>/, "");

describe("document structure", () => {
  test("is one self-contained HTML5 document", () => {
    expect(html).toStartWith("<!doctype html>");
    expect(html).toContain('<html lang="en">');
    expect(html).toContain('<meta charset="utf-8">');
    expect(html).toContain('<meta name="viewport" content="width=device-width, initial-scale=1">');
    expect(html).toMatch(/<title>[^<]+<\/title>/);
    expect(html.match(/<style>/g)).toHaveLength(1);
    expect(html.match(/<script>/g)).toHaveLength(1);
    expect(style.length).toBeGreaterThan(0);
    expect(script.length).toBeGreaterThan(0);
  });

  test("makes no external network requests", () => {
    expect(html).not.toMatch(/<script[^>]*\bsrc=/i);
    expect(html).not.toMatch(/<link\b/i);
    expect(html).not.toMatch(/https?:\/\//i);
    expect(html).not.toMatch(/@import|url\(/i);
    expect(script).not.toMatch(/\bimport\b|\brequire\(/);
  });

  test("only calls the same-origin todo API", () => {
    const paths = [...script.matchAll(/"(\/[^"]*)"/g)].map((m) => m[1]);
    expect(paths.length).toBeGreaterThan(0);
    for (const path of paths) expect(path).toMatch(/^\/api\/todos\/?$/);
  });
});

describe("accessibility", () => {
  test("has a main landmark and a top-level heading", () => {
    expect(markup).toContain("<main>");
    expect(markup).toMatch(/<h1>Todos<\/h1>/);
  });

  test("the add-todo input is labelled and only carries HTML hints", () => {
    expect(markup).toContain('<label for="new-title">New todo</label>');
    const input = /<input id="new-title"[^>]*>/.exec(markup)?.[0] ?? "";
    expect(input).toContain('type="text"');
    expect(input).toContain("required");
    expect(input).toContain('maxlength="200"');
    expect(markup).toMatch(/<button id="add-submit" type="submit">Add<\/button>/);
  });

  test("has explicit loading, empty, error and content states", () => {
    expect(markup).toMatch(/<p id="loading"[^>]*role="status"[^>]*>Loading todos…<\/p>/);
    expect(markup).toMatch(/<p id="empty"[^>]*hidden>No todos yet<\/p>/);
    expect(markup).toMatch(/<div id="error-banner"[^>]*role="alert"[^>]*hidden><\/div>/);
    expect(markup).toMatch(/<ul id="todo-list"[^>]*hidden><\/ul>/);
  });

  test("each todo gets a labelled checkbox and a delete button named after its title", () => {
    expect(script).toContain('document.createElement("label")');
    expect(script).toContain('box.type = "checkbox"');
    expect(script).toContain("label.appendChild(box)");
    expect(script).toContain("label.appendChild(title)");
    expect(script).toContain('remove.setAttribute("aria-label", "Delete todo: " + todo.title)');
  });

  test("controls are native and keyboard-operable with visible focus", () => {
    expect(script).toContain('remove.type = "button"');
    expect(markup).not.toMatch(/tabindex|onclick|<div[^>]*role="button"/i);
    expect(style).toMatch(/:focus-visible\s*{[^}]*outline:\s*2px solid #0b3327/);
  });
});

describe("XSS-safe rendering", () => {
  test("never injects data as HTML", () => {
    expect(script).not.toMatch(/innerHTML|outerHTML|insertAdjacentHTML|document\.write|eval\(|new Function/);
    expect(script).toContain("title.textContent = todo.title");
    expect(script).toContain("banner.textContent = message");
  });

  test("shows the server error message verbatim", () => {
    expect(script).toContain('typeof data.error === "string"');
    expect(script).toContain("showError(err.message)");
  });

  test("single-flights the add form and re-fetches after mutations", () => {
    expect(script).toContain("if (submit.disabled) return;");
    expect(script).toContain("submit.disabled = true;");
    expect(script).toContain('mutate("POST", "/api/todos"');
    expect(script).toContain('mutate("PATCH", "/api/todos/" + todo.id, { completed: box.checked })');
    expect(script).toContain('mutate("DELETE", "/api/todos/" + todo.id)');
    expect(script).toMatch(/function mutate[\s\S]*?return load\(\)/);
  });

  test("leaves ordering and validation to the server", () => {
    expect(script).not.toMatch(/\.sort\(|\.trim\(|\.length\s*[<>]/);
  });
});

describe("visual style", () => {
  test("uses the paper/forest-ink tokens", () => {
    expect(style).toMatch(/body\s*{[^}]*background:\s*#f1efe5/);
    expect(style).toMatch(/body\s*{[^}]*color:\s*#0b3327/);
    expect(style).toContain("border: 1px solid #0b3327");
    const colours = new Set(style.match(/#[0-9a-f]{3,8}\b/gi)?.map((c) => c.toLowerCase()));
    expect([...colours].toSorted()).toEqual(["#0b3327", "#f1efe5"]);
  });

  test("every control is square-cornered", () => {
    expect(style).toMatch(/button, input\s*{[^}]*border-radius:\s*0;/);
    expect(style).toMatch(/input\[type="checkbox"\]\s*{[^}]*border-radius:\s*0;/);
    expect(style).not.toMatch(/border-radius:(?!\s*0;)/);
  });

  test("fits a 375px viewport without fixed widths", () => {
    expect(style).toContain("box-sizing: border-box");
    expect(style).toContain("overflow-wrap: anywhere");
    expect(style).not.toMatch(/(?<!max-)width:\s*\d{3,}px/);
  });
});

describe("scope boundary", () => {
  test("offers no due dates, priorities, tags or filters", () => {
    expect(html).not.toMatch(/due|priority|priorities|\btags?\b|filter|<select|type="date"/i);
  });
});
