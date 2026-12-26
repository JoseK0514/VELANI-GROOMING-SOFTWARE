import { type Failure, failureOf } from "./failure";
import { newId } from "./http";
import { Model } from "./model";
import type { Session } from "./session";
import { codeDigits, type SignInProblem, SignInModel, signInProblem } from "./signInModel";

/** The person closed "Confirm it's you" without confirming. Nothing was sent, and nothing went wrong. */
export class NotConfirmed extends Error {}

export type IdentityWork = "sendingCode" | "checking";

/**
 * "Confirm it's you", for the changes the server makes only for somebody who
 * just proved who they are. It runs the change, asks when the server wants a
 * proof, and then runs the same change again with what was typed.
 */
export class IdentityGate extends Model {
  isOpen = false;
  way: "password" | "code" = "password";
  hasPassword = false;
  password = "";
  code = "";
  /** Whether a code is on its way, so there is something to type. */
  isSent = false;
  work: IdentityWork | undefined;
  problem: SignInProblem | undefined;
  failed: IdentityWork | undefined;
  cleared = 0;
  private answer: ((isConfirmed: boolean) => void) | undefined;

  constructor(
    private readonly session: Session,
    start: Partial<Pick<IdentityGate, "isOpen" | "way" | "hasPassword" | "password" | "code" | "isSent" | "work" | "problem" | "failed">> = {},
  ) {
    super();
    Object.assign(this, start);
  }

  get address(): string {
    return this.session.person?.email ?? "";
  }

  async run<T>(change: () => Promise<T>): Promise<T> {
    for (;;) {
      try {
        return await change();
      } catch (error) {
        const failure = failureOf(error);
        if (failure.kind !== "account" || failure.reason !== "identityNeeded") throw error;
      }
      if (!(await this.ask())) throw new NotConfirmed();
    }
  }

  private async ask(): Promise<boolean> {
    // Without an answer the code still works: everybody has an email.
    const security = await this.session.account.security().catch(() => undefined);
    this.hasPassword = security?.hasPassword ?? false;
    this.way = this.hasPassword ? "password" : "code";
    this.password = "";
    this.code = "";
    this.isSent = false;
    this.problem = undefined;
    this.isOpen = true;
    this.changed();
    return new Promise((resolve) => {
      this.answer = resolve;
    });
  }

  get canAct(): boolean {
    if (this.work !== undefined) return false;
    if (this.way === "password") return this.password !== "";
    return !this.isSent || (this.code.length === SignInModel.codeLength && this.problem?.kind !== "tooManyTries");
  }

  typePassword(text: string): void {
    if (text === this.password) return;
    this.password = text;
    this.problem = undefined;
    this.changed();
  }

  typeCode(text: string): void {
    const digits = codeDigits(text);
    if (digits === this.code) return;
    this.code = digits;
    if (this.problem?.kind !== "tooManyTries") this.problem = undefined;
    this.changed();
  }

  turnTo(way: "password" | "code"): void {
    if (this.work !== undefined) return;
    this.way = way;
    this.password = "";
    this.code = "";
    this.isSent = false;
    this.problem = undefined;
    this.changed();
  }

  /** The sheet's one main button: sends the code, or checks what was typed. */
  act(): Promise<void> {
    return this.way === "code" && !this.isSent ? this.sendCode() : this.confirm();
  }

  async sendCode(): Promise<void> {
    if (this.work !== undefined) return;
    await this.doing("sendingCode", async () => {
      await this.session.account.sendIdentityCode();
      this.isSent = true;
      this.code = "";
      this.cleared += 1;
    });
  }

  private async confirm(): Promise<void> {
    if (!this.canAct) return;
    const isConfirmed = await this.doing("checking", () => this.session.account.confirmIdentity(this.way === "password" ? { password: this.password } : { code: this.code }));
    if (isConfirmed) this.close(true);
  }

  private async doing(work: IdentityWork, ask: () => Promise<void>): Promise<boolean> {
    this.work = work;
    this.problem = undefined;
    this.changed();
    try {
      await ask();
      return true;
    } catch (error) {
      const failure = failureOf(error);
      if (failure.kind === "signedOut") {
        this.close(false);
        this.session.expire();
        return false;
      }
      this.problem = signInProblem(failure);
      this.failed = work;
      if (this.problem.kind === "wrongPassword") this.password = "";
      if (this.problem.kind === "wrongCode" || this.problem.kind === "tooManyTries") this.code = "";
      this.cleared += 1;
      return false;
    } finally {
      this.work = undefined;
      this.changed();
    }
  }

  cancel(): void {
    if (this.work === undefined) this.close(false);
  }

  private close(isConfirmed: boolean): void {
    this.isOpen = false;
    this.password = "";
    this.code = "";
    const answer = this.answer;
    this.answer = undefined;
    this.changed();
    answer?.(isConfirmed);
  }
}

/** A change to the account that did not go through. */
export interface AccountTrouble<W extends string> {
  work: W;
  failure: Failure;
}

/** Whether the change may have arrived without its answer coming back. */
export const isUnsure = (failure: Failure): boolean => failure.kind === "noAnswer" || failure.kind === "unexpected";

/**
 * One change to the account at a time: what is on its way, what went wrong and
 * what was saved. Nothing says it is saved before the server does.
 */
export abstract class AccountErrands<W extends string> extends Model {
  trouble: AccountTrouble<W> | undefined;
  saved: W | undefined;
  readonly gate: IdentityGate;
  private running: W | undefined;
  private readonly attempts = new Map<string, string>();

  constructor(protected readonly session: Session) {
    super();
    this.gate = new IdentityGate(session);
  }

  /** What is on its way to the server. Nothing is while the person is asked who they are. */
  get working(): W | undefined {
    return this.gate.isOpen ? undefined : this.running;
  }

  get isBusy(): boolean {
    return this.running !== undefined;
  }

  /** For scenes. */
  pose(some: { working?: W; trouble?: AccountTrouble<W>; saved?: W }): this {
    this.running = some.working;
    this.trouble = some.trouble;
    this.saved = some.saved;
    return this;
  }

  /** Forgets what went wrong and what was saved, when its dialog closes. */
  settle(): void {
    if (this.trouble === undefined && this.saved === undefined) return;
    this.trouble = undefined;
    this.saved = undefined;
    this.changed();
  }

  /** The same change sent again after a lost answer is the same try, so the server applies it once. */
  protected keyFor(change: string): string {
    const key = this.attempts.get(change) ?? newId();
    this.attempts.set(change, key);
    return key;
  }

  /** Whether the last try of this work may have arrived without its answer. */
  protected mayBeDone(work: W): boolean {
    return this.trouble?.work === work && isUnsure(this.trouble.failure);
  }

  protected async run<T>(work: W, change: () => Promise<T>): Promise<{ answer: T } | undefined> {
    // A second press while the first is on its way does nothing.
    if (this.running !== undefined) return undefined;
    this.running = work;
    this.trouble = undefined;
    this.saved = undefined;
    this.changed();
    try {
      const answer = await this.gate.run(change);
      this.attempts.clear();
      this.saved = work;
      return { answer };
    } catch (error) {
      if (error instanceof NotConfirmed) return undefined;
      const failure = failureOf(error);
      if (failure.kind === "signedOut") this.session.expire();
      else {
        this.trouble = { work, failure };
        if (!isUnsure(failure)) this.attempts.clear();
      }
      return undefined;
    } finally {
      this.running = undefined;
      this.changed();
    }
  }
}
