import { type Failure, fail } from "./failure";
import type { FlaggedChange, FlaggedPage, ReviewAPI } from "./review";
import type { Attempt } from "./salon";

/** Changes to review that answer from a script, by the server's own rules. Tests and the scenes use it. The app never does. */
export class ScriptedReview implements ReviewAPI {
  /** Every review that arrived, in order, whether or not it was a repeat. */
  readonly received: { changeId: string; note: string | undefined; attempt: Attempt }[] = [];
  readonly reviewed = new Set<string>();
  private readonly failures = new Map<"waiting" | "finish", Failure>();
  private held: Promise<void> | undefined;

  /** The newest first. */
  constructor(private changes: FlaggedChange[] = []) {}

  fail(call: "waiting" | "finish", failure: Failure): void {
    this.failures.set(call, failure);
  }

  succeed(call: "waiting" | "finish"): void {
    this.failures.delete(call);
  }

  /** Nothing answers from now on. */
  hold(): void {
    this.held = new Promise(() => {});
  }

  /** Another device sent a step that could not be applied. */
  add(change: FlaggedChange): void {
    this.changes = [change, ...this.changes];
  }

  async waiting(_businessId: string, limit: number, from?: string): Promise<FlaggedPage> {
    await this.answer("waiting");
    // The cursor names the last change of the page before, which may have been reviewed since.
    const start = this.changes.findIndex((change) => change.id === from) + 1;
    const rest = this.changes.slice(start).filter((change) => !this.reviewed.has(change.id));
    const items = rest.slice(0, limit);
    return { items, next: rest.length > limit ? items.at(-1)?.id : undefined };
  }

  async finish(changeId: string, note: string | undefined, _businessId: string, attempt: Attempt): Promise<void> {
    await this.answer("finish");
    this.received.push({ changeId, note, attempt });
    if (!this.changes.some((change) => change.id === changeId)) throw fail({ kind: "notFound" });
    // Whoever reviewed it first stays on the record, and a second review is no failure.
    this.reviewed.add(changeId);
  }

  private async answer(call: "waiting" | "finish"): Promise<void> {
    if (this.held) await this.held;
    const failure = this.failures.get(call);
    if (failure) throw fail(failure);
  }
}
