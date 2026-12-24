import { isId } from "@/server/http/route";
import { invalid } from "./scope";

/**
 * Where a page of a list ordered by a moment left off: the moment to the
 * microsecond and the row's id, so a page boundary never skips or repeats a
 * row. A cursor the app did not get from the list is refused.
 */
export function readMomentCursor(cursor: string): { at: string; id: string } {
  try {
    const [at, id] = JSON.parse(Buffer.from(cursor, "base64url").toString("utf8")) as [unknown, unknown];
    if (
      typeof at === "string" &&
      /^(19|20|21)\d\d-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{6}Z$/.test(at) &&
      // A day that does not exist, such as February 30, parses and then rolls over.
      new Date(at).toISOString().slice(0, 19) === at.slice(0, 19) &&
      isId(id as string | undefined)
    ) {
      return { at, id: (id as string).toLowerCase() };
    }
  } catch {
    // Falls through to the refusal.
  }
  throw invalid("cursor");
}

export const momentCursor = (at: string, id: string): string => Buffer.from(JSON.stringify([at, id])).toString("base64url");
