import { and, eq, inArray, sql } from "drizzle-orm";
import { prune } from "@/server/auth/throttle";
import { salonsToErase, withBusiness } from "@/server/db/client";
import * as s from "@/server/db/schema";
import { filesUnder, removeFile, requireStorage, type StoredFile } from "@/server/files/storage";
import { isId, loggable } from "@/server/http/route";

/**
 * What the server does once a day, when a scheduler calls it. Each part can
 * stop at any point and run again the next day, and one that fails does not
 * keep the others waiting: the whole job runs, and then fails, so that the
 * scheduler shows it. Nothing here switches a schedule on
 * (docs/environments.md).
 */
export interface DailyResult {
  erasedSalons: number;
  /** Files that were uploaded, never put on a record and then forgotten. */
  forgottenFiles: number;
}

export async function daily(): Promise<DailyResult> {
  const failed: string[] = [];
  /** Runs one piece. A failure is logged, by the salon's id at most, and remembered. */
  const attempt = async <T>(what: string, work: () => Promise<T>): Promise<T | undefined> => {
    try {
      return await work();
    } catch (error) {
      console.error(`daily job: ${what} failed`, loggable(error));
      failed.push(what);
      return undefined;
    }
  };

  let erasedSalons = 0;
  for (const businessId of (await attempt("finding closed salons", salonsToErase)) ?? []) {
    if (await attempt(`erasing salon ${businessId}`, () => eraseSalon(businessId))) erasedSalons++;
  }
  const forgottenFiles = (await attempt("removing forgotten files", () => removeForgottenFiles())) ?? 0;
  await attempt("pruning sign-in records", prune);
  if (failed.length > 0) throw new Error(`daily job: ${failed.length} of its parts failed`);
  return { erasedSalons, forgottenFiles };
}

/**
 * Erases one salon that closed more than 30 days ago: its files first and
 * then every row. While the rows are there, a run that stopped halfway finds
 * the salon again. The database decides which salons those are, and checks it
 * once more before it erases one.
 */
async function eraseSalon(businessId: string): Promise<boolean> {
  // Without the storage its files would be left behind with nothing to find them by.
  requireStorage();
  for await (const files of filesUnder(`${businessId}/`)) {
    for (const { key } of files) await removeFile(key);
  }
  return withBusiness(businessId, async (tx) => {
    const { rows } = await tx.execute<{ erased: boolean }>(sql`select erase_salon(${businessId}) as erased`);
    return rows[0]!.erased;
  });
}

const days = 24 * 60 * 60 * 1000;
/** Longer than any app waits before it files what it uploaded. */
const forgottenAfter = 7 * days;

/**
 * Removes uploads that no record took in seven days. Only a file under the id
 * of a salon in this database is touched, so a bucket that holds anything
 * else, or another environment's files, is safe.
 */
export async function removeForgottenFiles(now = Date.now()): Promise<number> {
  requireStorage();
  let removed = 0;
  for await (const page of filesUnder("")) {
    const bySalon = new Map<string, StoredFile[]>();
    for (const file of page) {
      const [salon, folder, name, ...more] = file.key.split("/");
      const isUpload = isId(salon) && ["documents", "photos", "signatures"].includes(folder ?? "") && isId(name) && more.length === 0;
      if (isUpload && now - file.savedAt.getTime() > forgottenAfter) bySalon.set(salon, [...(bySalon.get(salon) ?? []), file]);
    }
    for (const [businessId, files] of bySalon) {
      for (const key of await unfiled(businessId, files.map((file) => file.key))) {
        await removeFile(key);
        removed++;
      }
    }
  }
  return removed;
}

/** Which of these files no record of the salon names. None when the salon is not in this database. */
function unfiled(businessId: string, keys: string[]): Promise<string[]> {
  return withBusiness(businessId, async (tx) => {
    const [salon] = await tx.select({ id: s.businesses.id }).from(s.businesses).where(eq(s.businesses.id, businessId));
    if (!salon) return [];
    const filed = new Set<string | null>();
    for (const table of [s.documents, s.photos, s.agreementSignatures]) {
      const rows = await tx
        .select({ key: table.fileKey })
        .from(table)
        .where(and(eq(table.businessId, businessId), inArray(table.fileKey, keys)));
      for (const row of rows) filed.add(row.key);
    }
    return keys.filter((key) => !filed.has(key));
  });
}
