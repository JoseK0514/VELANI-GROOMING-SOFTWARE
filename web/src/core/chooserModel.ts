import type { SharedPlace, StaffName } from "./access";
import { pinDigits, pinLength } from "./accountModel";
import { type Failure, failureOf } from "./failure";
import { Model } from "./model";
import type { Session } from "./session";

export type PinProblem =
  | { kind: "offline" }
  | { kind: "noAnswer" }
  /** Five wrong tries in a row lock the person for 15 minutes. */
  | { kind: "wrongPin" }
  | { kind: "locked"; until?: Date };

/** On a shared device: the names, and then the PIN of whoever was tapped. */
export class ChooserModel extends Model {
  chosen: StaffName | undefined;
  pin = "";
  isChecking = false;
  problem: PinProblem | undefined;
  /** Counts the times the PIN was emptied for another try. */
  cleared = 0;

  constructor(
    private readonly session: Session,
    readonly place: SharedPlace,
    private readonly now: () => Date = () => new Date(),
    start: Partial<Pick<ChooserModel, "chosen" | "pin" | "isChecking" | "problem">> = {},
  ) {
    super();
    Object.assign(this, start);
  }

  isLocked(person: StaffName): boolean {
    return person.lockedUntil !== undefined && person.lockedUntil.getTime() > this.now().getTime();
  }

  choose(person: StaffName): void {
    this.chosen = person;
    this.pin = "";
    this.problem = this.isLocked(person) ? { kind: "locked", until: person.lockedUntil } : undefined;
    this.changed();
  }

  /** Back to the names. They are read again, because a lock may have ended or somebody may have made a PIN. */
  back(): void {
    if (this.isChecking) return;
    this.chosen = undefined;
    this.pin = "";
    this.problem = undefined;
    this.changed();
    void this.session.readNames();
  }

  get canType(): boolean {
    return !this.isChecking && this.problem?.kind !== "locked";
  }

  /** The fourth digit sends the PIN. */
  type(text: string): void {
    if (!this.canType) return;
    const digits = pinDigits(text);
    if (digits === this.pin) return;
    this.pin = digits;
    this.problem = undefined;
    this.changed();
    if (digits.length === pinLength) void this.enter();
  }

  async enter(): Promise<void> {
    const person = this.chosen;
    if (!person || !this.canType || this.pin.length !== pinLength) return;
    this.isChecking = true;
    this.problem = undefined;
    this.changed();
    try {
      await this.session.beforeSigningIn();
      const signedIn = await this.session.account.signInWithPin(person.memberId, this.pin);
      this.isChecking = false;
      this.pin = "";
      this.session.signedIn(signedIn);
    } catch (error) {
      const failure = failureOf(error);
      this.isChecking = false;
      this.pin = "";
      this.cleared += 1;
      if (failure.kind === "account" && failure.reason === "deviceNotShared") return this.session.readNames();
      this.problem = this.problemFrom(failure);
    }
    this.changed();
  }

  private problemFrom(failure: Failure): PinProblem {
    if (failure.kind === "account") return { kind: "wrongPin" };
    if (failure.kind === "offline") return { kind: "offline" };
    if (failure.kind === "wait") return { kind: "locked", until: failure.seconds === undefined ? undefined : new Date(this.now().getTime() + failure.seconds * 1000) };
    return { kind: "noAnswer" };
  }

  /** Somebody without a PIN, or who forgot theirs, signs in with their own email and makes one. */
  makePin(): void {
    this.session.openSignIn(true);
  }
}
