import type { Memory } from "./memory";
import type { KeptPrice } from "./priceDraft";
import type { Plan } from "./paymentsModel";
import type { KeptStep } from "./visitModel";

/** What a visit has under way that the server has not confirmed: a price being agreed, a step with no answer, a pickup saved in part. */
export interface UnfinishedVisit {
  price?: KeptPrice;
  step?: KeptStep;
  /** The times in it are text once they were written down. */
  money?: Plan;
}

interface Kept {
  person: string;
  /** By salon and visit. `at` is when it was last touched. */
  visits: Record<string, UnfinishedVisit & { at: number }>;
}

/** One key, so that signing out forgets everything at once. The session does it. */
export const unfinishedKey = "unfinishedVisits";

/** After this long the visit is over, and what was left on this device about it is of no use. */
const keptForMs = 48 * 3_600_000;

/**
 * What is under way on the visits, kept on this device for the person who is
 * signed in, so that opening another visit, closing the app or losing the
 * connection does not lose it. Nobody else who signs in here can read it.
 */
export class Unfinished {
  constructor(
    private readonly memory: Memory,
    private readonly person: string,
    private readonly businessId: string,
    private readonly now: () => Date = () => new Date(),
    /** Whether that person is still signed in. An answer that comes after they left writes nothing down. */
    private readonly isHere: () => boolean = () => true,
  ) {}

  read(visitId: string): UnfinishedVisit {
    return this.all().visits[this.name(visitId)] ?? {};
  }

  /** Replaces one part. Undefined forgets it. */
  write<K extends keyof UnfinishedVisit>(visitId: string, part: K, value: UnfinishedVisit[K]): void {
    if (!this.isHere()) return;
    const kept = this.all();
    const name = this.name(visitId);
    const before = kept.visits[name];
    if (value === undefined && before?.[part] === undefined) return;
    const after = { ...before, [part]: value, at: this.now().getTime() };
    if (after.price || after.step || after.money) kept.visits[name] = after;
    else delete kept.visits[name];
    if (Object.keys(kept.visits).length === 0) this.memory.forget(unfinishedKey);
    else this.memory.write(unfinishedKey, JSON.stringify(kept));
  }

  private name(visitId: string): string {
    return `${this.businessId}/${visitId}`;
  }

  private all(): Kept {
    const none: Kept = { person: this.person, visits: {} };
    const written = this.memory.read(unfinishedKey);
    if (!written) return none;
    try {
      const kept = JSON.parse(written) as Kept;
      if (kept.person !== this.person || typeof kept.visits !== "object") throw new Error("someone else's");
      const oldest = this.now().getTime() - keptForMs;
      for (const [name, one] of Object.entries(kept.visits)) if (!(one.at > oldest)) delete kept.visits[name];
      return kept;
    } catch {
      this.memory.forget(unfinishedKey);
      return none;
    }
  }
}
