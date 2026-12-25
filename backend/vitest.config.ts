import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: {
    alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) },
  },
  test: {
    environment: "node",
    env: {
      DATABASE_URL:
        process.env.DATABASE_URL ?? "postgres://velani_app:velani_app@localhost:5432/velani_test",
      AUTH_DATABASE_URL:
        process.env.AUTH_DATABASE_URL ?? "postgres://velani_auth:velani_auth@localhost:5432/velani_test",
      AUTH_SECRET: process.env.AUTH_SECRET ?? "test-only-secret-test-only-secret-0000",
      WEB_PROXY_SECRET: "test-only-proxy-secret-test-only-0000",
      MIGRATION_DATABASE_URL:
        process.env.MIGRATION_DATABASE_URL ??
        "postgres://postgres:postgres@localhost:5432/velani_test",
    },
    globalSetup: ["./tests/global-setup.ts"],
    // Tests share one database, so files run one after another.
    fileParallelism: false,
  },
});
