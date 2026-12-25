import { type Failure, failureOf } from "./failure";
import { newId } from "./http";
import type { Attempt } from "./salon";
import type { Session } from "./session";

/** What is on its way to the server. */
export type ClientsWork =
  | "addingClient"
  | "savingAnswers"
  | "addingPet"
  | "savingClient"
  | "savingContact"
  | "merging"
  | "signing"
  | "savingPet"
  | "addingAlert"
  | "removingAlert"
  | "savingPrices"
  | "savingNote"
  | "addingPhoto"
  | "addingDocument"
  | "reviewing";

/** A change that did not go through. */
export interface ClientsTrouble {
  work: ClientsWork;
  failure: Failure;
}

export type Sent<T> =
  /** The server confirmed it. */
  | { saved: T }
  /** Not saved. The reason is in `trouble`, and the same change can be sent again. */
  | "notSaved"
  /** Somebody else changed or removed it first. */
  | "overtaken";

/** The server answered and saved nothing. Sending the same thing later is a new try. */
export const isFinal = (failure: Failure): boolean => ["invalid", "refused", "conflict", "notFound", "moved"].includes(failure.kind);

/**
 * Sends one change at a time and remembers one that did not go through.
 *
 * Sending the same change again uses the same try, so the server applies it
 * once however often it arrives. A different change is a new try.
 */
export class ClientsSender {
  working: ClientsWork | undefined;
  trouble: ClientsTrouble | undefined;
  private unsent: { step: string; attempt: Attempt } | undefined;

  constructor(
    private readonly session: Session,
    private readonly now: () => Date,
    private readonly changed: () => void,
  ) {}

  async send<T>(work: ClientsWork, step: unknown, run: (attempt: Attempt) => Promise<T>): Promise<Sent<T>> {
    // A second press while the first is on its way does nothing.
    if (this.working !== undefined) return "notSaved";
    const written = JSON.stringify(step);
    const attempt = this.unsent?.step === written ? this.unsent.attempt : { key: newId(), at: this.now() };
    this.working = work;
    this.trouble = undefined;
    this.changed();
    try {
      const saved = await run(attempt);
      this.unsent = undefined;
      return { saved };
    } catch (error) {
      const failure = failureOf(error);
      if (failure.kind === "signedOut") {
        this.session.expire();
        return "notSaved";
      }
      this.trouble = { work, failure };
      this.unsent = isFinal(failure) ? undefined : { step: written, attempt };
      return failure.kind === "conflict" || failure.kind === "notFound" ? "overtaken" : "notSaved";
    } finally {
      this.working = undefined;
      this.changed();
    }
  }

  /** Shows a change as on its way while the page it starts from is still being read. */
  async waitFor(work: ClientsWork, reading: Promise<void> | undefined): Promise<void> {
    if (!reading || this.working !== undefined) return;
    this.working = work;
    this.changed();
    await reading;
    this.working = undefined;
  }

  /** Forgets what went wrong, when the person closes the dialog it came from. */
  dismiss(): void {
    this.trouble = undefined;
    this.changed();
  }
}

/**
 * Reads a page, and reads it again after a change. A read that was already on
 * its way may have left before the change, so the next one starts after it.
 */
export class PageReader {
  private running: Promise<void> | undefined;
  /** The read that follows the last change, until it ends. */
  afterChange: Promise<void> | undefined;

  constructor(private readonly read: () => Promise<void>) {}

  load(): Promise<void> {
    this.running ??= this.read().finally(() => {
      this.running = undefined;
    });
    return this.running;
  }

  again(): Promise<void> {
    const next = (async () => {
      if (this.running) await this.running;
      await this.load();
    })().finally(() => {
      if (this.afterChange === next) this.afterChange = undefined;
    });
    this.afterChange = next;
    return next;
  }
}
