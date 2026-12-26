import { DeleteObjectCommand, GetObjectCommand, ListObjectsV2Command, PutObjectCommand, S3Client } from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { env } from "@/server/env";
import { Refusal } from "@/server/http/problem";

/**
 * The salon's files: documents, photos and signatures. They sit in one
 * private bucket that nothing reads or writes without an address signed
 * here. The API never carries the bytes: the app sends them to an address
 * that takes one file, and fetches them from an address that soon expires.
 */

export type FilePurpose = "document" | "photo" | "signature";

/** How long an address to send a file stays open, and one to fetch a file. */
const uploadSeconds = 600;
const readSeconds = 300;

/** Enough of a file's start to tell what it is. */
const openingBytes = 16;

let cached: { client: S3Client; bucket: string } | undefined;

function storage(): { client: S3Client; bucket: string } {
  if (cached) return cached;
  const {
    FILES_ENDPOINT: endpoint,
    FILES_REGION: region,
    FILES_BUCKET: bucket,
    FILES_ACCESS_KEY_ID: accessKeyId,
    FILES_SECRET_ACCESS_KEY: secretAccessKey,
  } = env();
  if (!endpoint || !region || !bucket || !accessKeyId || !secretAccessKey) {
    throw new Refusal(503, "service_unavailable", { detail: "file storage is not configured" });
  }
  cached = {
    client: new S3Client({
      endpoint,
      region,
      forcePathStyle: true,
      credentials: { accessKeyId, secretAccessKey },
      // Without this the address to send a file would carry the checksum of
      // an empty body, which no real file matches.
      requestChecksumCalculation: "WHEN_REQUIRED",
      responseChecksumValidation: "WHEN_REQUIRED",
      // A record waits on the storage while it holds a database connection,
      // so the wait is short and tried twice at most.
      requestHandler: { connectionTimeout: 1000, requestTimeout: 3000 },
      maxAttempts: 2,
    }),
    bucket,
  };
  return cached;
}

/** Refuses before any work is done when no file could be stored or fetched. */
export function requireStorage(): void {
  storage();
}

/**
 * Where a file sits. The salon comes first, so one salon's files are never
 * under another's name, and the purpose is part of the name, so a file sent
 * as a photo cannot be filed as a signature.
 */
export const fileKey = (businessId: string, purpose: FilePurpose, uploadId: string): string =>
  `${businessId}/${purpose}s/${uploadId}`;

export interface UploadAddress {
  url: string;
  /** Headers the app must send with the file, exactly. */
  headers: Record<string, string>;
  expiresAt: Date;
}

/**
 * An address that takes one file, once. The content type, the exact size and
 * the write-once rule are part of what is signed, so the storage refuses a
 * file of another type or size, and refuses to replace a file that is there.
 */
export async function uploadAddress(key: string, contentType: string, byteSize: number): Promise<UploadAddress> {
  const { client, bucket } = storage();
  const url = await getSignedUrl(
    client,
    new PutObjectCommand({ Bucket: bucket, Key: key, ContentType: contentType, ContentLength: byteSize, IfNoneMatch: "*" }),
    {
      expiresIn: uploadSeconds,
      signableHeaders: new Set(["content-type", "content-length", "if-none-match"]),
      unhoistableHeaders: new Set(["if-none-match"]),
    },
  );
  return {
    url,
    headers: { "Content-Type": contentType, "If-None-Match": "*" },
    expiresAt: new Date(Date.now() + uploadSeconds * 1000),
  };
}

/** An address to fetch one file, for a few minutes. */
export async function readAddress(key: string): Promise<{ url: string; expiresAt: Date }> {
  const { client, bucket } = storage();
  const url = await getSignedUrl(client, new GetObjectCommand({ Bucket: bucket, Key: key }), { expiresIn: readSeconds });
  return { url, expiresAt: new Date(Date.now() + readSeconds * 1000) };
}

export interface Opening {
  contentType: string;
  byteSize: number;
  /** The first bytes of the file. */
  bytes: Uint8Array;
}

/** The start of a stored file and what the storage knows about it. Nothing when no file is there. */
export async function opening(key: string): Promise<Opening | undefined> {
  const { client, bucket } = storage();
  try {
    const found = await client.send(
      new GetObjectCommand({ Bucket: bucket, Key: key, Range: `bytes=0-${openingBytes - 1}` }),
    );
    const total = Number(found.ContentRange?.split("/")[1]);
    return {
      contentType: found.ContentType ?? "",
      byteSize: Number.isFinite(total) ? total : (found.ContentLength ?? 0),
      bytes: (await found.Body?.transformToByteArray()) ?? new Uint8Array(),
    };
  } catch (error) {
    // Only the storage saying that this file is not there means no file. A
    // wrong bucket, a refused key or an outage must not read as "never
    // uploaded", which the app would take as final.
    if ((error as { name?: string }).name === "NoSuchKey") return undefined;
    console.error("file storage did not answer", (error as { name?: string }).name);
    throw new Refusal(503, "service_unavailable", { detail: "file storage did not answer" });
  }
}

export interface StoredFile {
  key: string;
  savedAt: Date;
}

/** Every stored file whose name begins this way, a page at a time. */
export async function* filesUnder(prefix: string): AsyncGenerator<StoredFile[]> {
  const { client, bucket } = storage();
  let next: string | undefined;
  do {
    const page = await client.send(
      new ListObjectsV2Command({ Bucket: bucket, Prefix: prefix, ...(next ? { ContinuationToken: next } : {}) }),
    );
    yield (page.Contents ?? []).flatMap(({ Key: key, LastModified: savedAt }) => (key && savedAt ? [{ key, savedAt }] : []));
    next = page.IsTruncated ? page.NextContinuationToken : undefined;
  } while (next);
}

/** Removes one file for good. A file that is already gone is no error. */
export async function removeFile(key: string): Promise<void> {
  const { client, bucket } = storage();
  await client.send(new DeleteObjectCommand({ Bucket: bucket, Key: key }));
}

const starts = (bytes: Uint8Array, ...expected: number[]) => expected.every((byte, index) => bytes[index] === byte);
const text = (bytes: Uint8Array, from: number, to: number) => String.fromCharCode(...bytes.slice(from, to));
const heicBrands = ["heic", "heix", "hevc", "hevx", "heim", "heis", "mif1", "msf1"];

/** Whether a file starts the way a file of its type does. A name or a header can say anything. */
export function looksLike(contentType: string, bytes: Uint8Array): boolean {
  switch (contentType) {
    case "image/jpeg":
      return starts(bytes, 0xff, 0xd8, 0xff);
    case "image/png":
      return starts(bytes, 0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a);
    case "application/pdf":
      return text(bytes, 0, 5) === "%PDF-";
    case "image/heic":
      return text(bytes, 4, 8) === "ftyp" && heicBrands.includes(text(bytes, 8, 12));
    default:
      return false;
  }
}
