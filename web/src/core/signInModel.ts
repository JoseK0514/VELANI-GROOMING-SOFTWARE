import type { Failure } from "./failure";
import { failureOf } from "./failure";
import { Model } from "./model";
import type { Session } from "./session";
import { currentLanguage, type Language } from "./words";

export type SignInStep = "email" | "code";
export type SignInWork = "sendingCode" | "checkingCode";

export type SignInProblem =
  | { kind: "offline" }
  | { kind: "noAnswer" }
  | { kind: "emailRefused" }
  | { kind: "wrongCode" }
  /** The code stopped working. Only a new code helps. */
  | { kind: "tooManyTries" }
  /** Too many requests. Minutes to wait, when the server said. */
  | { kind: "wait"; minutes?: number };

export function signInProblem(failure: Failure): SignInProblem {
  switch (failure.kind) {
    case "offline":
      return { kind: "offline" };
    case "wrongCode":
      return { kind: "wrongCode" };
    case "tooManyTries":
      return { kind: "tooManyTries" };
    case "invalid":
      return { kind: "emailRefused" };
    case "wait":
      return { kind: "wait", minutes: failure.seconds === undefined ? undefined : Math.max(1, Math.ceil(failure.seconds / 60)) };
    default:
      return { kind: "noAnswer" };
  }
}

/** The two steps of signing in: ask for a code, then enter it. */
export class SignInModel extends Model {
  static readonly codeLength = 8;

  email = "";
  code = "";
  step: SignInStep = "email";
  work: SignInWork | undefined;
  problem: SignInProblem | undefined;
  /** What the person was doing when the problem happened. */
  failed: SignInWork | undefined;
  /** True after "Send a new code", so the text says the earlier code stopped working. */
  resent = false;

  constructor(
    private readonly session: Session,
    private readonly language: Language = currentLanguage(),
    start: Partial<Pick<SignInModel, "email" | "code" | "step" | "work" | "problem" | "failed" | "resent">> = {},
  ) {
    super();
    Object.assign(this, start);
  }

  /** The email without the spaces a keyboard adds around it. */
  get address(): string {
    return this.email.trim();
  }

  get canSendCode(): boolean {
    return this.work === undefined && looksLikeEmail(this.address);
  }

  get canSignIn(): boolean {
    return this.work === undefined && this.code.length === SignInModel.codeLength && this.problem?.kind !== "tooManyTries";
  }

  typeEmail(text: string): void {
    if (text === this.email) return;
    this.email = text;
    this.problem = undefined;
    this.changed();
  }

  /** Keeps digits only, and no more than the code holds. */
  typeCode(text: string): void {
    const digits = text.replace(/[^0-9]/g, "").slice(0, SignInModel.codeLength);
    if (digits === this.code) return;
    this.code = digits;
    if (this.problem?.kind === "wrongCode") this.problem = undefined;
    this.changed();
  }

  sendCode(): Promise<void> {
    return this.requestCode(false);
  }

  sendNewCode(): Promise<void> {
    return this.requestCode(true);
  }

  async signIn(): Promise<void> {
    if (!this.canSignIn) return;
    this.work = "checkingCode";
    this.problem = undefined;
    this.changed();
    try {
      const person = await this.session.account.signIn(this.address, this.code);
      this.work = undefined;
      this.session.signedIn(person);
    } catch (error) {
      const failure = failureOf(error);
      this.problem = signInProblem(failure);
      this.failed = "checkingCode";
      if (failure.kind === "wrongCode" || failure.kind === "tooManyTries") this.code = "";
      this.work = undefined;
    }
    this.changed();
  }

  useDifferentEmail(): void {
    if (this.work !== undefined) return;
    this.step = "email";
    this.code = "";
    this.problem = undefined;
    this.resent = false;
    this.changed();
  }

  private async requestCode(again: boolean): Promise<void> {
    if (!this.canSendCode) return;
    this.work = "sendingCode";
    this.problem = undefined;
    this.changed();
    try {
      await this.session.account.sendCode(this.address, this.language);
      this.step = "code";
      this.code = "";
      this.resent = again;
    } catch (error) {
      this.problem = signInProblem(failureOf(error));
      this.failed = "sendingCode";
    }
    this.work = undefined;
    this.changed();
  }
}

/** Enough to catch a slip of the finger. The server decides what a real address is. */
export function looksLikeEmail(text: string): boolean {
  const parts = text.split("@");
  if (parts.length !== 2 || !parts[0] || /\s/.test(text)) return false;
  const domain = (parts[1] ?? "").split(".");
  return domain.length >= 2 && domain.every((part) => part.length > 0);
}
