/** @type {import('dependency-cruiser').IConfiguration} */
module.exports = {
  forbidden: [
    {
      name: "domain-no-io",
      comment: "src/domain is the pure core: no runtime or Node core modules (bun:*, node:*, fs, ...).",
      severity: "error",
      from: { path: "^src/domain" },
      to: { dependencyTypes: ["core"] },
    },
    {
      name: "domain-self-contained",
      comment: "src/domain is the pure core: no imports from outside src/domain (packages, Bun types, other layers).",
      severity: "error",
      from: { path: "^src/domain" },
      to: { pathNot: "^src/domain" },
    },
    {
      name: "domain-pure",
      comment: "src/domain must not depend on adapters or the entrypoint.",
      severity: "error",
      from: { path: "^src/domain" },
      to: { path: "^src/(db|server|web|index)" },
    },
    {
      name: "db-no-upward",
      comment: "The SQLite adapter must not depend on HTTP, web or the entrypoint.",
      severity: "error",
      from: { path: "^src/db" },
      to: { path: "^src/(server|web|index)" },
    },
    {
      name: "web-no-data",
      comment: "The web page must not depend on the store, server or entrypoint.",
      severity: "error",
      from: { path: "^src/web" },
      to: { path: "^src/(db|server|index)" },
    },
    {
      name: "no-circular",
      severity: "error",
      from: {},
      to: { circular: true },
    },
    {
      name: "not-to-unresolvable",
      severity: "error",
      from: {},
      to: { couldNotResolve: true },
    },
  ],
  options: {
    doNotFollow: { path: "node_modules" },
    tsConfig: { fileName: "tsconfig.json" },
    tsPreCompilationDeps: true,
  },
};
