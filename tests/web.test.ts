import { afterEach, describe, expect, test } from "bun:test";
import { createTodoStore, type TodoStore } from "../src/db/store";
import { createFetchHandler } from "../src/server/app";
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

  test("the open summary is an initially hidden polite status above the empty hint and the list", () => {
    const summary = /<p id="summary"[^>]*><\/p>/.exec(markup)?.[0] ?? "";
    expect(summary).toContain('role="status"');
    expect(summary).toContain('aria-atomic="true"');
    expect(summary).toContain(" hidden>");
    const order = ["loading", "summary", "empty", "todo-list"].map((id) => markup.indexOf(`id="${id}"`));
    expect(order).toEqual(order.toSorted((a, b) => a - b));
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

// Minimal DOM, just enough to execute the shipped inline script against the
// real handler + SQLite store. Disabled controls ignore user input like a browser.
type Listener = (event: { preventDefault(): void }) => void;

class FakeElement {
  id = "";
  type = "";
  className = "";
  textContent = "";
  value = "";
  hidden = false;
  disabled = false;
  checked = false;
  parent: FakeElement | FakeDocument | null = null;
  children: FakeElement[] = [];
  private attrs = new Map<string, string>();
  private listeners = new Map<string, Listener[]>();

  constructor(private doc: FakeDocument) {}

  get isConnected(): boolean {
    return this.parent === this.doc || (this.parent instanceof FakeElement && this.parent.isConnected);
  }
  setAttribute(name: string, value: string): void {
    this.attrs.set(name, value);
  }
  getAttribute(name: string): string | null {
    return this.attrs.get(name) ?? null;
  }
  addEventListener(type: string, fn: Listener): void {
    this.listeners.set(type, [...(this.listeners.get(type) ?? []), fn]);
  }
  dispatch(type: string): void {
    if (this.disabled) throw new Error(`${type} on disabled control`);
    for (const fn of this.listeners.get(type) ?? []) fn({ preventDefault() {} });
  }
  appendChild(child: FakeElement): FakeElement {
    child.parent = this;
    this.children.push(child);
    return child;
  }
  replaceChildren(...nodes: FakeElement[]): void {
    for (const child of this.children) child.parent = null;
    this.children = [];
    for (const node of nodes) this.appendChild(node);
  }
  querySelector(selector: string): FakeElement | null {
    const key = /^\[data-focus-key="(.+)"\]$/.exec(selector)?.[1];
    for (const child of this.children) {
      if (child.getAttribute("data-focus-key") === key) return child;
      const found = child.querySelector(selector);
      if (found) return found;
    }
    return null;
  }
  focus(): void {
    if (!this.disabled && this.isConnected) this.doc.activeElement = this;
  }
}

class FakeDocument {
  activeElement: FakeElement | null = null;
  private byId = new Map<string, FakeElement>();
  constructor() {
    for (const id of ["add-form", "new-title", "add-submit", "error-banner", "loading", "summary", "empty", "todo-list"]) {
      const el = this.createElement();
      el.id = id;
      el.parent = this;
      el.hidden = ["error-banner", "summary", "empty", "todo-list"].includes(id);
      this.byId.set(id, el);
    }
  }
  createElement(): FakeElement {
    return new FakeElement(this);
  }
  getElementById(id: string): FakeElement {
    const el = this.byId.get(id);
    if (!el) throw new Error(`no #${id}`);
    return el;
  }
}

type Respond = () => Promise<Response>;
type Intercept = (method: string, path: string, respond: Respond) => Promise<Response> | undefined;

const stores: TodoStore[] = [];
afterEach(() => {
  for (const s of stores.splice(0)) s.close();
});

async function settle(): Promise<void> {
  for (let i = 0; i < 20; i++) await new Promise((resolve) => setTimeout(resolve, 0));
}

function deferred(): { promise: Promise<void>; release: () => void } {
  const { promise, resolve } = Promise.withResolvers<void>();
  return { promise, release: () => resolve() };
}

function failure(message: string): Response {
  return Response.json({ error: message }, { status: 500 });
}

async function openPage(titles: string[], intercept: Intercept = () => undefined) {
  const store = createTodoStore();
  stores.push(store);
  for (const title of titles) store.create(title);
  const handle = createFetchHandler(store);
  const fetchStub = (path: string, init: RequestInit) => {
    const respond = () => handle(new Request(`http://x${path}`, init));
    return intercept(init.method ?? "GET", path, respond) ?? respond();
  };
  const doc = new FakeDocument();
  new Function("document", "fetch", script)(doc, fetchStub);
  await settle();
  const list = doc.getElementById("todo-list");
  const control = (key: string) => {
    const el = list.querySelector(`[data-focus-key="${key}"]`);
    if (!el) throw new Error(`no control ${key}`);
    return el;
  };
  const toggle = (id: number) => {
    const box = control(`toggle-${id}`);
    if (box.disabled) throw new Error("change on disabled control");
    box.checked = !box.checked;
    box.dispatch("change");
  };
  const add = async (title: string) => {
    doc.getElementById("new-title").value = title;
    doc.getElementById("add-form").dispatch("submit");
    await settle();
  };
  const summary = () => {
    const el = doc.getElementById("summary");
    return el.hidden ? null : el.textContent;
  };
  return { store, doc, list, control, toggle, add, summary, banner: doc.getElementById("error-banner") };
}

describe("client behaviour", () => {
  test("renders the server list on load", async () => {
    const { list, doc } = await openPage(["a", "b"]);
    expect(list.children).toHaveLength(2);
    expect(list.hidden).toBe(false);
    expect(doc.getElementById("loading").hidden).toBe(true);
    expect(doc.getElementById("empty").hidden).toBe(true);
  });

  test("a failed refresh after a successful PATCH keeps the write and re-enables the checkbox", async () => {
    let failGet = false;
    const page = await openPage(["a", "b"], (method, _path, respond) =>
      method === "GET" && failGet ? Promise.resolve(failure("Temporary failure")) : respond(),
    );
    failGet = true;
    page.toggle(1);
    await settle();
    const box = page.control("toggle-1");
    expect(page.store.get(1)?.completed).toBe(true);
    expect(page.banner.hidden).toBe(false);
    expect(page.banner.textContent).toBe("Temporary failure");
    expect(page.list.children).toHaveLength(2);
    expect(box.disabled).toBe(false);
    expect(box.checked).toBe(true);
    expect(page.doc.activeElement).toBe(box);
    failGet = false;
    page.toggle(1);
    await settle();
    expect(page.store.get(1)?.completed).toBe(false);
    expect(page.banner.hidden).toBe(true);
  });

  test("a failed refresh after a successful DELETE re-enables the delete button", async () => {
    let failGet = false;
    const page = await openPage(["a", "b"], (method, _path, respond) =>
      method === "GET" && failGet ? Promise.resolve(failure("Temporary failure")) : respond(),
    );
    failGet = true;
    page.control("delete-2").dispatch("click");
    await settle();
    expect(page.store.get(2)).toBeNull();
    expect(page.banner.textContent).toBe("Temporary failure");
    expect(page.list.children).toHaveLength(2);
    expect(page.control("delete-2").disabled).toBe(false);
  });

  test("a failed PATCH rolls the checkbox back and re-enables it", async () => {
    const page = await openPage(["a"], (method, _path, respond) =>
      method === "PATCH" ? Promise.resolve(failure("Write failed")) : respond(),
    );
    page.toggle(1);
    await settle();
    const box = page.control("toggle-1");
    expect(page.store.get(1)?.completed).toBe(false);
    expect(page.banner.textContent).toBe("Write failed");
    expect(box.checked).toBe(false);
    expect(box.disabled).toBe(false);
    expect(page.doc.activeElement).toBe(box);
  });

  test("a stale refresh never overwrites a newer one", async () => {
    const slowGet = deferred();
    let delayNextGet = false;
    const page = await openPage(["a", "b"], (method, path, respond) => {
      if (method === "PATCH") delayNextGet = true;
      if (method !== "GET" || !delayNextGet) return respond();
      delayNextGet = false;
      const snapshot = respond();
      return slowGet.promise.then(() => snapshot);
    });
    page.toggle(1);
    await settle();
    page.control("delete-2").dispatch("click");
    await settle();
    expect(page.list.children).toHaveLength(1);
    slowGet.release();
    await settle();
    expect(page.store.list()).toHaveLength(1);
    expect(page.list.children).toHaveLength(1);
    expect(page.control("toggle-1").checked).toBe(true);
    expect(page.control("toggle-1").disabled).toBe(false);
  });

  test("a row with a pending mutation stays disabled across other refreshes", async () => {
    const slowPatch = deferred();
    const page = await openPage(["a", "b"], (method, _path, respond) =>
      method === "PATCH" ? slowPatch.promise.then(respond) : respond(),
    );
    page.toggle(1);
    page.control("delete-2").dispatch("click");
    await settle();
    expect(page.list.children).toHaveLength(1);
    expect(page.control("toggle-1").disabled).toBe(true);
    slowPatch.release();
    await settle();
    expect(page.control("toggle-1").disabled).toBe(false);
    expect(page.control("toggle-1").checked).toBe(true);
    // Focus follows the latest action (the delete), not the earlier toggle.
    expect(page.doc.activeElement).toBe(page.doc.getElementById("new-title"));
  });

  test("the add form clears only after the server accepts the todo", async () => {
    const page = await openPage([]);
    const input = page.doc.getElementById("new-title");
    const form = page.doc.getElementById("add-form");
    expect(page.doc.getElementById("empty").hidden).toBe(false);
    input.value = " ";
    form.dispatch("submit");
    await settle();
    expect(page.banner.textContent).toBe("Title must not be empty");
    expect(input.value).toBe(" ");
    input.value = "milk";
    form.dispatch("submit");
    form.dispatch("submit");
    await settle();
    expect(page.store.list().map((t) => t.title)).toEqual(["milk"]);
    expect(input.value).toBe("");
    expect(page.banner.hidden).toBe(true);
    expect(page.doc.activeElement).toBe(input);
  });
});

describe("open summary", () => {
  test("follows every add, completion, reopening and deletion", async () => {
    const page = await openPage([]);
    expect(page.summary()).toBe("Nothing open");
    expect(page.doc.getElementById("empty").hidden).toBe(false);
    const seen: (string | null)[] = [];
    const step = async (act: () => void | Promise<void>) => {
      await act();
      await settle();
      seen.push(page.summary());
    };
    await step(() => page.add("Red"));
    await step(() => page.add("Blue"));
    await step(() => page.toggle(1));
    await step(() => page.toggle(1));
    await step(() => page.toggle(1));
    await step(() => page.control("delete-1").dispatch("click"));
    await step(() => page.control("delete-2").dispatch("click"));
    expect(seen).toEqual(["1 open", "2 open", "1 open", "2 open", "1 open", "1 open", "Nothing open"]);
  });

  test("stays hidden while loading and after a failed first load", async () => {
    const firstGet = deferred();
    const page = await openPage(["a"], (method) =>
      method === "GET" ? firstGet.promise.then(() => failure("Internal server error")) : undefined,
    );
    expect(page.summary()).toBeNull();
    firstGet.release();
    await settle();
    expect(page.banner.textContent).toBe("Internal server error");
    expect(page.summary()).toBeNull();
    expect(page.doc.getElementById("empty").hidden).toBe(true);
  });

  test("a rejected add keeps the confirmed summary until the next success", async () => {
    const page = await openPage(["Oak"]);
    await page.add("   ");
    expect(page.banner.textContent).toBe("Title must not be empty");
    expect(page.summary()).toBe("1 open");
    await page.add("Pine");
    expect(page.banner.hidden).toBe(true);
    expect(page.summary()).toBe("2 open");
  });

  test("a failed refresh keeps the confirmed summary until the next success", async () => {
    let failGet = false;
    const page = await openPage(["a", "b"], (method) =>
      method === "GET" && failGet ? Promise.resolve(failure("Temporary failure")) : undefined,
    );
    failGet = true;
    page.toggle(1);
    await settle();
    expect(page.banner.textContent).toBe("Temporary failure");
    expect(page.summary()).toBe("2 open");
    failGet = false;
    page.control("delete-2").dispatch("click");
    await settle();
    expect(page.banner.hidden).toBe(true);
    expect(page.summary()).toBe("Nothing open");
    expect(page.list.children).toHaveLength(1);
  });

  test("ignores a superseded response", async () => {
    const slowGet = deferred();
    let delayNextGet = false;
    const page = await openPage(["a", "b"], (method, _path, respond) => {
      if (method === "PATCH") delayNextGet = true;
      if (method !== "GET" || !delayNextGet) return undefined;
      delayNextGet = false;
      const snapshot = respond();
      return slowGet.promise.then(() => snapshot);
    });
    page.toggle(1);
    await settle();
    page.control("delete-2").dispatch("click");
    await settle();
    expect(page.summary()).toBe("Nothing open");
    slowGet.release();
    await settle();
    expect(page.summary()).toBe("Nothing open");
  });

  test("shows the supplied number and is omitted when the response has none", async () => {
    let extra: { openCount?: number } = { openCount: 7 };
    const page = await openPage(["a"], (method, _path, respond) =>
      method === "GET"
        ? respond().then(async (res) => {
            const { todos } = (await res.json()) as { todos: unknown[] };
            return Response.json({ todos, ...extra });
          })
        : undefined,
    );
    expect(page.summary()).toBe("7 open");
    extra = {};
    await page.add("b");
    expect(page.summary()).toBeNull();
    expect(page.list.children).toHaveLength(2);
    expect(page.banner.hidden).toBe(true);
  });
});
