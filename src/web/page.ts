const STYLE = `
*, *::before, *::after { box-sizing: border-box; }
html { background: #f1efe5; color: #0b3327; }
body {
  margin: 0;
  font: 16px/1.5 system-ui, -apple-system, "Segoe UI", sans-serif;
  background: #f1efe5;
  color: #0b3327;
}
main { max-width: 40rem; margin: 0 auto; padding: 1.5rem 1rem; }
h1 { margin: 0 0 1rem; font-size: 1.75rem; font-weight: 600; }
button, input { font: inherit; color: #0b3327; border-radius: 0; }
input[type="text"], button {
  min-height: 2.75rem;
  border: 1px solid #0b3327;
  background: #f1efe5;
}
input[type="text"] { flex: 1 1 auto; min-width: 0; width: 100%; padding: 0.5rem 0.75rem; }
button { padding: 0.5rem 1rem; cursor: pointer; }
button:hover:not(:disabled) { background: #0b3327; color: #f1efe5; }
button:disabled { opacity: 0.55; cursor: not-allowed; }
input[type="checkbox"] {
  flex: none;
  width: 1.25rem;
  height: 1.25rem;
  margin: 0;
  border-radius: 0;
  accent-color: #0b3327;
}
:focus-visible { outline: 2px solid #0b3327; outline-offset: 2px; }
.add-form { display: flex; flex-wrap: wrap; gap: 0.5rem; align-items: flex-end; margin-bottom: 1rem; }
.add-form label { flex: 1 0 100%; font-weight: 600; }
.add-row { display: flex; gap: 0.5rem; width: 100%; }
.banner { border: 1px solid #0b3327; padding: 0.5rem 0.75rem; margin: 0 0 1rem; font-weight: 600; }
.banner[hidden], .status[hidden] { display: none; }
.status { margin: 0; padding: 0.75rem 0; }
.todo-list { list-style: none; margin: 0; padding: 0; border-top: 1px solid #0b3327; }
.todo-list li {
  display: flex;
  align-items: center;
  gap: 0.75rem;
  padding: 0.5rem 0;
  border-bottom: 1px solid #0b3327;
}
.todo-list label {
  display: flex;
  align-items: center;
  gap: 0.75rem;
  flex: 1 1 auto;
  min-width: 0;
  cursor: pointer;
}
.todo-title { overflow-wrap: anywhere; white-space: pre-wrap; }
.done .todo-title { text-decoration: line-through; }
.todo-list button { flex: none; }
.visually-hidden {
  position: absolute;
  width: 1px;
  height: 1px;
  overflow: hidden;
  clip-path: inset(50%);
  white-space: nowrap;
}
`;

const SCRIPT = `
(function () {
  "use strict";
  var form = document.getElementById("add-form");
  var input = document.getElementById("new-title");
  var submit = document.getElementById("add-submit");
  var banner = document.getElementById("error-banner");
  var loading = document.getElementById("loading");
  var empty = document.getElementById("empty");
  var list = document.getElementById("todo-list");
  var pendingFocus = null;

  function showError(message) {
    banner.textContent = message;
    banner.hidden = false;
  }

  function clearError() {
    banner.textContent = "";
    banner.hidden = true;
  }

  function request(method, path, body) {
    var init = { method: method, headers: {} };
    if (body !== undefined) {
      init.headers["content-type"] = "application/json";
      init.body = JSON.stringify(body);
    }
    return fetch(path, init).then(function (res) {
      if (res.ok) return res.status === 204 ? null : res.json();
      return res.json().then(
        function (data) {
          var message = data && typeof data.error === "string" && data.error ? data.error : "Request failed (" + res.status + ")";
          throw new Error(message);
        },
        function () { throw new Error("Request failed (" + res.status + ")"); }
      );
    });
  }

  function renderTodo(todo) {
    var item = document.createElement("li");
    if (todo.completed) item.className = "done";
    var label = document.createElement("label");
    var box = document.createElement("input");
    box.type = "checkbox";
    box.checked = todo.completed;
    box.setAttribute("data-focus-key", "toggle-" + todo.id);
    box.addEventListener("change", function () {
      box.disabled = true;
      pendingFocus = "toggle-" + todo.id;
      mutate("PATCH", "/api/todos/" + todo.id, { completed: box.checked }).then(null, function () {
        pendingFocus = null;
        box.checked = todo.completed;
        box.disabled = false;
        box.focus();
      });
    });
    var title = document.createElement("span");
    title.className = "todo-title";
    title.textContent = todo.title;
    label.appendChild(box);
    label.appendChild(title);
    var remove = document.createElement("button");
    remove.type = "button";
    remove.textContent = "Delete";
    remove.setAttribute("data-focus-key", "delete-" + todo.id);
    remove.setAttribute("aria-label", "Delete todo: " + todo.title);
    remove.addEventListener("click", function () {
      remove.disabled = true;
      pendingFocus = "delete-" + todo.id;
      mutate("DELETE", "/api/todos/" + todo.id).then(null, function () {
        pendingFocus = null;
        remove.disabled = false;
        remove.focus();
      });
    });
    item.appendChild(label);
    item.appendChild(remove);
    return item;
  }

  function render(todos) {
    var focusKey = pendingFocus;
    pendingFocus = null;
    list.replaceChildren.apply(list, todos.map(renderTodo));
    list.hidden = todos.length === 0;
    empty.hidden = todos.length !== 0;
    if (focusKey === null) return;
    var target = list.querySelector('[data-focus-key="' + focusKey + '"]');
    (target || input).focus();
  }

  function load() {
    return request("GET", "/api/todos").then(function (data) {
      loading.hidden = true;
      render(data.todos);
    }, function (err) {
      loading.hidden = true;
      showError(err.message);
    });
  }

  function mutate(method, path, body) {
    return request(method, path, body).then(function (result) {
      clearError();
      return load().then(function () { return result; });
    }, function (err) {
      showError(err.message);
      throw err;
    });
  }

  form.addEventListener("submit", function (event) {
    event.preventDefault();
    if (submit.disabled) return;
    submit.disabled = true;
    mutate("POST", "/api/todos", { title: input.value }).then(function () {
      input.value = "";
    }, function () {}).then(function () {
      submit.disabled = false;
      input.focus();
    });
  });

  load();
})();
`;

const PAGE = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Todos</title>
<style>${STYLE}</style>
</head>
<body>
<main>
<h1>Todos</h1>
<form id="add-form" class="add-form" aria-label="Add todo">
<label for="new-title">New todo</label>
<div class="add-row">
<input id="new-title" name="title" type="text" required maxlength="200" autocomplete="off">
<button id="add-submit" type="submit">Add</button>
</div>
</form>
<div id="error-banner" class="banner" role="alert" hidden></div>
<section aria-labelledby="list-heading">
<h2 id="list-heading" class="visually-hidden">Todo list</h2>
<p id="loading" class="status" role="status">Loading todos…</p>
<p id="empty" class="status" hidden>No todos yet</p>
<ul id="todo-list" class="todo-list" hidden></ul>
</section>
</main>
<script>${SCRIPT}</script>
</body>
</html>
`;

export function renderPage(): string {
  return PAGE;
}
