import { DrizzleQueryError } from "drizzle-orm/errors";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { closeDatabase } from "@/server/db/client";
import { route } from "@/server/http/route";
import { refusal } from "./fixtures/http";

const log = vi.spyOn(console, "error").mockImplementation(() => undefined);
beforeEach(() => log.mockClear());
afterAll(async () => {
  log.mockRestore();
  await closeDatabase();
});

/** Everything the log would show, whatever shape it was given. */
const said = () => log.mock.calls.flat().map((part) => (part instanceof Error ? `${part.message} ${part.stack}` : JSON.stringify(part))).join("\n");
const failing = (error: unknown) =>
  route(async () => {
    throw error;
  })(new Request("http://test/api/v1/me", { method: "PATCH" }));

describe("the log of a failure", () => {
  const dropped = Object.assign(new Error("read ECONNRESET"), { code: "ECONNRESET" });
  const query = (cause?: Error) => new DrizzleQueryError("update users set name = $1 where email = $2", ["Ana Rivera", "ana@private.example"], cause);
  it.each([
    ["the connection dropped", query(dropped)],
    ["the connection ended without a code", query(new Error("Connection terminated unexpectedly"))],
    ["nothing says why", query()],
    ["another failure carries it", new Error(`could not save: ${query(dropped).message}`, { cause: query(dropped) })],
    ["the database refused it", query(Object.assign(new Error("duplicate"), { code: "23505", table: "users", detail: "(ana@private.example)" }))],
    ["something that is not an error was thrown", { note: "ana@private.example" }],
  ])("holds nothing a query was sent with when %s", async (_what, error) => {
    await refusal(await failing(error), 500, "internal_error");
    expect(log).toHaveBeenCalledTimes(1);
    for (const secret of ["Ana Rivera", "ana@", "update users", "params"]) expect(said()).not.toContain(secret);
  });

  it("still says what kind of failure it was", async () => {
    await failing(query(dropped));
    expect(said()).toContain("ECONNRESET");
    await failing(new Error("a mistake in the code"));
    expect(said()).toContain("a mistake in the code");
  });

  it("holds no query when the health check cannot reach the database", async () => {
    const before = process.env.DATABASE_URL;
    await closeDatabase();
    vi.resetModules();
    process.env.DATABASE_URL = "postgres://nobody:hidden-word@127.0.0.1:1/none";
    try {
      const { GET } = await import("@/app/api/v1/health/route");
      expect((await GET()).status).toBe(503);
      for (const secret of ["hidden-word", "select 1", "Failed query"]) expect(said()).not.toContain(secret);
    } finally {
      process.env.DATABASE_URL = before;
      vi.resetModules();
    }
  });
});
