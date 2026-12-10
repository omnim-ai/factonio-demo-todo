import { createTodoStore } from "./db/store";
import { createServer } from "./server/app";

const PORT_PATTERN = /^[0-9]{1,5}$/;
const rawPort = process.env.PORT ?? "3000";

if (!PORT_PATTERN.test(rawPort) || Number(rawPort) > 65535) {
  console.error("PORT must be an integer between 0 and 65535");
  process.exit(1);
}

const store = createTodoStore(process.env.TODO_DB_PATH ?? "./todos.db");
const server = createServer(store, { port: Number(rawPort) });
console.log(`Listening on http://localhost:${server.port}`);

for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.on(signal, () => {
    void server.stop();
    store.close();
    process.exit(0);
  });
}
