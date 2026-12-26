import type { Person } from "./account";
import { type Failure, failureOf } from "./failure";
import { Model } from "./model";
import type { Arrival, Session } from "./session";
import { currentLanguage, type Language } from "./words";

export type SignInStep =
  /** The first page: email and password, or a code by email. */
  | "email"
  /** The emailed code that signs in. */
  | "code"
  /** Where to send the code for a new password. */
  | "forgot"
  /** That code and the new password. */
  | "newPassword"
  /** The emergency code, for someone who cannot open their email. */
  | "recovery";

export type SignInWork = "checkingPassword" | "sendingCode" | "checkingCode" | "sendingPasswordCode" | "savingPassword" | "checkingRecovery";

export type SignInProblem =
  | { kind: "offline" }
  | { kind: "noAnswer" }
  | { kind: "emailRefused" }
  /** The person asked for a code before writing where to send it. */
  | { kind: "emailMissing" }
  | { kind: "wrongPassword" }
  | { kind: "wrongCode" }
  | { kind: "wrongRecovery" }
  /** The new password is one of the first anybody would try. */
  | { kind: "tooCommon" }
  /** The code stopped working. Only a new code helps. */
  | { kind: "tooManyTries" }
  /** Too many requests. Minutes to wait, when the server said. */
  | { kind: "wait"; minutes?: number };

/** Whole minutes to wait, rounded up, so nobody comes back too early. */
export const minutesFrom = (seconds: number | undefined): number | undefined => (seconds === undefined ? undefined : Math.max(1, Math.ceil(seconds / 60)));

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
      return { kind: "wait", minutes: minutesFrom(failure.seconds) };
    case "account":
      if (failure.reason === "wrongPassword") return { kind: "wrongPassword" };
      if (failure.reason === "wrongRecoveryCode") return { kind: "wrongRecovery" };
      if (failure.reason === "tooCommon") return { kind: "tooCommon" };
      return { kind: "noAnswer" };
    default:
      return { kind: "noAnswer" };
  }
}

/** The shortest password the server takes. Any characters count. */
export const shortestPassword = 10;
export const longestPassword = 128;
export const isLongEnough = (password: string): boolean => password.length >= shortestPassword && password.length <= longestPassword;

/** The emergency code is twenty letters and digits. Spaces, dashes and capitals make no difference. */
const recoveryLength = 20;

/** The digits of a code, however they were pasted, and no more than it holds. */
export const codeDigits = (text: string): string => text.replace(/[^0-9]/g, "").slice(0, SignInModel.codeLength);

type Start = Partial<Pick<SignInModel, "email" | "password" | "code" | "newPassword" | "recoveryCode" | "stays" | "step" | "work" | "problem" | "failed" | "resent">>;

/** The ways in: a password, an emailed code, a new password for one that was forgotten, and the emergency code. */
export class SignInModel extends Model {
  static readonly codeLength = 8;

  email = "";
  password = "";
  code = "";
  newPassword = "";
  recoveryCode = "";
  /** Whether this computer keeps the person signed in. Off until they choose it, because others may use it. */
  stays = false;
  step: SignInStep = "email";
  work: SignInWork | undefined;
  problem: SignInProblem | undefined;
  /** What the person was doing when the problem happened. */
  failed: SignInWork | undefined;
  /** True after "Send a new code", so the text says the earlier code stopped working. */
  resent = false;
  /** Counts the times a field was emptied for another try, so the page puts the keyboard back in it. */
  cleared = 0;
  /** The new password may be saved already: its answer never came. */
  private mayBeSaved = false;

  constructor(
    private readonly session: Session,
    private readonly language: Language = currentLanguage(),
    start: Start = {},
  ) {
    super();
    Object.assign(this, start);
  }

  /** The email without the spaces a keyboard adds around it. */
  get address(): string {
    return this.email.trim();
  }

  /** On a device the staff share nobody stays signed in, so there is nothing to choose. */
  get canStay(): boolean {
    return !this.session.isShared;
  }

  get canSendCode(): boolean {
    return this.work === undefined && looksLikeEmail(this.address);
  }

  get canUsePassword(): boolean {
    return this.canSendCode && this.password !== "";
  }

  get canSignIn(): boolean {
    return this.work === undefined && this.code.length === SignInModel.codeLength && this.problem?.kind !== "tooManyTries";
  }

  get canSaveNewPassword(): boolean {
    return this.canSignIn && isLongEnough(this.newPassword);
  }

  get canUseRecovery(): boolean {
    return this.canSendCode && this.recoveryCode.replace(/[\s-]/g, "").length === recoveryLength;
  }

  type(field: "email" | "password" | "newPassword" | "recoveryCode", text: string): void {
    if (text === this[field]) return;
    this[field] = text;
    this.problem = this.problem?.kind === "tooManyTries" ? this.problem : undefined;
    this.changed();
  }

  typeEmail(text: string): void {
    this.type("email", text);
  }

  /** Keeps digits only, and no more than the code holds. */
  typeCode(text: string): void {
    const digits = codeDigits(text);
    if (digits === this.code) return;
    this.code = digits;
    if (this.problem?.kind !== "tooManyTries") this.problem = undefined;
    this.changed();
  }

  setStays(stays: boolean): void {
    this.stays = stays;
    this.changed();
  }

  // ── Between the pages ────────────────────────────────────────────────────

  /** Opens another page. The email comes along, and nothing secret does. */
  turnTo(step: SignInStep): void {
    if (this.work !== undefined) return;
    this.step = step;
    this.password = "";
    this.code = "";
    this.newPassword = "";
    this.recoveryCode = "";
    this.problem = undefined;
    this.resent = false;
    this.mayBeSaved = false;
    this.changed();
  }

  useDifferentEmail(): void {
    this.turnTo(this.step === "newPassword" ? "forgot" : "email");
  }

  // ── Sending ──────────────────────────────────────────────────────────────

  signInWithPassword(): Promise<void> {
    if (!this.canUsePassword) return Promise.resolve();
    return this.enter("checkingPassword", () => this.session.account.signInWithPassword(this.address, this.password, this.staysHere));
  }

  sendCode(): Promise<void> {
    return this.requestCode(false);
  }

  sendNewCode(): Promise<void> {
    return this.requestCode(true);
  }

  signIn(): Promise<void> {
    if (!this.canSignIn) return Promise.resolve();
    return this.enter("checkingCode", () => this.session.account.signIn(this.address, this.code, this.staysHere), "offerPassword");
  }

  saveNewPassword(): Promise<void> {
    if (!this.canSaveNewPassword) return Promise.resolve();
    const { account } = this.session;
    return this.enter(
      "savingPassword",
      async () => {
        if (this.mayBeSaved) {
          // The code works once. If the first try arrived, the new password already opens the account.
          try {
            return await account.signInWithPassword(this.address, this.newPassword, this.staysHere);
          } catch (error) {
            const failure = failureOf(error);
            if (failure.kind !== "account" || failure.reason !== "wrongPassword") throw error;
          }
        }
        return account.resetPassword(this.address, this.code, this.newPassword, this.staysHere);
      },
      "passwordChanged",
    );
  }

  useRecoveryCode(): Promise<void> {
    if (!this.canUseRecovery) return Promise.resolve();
    return this.enter("checkingRecovery", () => this.session.account.signInWithRecoveryCode(this.address, this.recoveryCode.trim(), this.staysHere), "recovered");
  }

  private get staysHere(): boolean {
    return this.stays && this.canStay;
  }

  private async enter(work: SignInWork, ask: () => Promise<Person>, arrival?: Arrival): Promise<void> {
    this.work = work;
    this.problem = undefined;
    this.changed();
    try {
      await this.session.beforeSigningIn();
      const person = await ask();
      const seen = arrival === "offerPassword" && !(await this.lacksPassword()) ? undefined : arrival;
      this.work = undefined;
      this.session.signedIn(person, seen);
      this.password = "";
      this.newPassword = "";
      this.recoveryCode = "";
    } catch (error) {
      const failure = failureOf(error);
      this.problem = signInProblem(failure);
      this.failed = work;
      this.mayBeSaved = work === "savingPassword" && (failure.kind === "noAnswer" || failure.kind === "unexpected");
      this.empty(this.problem);
      this.work = undefined;
    }
    this.changed();
  }

  /** What was wrong is taken away, so the next try starts in an empty field. The rest stays. */
  private empty(problem: SignInProblem): void {
    if (problem.kind === "wrongCode" || problem.kind === "tooManyTries") this.code = "";
    else if (problem.kind === "wrongPassword") this.password = "";
    else return;
    this.cleared += 1;
  }

  /** Whether to offer a password. Without an answer nobody is asked. */
  private async lacksPassword(): Promise<boolean> {
    if (this.session.isShared) return false;
    try {
      return !(await this.session.account.security()).hasPassword;
    } catch {
      return false;
    }
  }

  /** The code for signing in, or on the forgotten password's pages the one for a new password. */
  private async requestCode(again: boolean): Promise<void> {
    if (this.work !== undefined) return;
    const forgot = this.step === "forgot" || this.step === "newPassword";
    if (!looksLikeEmail(this.address)) {
      this.problem = { kind: this.address === "" ? "emailMissing" : "emailRefused" };
      this.failed = undefined;
      this.cleared += 1;
      this.changed();
      return;
    }
    this.work = forgot ? "sendingPasswordCode" : "sendingCode";
    this.problem = undefined;
    this.changed();
    try {
      if (forgot) await this.session.account.sendPasswordCode(this.address, this.language);
      else await this.session.account.sendCode(this.address, this.language);
      this.step = forgot ? "newPassword" : "code";
      this.password = "";
      this.code = "";
      this.mayBeSaved = false;
      this.resent = again;
      this.cleared += 1;
    } catch (error) {
      this.problem = signInProblem(failureOf(error));
      this.failed = this.work;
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
