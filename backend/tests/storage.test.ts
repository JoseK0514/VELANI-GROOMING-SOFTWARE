import { S3Client } from "@aws-sdk/client-s3";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { Refusal } from "@/server/http/problem";

/**
 * The storage layer itself, without a bucket: what an address signs, and what
 * each answer of the storage turns into. The keys here are made up.
 */
let storage: typeof import("@/server/files/storage");

beforeAll(async () => {
  vi.stubEnv("FILES_ENDPOINT", "https://storage.test");
  vi.stubEnv("FILES_REGION", "us-east-1");
  vi.stubEnv("FILES_BUCKET", "salon-files");
  vi.stubEnv("FILES_ACCESS_KEY_ID", "made-up-id");
  vi.stubEnv("FILES_SECRET_ACCESS_KEY", "made-up-secret");
  storage = await import("@/server/files/storage");
});
afterEach(() => vi.restoreAllMocks());

const failing = (error: object) => vi.spyOn(S3Client.prototype, "send").mockRejectedValue(Object.assign(new Error("refused"), error) as never);

describe("an address to send a file", () => {
  it("signs the type, the exact size and the write-once rule, and nothing about the body", async () => {
    const upload = await storage.uploadAddress("salon/photos/one", "image/png", 2048);
    const url = new URL(upload.url);
    expect(url.origin + url.pathname).toBe("https://storage.test/salon-files/salon/photos/one");
    expect(url.searchParams.get("X-Amz-SignedHeaders")).toBe("content-length;content-type;host;if-none-match");
    expect(url.searchParams.get("X-Amz-Expires")).toBe("600");
    // A checksum here would be the checksum of an empty body, which no file matches.
    expect([...url.searchParams.keys()].filter((name) => !name.startsWith("X-Amz-") && name !== "x-id")).toEqual([]);
    expect([...url.searchParams.keys()].some((name) => /checksum/i.test(name))).toBe(false);
    expect(upload.headers).toEqual({ "Content-Type": "image/png", "If-None-Match": "*" });
    expect(upload.url).not.toContain("made-up-secret");
  });
});

describe("an address to fetch a file", () => {
  it("works for five minutes", async () => {
    const read = await storage.readAddress("salon/photos/one");
    const url = new URL(read.url);
    expect(url.pathname).toBe("/salon-files/salon/photos/one");
    expect(url.searchParams.get("X-Amz-Expires")).toBe("300");
    expect(url.searchParams.get("X-Amz-SignedHeaders")).toBe("host");
  });
});

describe("looking at a stored file", () => {
  it("finds no file only when the storage says this file is not there", async () => {
    failing({ name: "NoSuchKey", $metadata: { httpStatusCode: 404 } });
    expect(await storage.opening("salon/photos/one")).toBeUndefined();
  });

  it.each([
    ["a bucket that does not exist", { name: "NoSuchBucket", $metadata: { httpStatusCode: 404 } }],
    ["a key the storage refuses", { name: "AccessDenied", $metadata: { httpStatusCode: 403 } }],
    ["a storage that is down", { name: "InternalError", $metadata: { httpStatusCode: 500 } }],
    ["a storage that does not answer in time", { name: "TimeoutError" }],
  ])("reports %s as storage not answering, never as a file that was not uploaded", async (_what, error) => {
    failing(error);
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const refused = await storage.opening("salon/photos/one").catch((caught: unknown) => caught);
    expect(refused).toBeInstanceOf(Refusal);
    expect(refused).toMatchObject({ status: 503, code: "service_unavailable" });
  });

  it("gives up on a storage that does not answer within seconds", async () => {
    const send = vi.spyOn(S3Client.prototype, "send").mockRejectedValue(Object.assign(new Error("x"), { name: "NoSuchKey" }) as never);
    await storage.opening("salon/photos/one");
    const client = send.mock.contexts[0] as S3Client;
    expect(await client.config.maxAttempts()).toBe(2);
    const handler = client.config.requestHandler as unknown as { configProvider: Promise<{ connectionTimeout?: number; requestTimeout?: number }> };
    expect(await handler.configProvider).toMatchObject({ connectionTimeout: 1000, requestTimeout: 3000 });
  });
});
