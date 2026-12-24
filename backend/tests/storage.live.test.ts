import { randomUUID } from "node:crypto";
import { DeleteObjectCommand, S3Client } from "@aws-sdk/client-s3";
import { afterAll, describe, expect, it } from "vitest";
import { fileKey, looksLike, opening, readAddress, uploadAddress } from "@/server/files/storage";

/**
 * The real bucket. These run only where the five FILES_ settings are present,
 * so the usual run and the public workflow skip them.
 */
const { FILES_ENDPOINT, FILES_REGION, FILES_BUCKET, FILES_ACCESS_KEY_ID, FILES_SECRET_ACCESS_KEY } = process.env;
const configured = Boolean(FILES_ENDPOINT && FILES_REGION && FILES_BUCKET && FILES_ACCESS_KEY_ID && FILES_SECRET_ACCESS_KEY);

const png = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, ...new Array(200).fill(3)]);
const written: string[] = [];
const place = () => {
  const key = fileKey(`test-${randomUUID()}`, "photo", randomUUID());
  written.push(key);
  return key;
};
const put = (url: string, headers: Record<string, string>, body: Uint8Array) => fetch(url, { method: "PUT", headers, body: new Blob([body.slice().buffer as ArrayBuffer]) });

describe.skipIf(!configured)("the real bucket", () => {
  afterAll(async () => {
    const client = new S3Client({
      endpoint: FILES_ENDPOINT!,
      region: FILES_REGION!,
      forcePathStyle: true,
      credentials: { accessKeyId: FILES_ACCESS_KEY_ID!, secretAccessKey: FILES_SECRET_ACCESS_KEY! },
    });
    for (const key of written) await client.send(new DeleteObjectCommand({ Bucket: FILES_BUCKET!, Key: key }));
  });

  it("takes the declared file once, and gives it back through an address that expires", async () => {
    const key = place();
    expect(await opening(key)).toBeUndefined();
    const upload = await uploadAddress(key, "image/png", png.length);
    expect((await put(upload.url, upload.headers, png)).status).toBe(200);

    const file = await opening(key);
    expect(file).toMatchObject({ contentType: "image/png", byteSize: png.length });
    expect(file!.bytes).toHaveLength(16);
    expect(looksLike(file!.contentType, file!.bytes)).toBe(true);

    // The same address takes nothing more, so a filed file cannot be replaced.
    expect((await put(upload.url, upload.headers, png)).status).toBe(412);

    const read = await readAddress(key);
    const fetched = await fetch(read.url);
    expect(fetched.status).toBe(200);
    expect(new Uint8Array(await fetched.arrayBuffer())).toEqual(png);
    // Without the signature there is nothing to see.
    expect((await fetch(read.url.split("?")[0]!)).status).toBe(403);
  }, 30_000);

  it("refuses a file of another type or size, or one sent without the write-once header", async () => {
    const key = place();
    const upload = await uploadAddress(key, "image/png", png.length);
    expect((await put(upload.url, { ...upload.headers, "Content-Type": "text/html" }, png)).status).toBe(403);
    expect((await put(upload.url, upload.headers, png.slice(0, 50))).status).toBe(403);
    expect((await put(upload.url, { "Content-Type": "image/png" }, png)).status).toBe(403);
    expect(await opening(key)).toBeUndefined();
  }, 30_000);
});
