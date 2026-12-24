import { afterAll, describe, expect, it } from "vitest";
import { GET } from "@/app/api/v1/health/route";
import { healthSchema } from "@/contract/schemas";
import { closeDatabase } from "@/server/db/client";

afterAll(closeDatabase);

describe("GET /api/v1/health", () => {
  it("answers ok when the database is reachable", async () => {
    const response = await GET();
    expect(response.status).toBe(200);
    expect(healthSchema.parse(await response.json())).toEqual({ status: "ok" });
  });
});
