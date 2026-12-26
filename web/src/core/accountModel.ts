import type { Security, SharedDevice, SignedInDevice } from "./access";
import type { Membership } from "./account";
import { AccountErrands } from "./accountErrands";
import { type Failure, failureOf } from "./failure";
import { newId } from "./http";
import type { Session } from "./session";
import { codeDigits, isLongEnough, looksLikeEmail, SignInModel } from "./signInModel";

export type AccountWork = "savingName" | "savingPassword" | "makingCode" | "sendingEmailCode" | "changingEmail" | "reopening";

/** The person's own account: their name, email, password and emergency code. */
export class AccountModel extends AccountErrands<AccountWork> {
  security: Security | undefined;
  failure: Failure | undefined;

  name: string;
  email = "";
  code = "";
  /** The new address has a code on its way. */
  isCodeSent = false;
  password = "";
  /** The emergency code, on screen once. It is gone when its dialog closes. */
  recoveryCode: string | undefined;
  /** The password that was just saved ended the emergency code the person had. */
  endedCode = false;
  /** Whether there was a code before a new password. A lost answer leaves this open for the next try. */
  private hadCode = false;
  /** Counts the times a field was emptied for another try. */
  cleared = 0;

  constructor(session: Session, start: Partial<Pick<AccountModel, "security" | "failure" | "email" | "code" | "isCodeSent" | "password" | "recoveryCode">> = {}) {
    super(session);
    this.name = session.person?.name ?? "";
    Object.assign(this, start);
  }

  async load(): Promise<void> {
    try {
      this.security = await this.session.account.security();
      this.failure = undefined;
    } catch (error) {
      const failure = failureOf(error);
      if (failure.kind === "signedOut") return this.session.expire();
      this.failure = failure;
    }
    this.changed();
  }

  type(field: "name" | "email" | "password", text: string): void {
    if (this[field] === text) return;
    this[field] = text;
    this.trouble = undefined;
    this.changed();
  }

  typeCode(text: string): void {
    const digits = codeDigits(text);
    if (digits === this.code) return;
    this.code = digits;
    if (this.trouble?.failure.kind !== "tooManyTries") this.trouble = undefined;
    this.changed();
  }

  /** Empties the forms when one opens or closes. Nothing secret waits in memory. */
  reset(): void {
    this.name = this.session.person?.name ?? "";
    this.email = "";
    this.code = "";
    this.isCodeSent = false;
    this.password = "";
    this.recoveryCode = undefined;
    this.endedCode = false;
    this.settle();
    this.changed();
  }

  get canSaveName(): boolean {
    // A PIN opens the day. The person's name stays with their own sign-in.
    if (this.session.person?.session.isStaff) return false;
    const name = this.name.trim();
    return name.length > 1 && name !== this.session.person?.name;
  }

  async saveName(): Promise<boolean> {
    const person = this.session.person;
    if (!person || !this.canSaveName) return false;
    const name = this.name.trim();
    const done = await this.run("savingName", () => this.session.account.setName(name, person.version, this.keyFor(`name ${name} ${person.version}`)));
    if (!done) {
      // Somebody changed the account elsewhere. The next try starts from what stands there now.
      if (this.trouble?.failure.kind === "conflict") await this.refresh();
      return false;
    }
    this.session.update(done.answer);
    return true;
  }

  get canSavePassword(): boolean {
    return isLongEnough(this.password);
  }

  async savePassword(): Promise<boolean> {
    if (!this.canSavePassword) return false;
    this.endedCode = false;
    const done = await this.run("savingPassword", async () => {
      // What the account had is read first when nothing on the page said it yet.
      const before = this.security ?? (await this.session.account.security().catch(() => undefined));
      this.hadCode ||= before?.recoveryCodeAt !== undefined;
      return this.session.account.setPassword(this.password);
    });
    if (!done) {
      // Whether it arrived shows in what the account has now.
      if (this.mayBeDone("savingPassword")) await this.load();
      return false;
    }
    this.security = done.answer;
    this.endedCode = this.hadCode && done.answer.recoveryCodeAt === undefined;
    this.hadCode = false;
    this.password = "";
    this.changed();
    return true;
  }

  async makeRecoveryCode(): Promise<boolean> {
    const done = await this.run("makingCode", () => this.session.account.createRecoveryCode());
    if (!done) return false;
    this.recoveryCode = done.answer.code;
    this.endedCode = false;
    this.security = { hasPassword: this.security?.hasPassword ?? false, recoveryCodeAt: done.answer.at };
    this.changed();
    return true;
  }

  get newAddress(): string {
    return this.email.trim();
  }

  get canSendEmailCode(): boolean {
    return looksLikeEmail(this.newAddress) && this.newAddress.toLowerCase() !== this.session.person?.email.toLowerCase();
  }

  async sendEmailCode(): Promise<void> {
    if (!this.canSendEmailCode) return;
    const done = await this.run("sendingEmailCode", () => this.session.account.sendEmailCode(this.newAddress));
    if (!done) return;
    this.saved = undefined;
    this.isCodeSent = true;
    this.code = "";
    this.cleared += 1;
    this.changed();
  }

  /** Back to the address, when it was not the right one. */
  useAnotherEmail(): void {
    if (this.isBusy) return;
    this.isCodeSent = false;
    this.code = "";
    this.trouble = undefined;
    this.changed();
  }

  get canChangeEmail(): boolean {
    return this.isCodeSent && this.code.length === SignInModel.codeLength && this.trouble?.failure.kind !== "tooManyTries";
  }

  async changeEmail(): Promise<boolean> {
    if (!this.canChangeEmail) return false;
    const { account } = this.session;
    const isAgain = this.mayBeDone("changingEmail");
    const done = await this.run("changingEmail", async () => {
      if (isAgain) {
        // The code works once. If the first try arrived, the account has the new email already.
        const person = await account.me();
        if (person.email.toLowerCase() === this.newAddress.toLowerCase()) return person;
      }
      return account.changeEmail(this.newAddress, this.code);
    });
    if (done) {
      this.session.update(done.answer);
      return true;
    }
    const kind = this.trouble?.failure.kind;
    if (kind === "wrongCode" || kind === "tooManyTries") {
      this.code = "";
      this.cleared += 1;
      this.changed();
    }
    return false;
  }

  /** Opens a salon again that the person had closed. */
  async reopen(businessId: string): Promise<boolean> {
    const done = await this.run("reopening", () => this.session.account.reopenSalon(businessId));
    if (done) this.session.update(done.answer);
    return done !== undefined;
  }

  private async refresh(): Promise<void> {
    try {
      this.session.update(await this.session.account.me());
    } catch {
      // The next try says what stands in the way.
    }
  }
}

export type DevicesWork = "endingOne" | "endingOthers";

/** Where the person is signed in, and ending any of it. */
export class DevicesModel extends AccountErrands<DevicesWork> {
  devices: SignedInDevice[] | undefined;
  failure: Failure | undefined;
  isLoading = false;
  /** The device being signed out. */
  endingId: string | undefined;
  /** How many sessions the server says it ended. */
  ended: number | undefined;

  constructor(session: Session, start: Partial<Pick<DevicesModel, "devices" | "failure" | "ended" | "endingId">> = {}) {
    super(session);
    Object.assign(this, start);
  }

  get others(): SignedInDevice[] {
    return (this.devices ?? []).filter((device) => !device.isCurrent);
  }

  async load(): Promise<void> {
    if (this.isLoading) return;
    this.isLoading = true;
    this.changed();
    try {
      this.devices = await this.session.account.devices();
      this.failure = undefined;
      // What the list shows now is what happened, whatever answer was lost.
      this.trouble = undefined;
    } catch (error) {
      const failure = failureOf(error);
      if (failure.kind === "signedOut") return this.session.expire();
      this.failure = failure;
    } finally {
      this.isLoading = false;
      this.changed();
    }
  }

  async signOut(id: string): Promise<boolean> {
    this.endingId = id;
    this.ended = undefined;
    const done = await this.run("endingOne", () => this.session.account.signOutDevice(id));
    if (!done) return false;
    this.devices = this.devices?.filter((device) => device.id !== id);
    this.changed();
    return true;
  }

  async signOutOthers(): Promise<boolean> {
    this.ended = undefined;
    const done = await this.run("endingOthers", () => this.session.account.signOutOthers());
    if (!done) return false;
    this.ended = done.answer;
    this.devices = this.devices?.filter((device) => device.isCurrent);
    this.changed();
    return true;
  }
}

export const pinLength = 4;
export const pinDigits = (text: string): string => text.replace(/[^0-9]/g, "").slice(0, pinLength);

/** Four of the same, or four in a row up or down. The server refuses them too. */
export function isEasyPin(pin: string): boolean {
  const steps = [...pin].slice(1).map((digit, index) => Number(digit) - Number(pin[index]));
  return pin.length === pinLength && steps.every((step) => step === steps[0]) && Math.abs(steps[0] ?? 9) <= 1;
}

export type PinWork = "savingPin";

/** The person's own PIN in one salon. */
export class PinModel extends AccountErrands<PinWork> {
  hasPin: boolean | undefined;
  failure: Failure | undefined;
  pin = "";

  constructor(
    session: Session,
    private readonly businessId: string,
    start: Partial<Pick<PinModel, "hasPin" | "pin" | "failure">> = {},
  ) {
    super(session);
    Object.assign(this, start);
  }

  async load(): Promise<void> {
    try {
      this.hasPin = await this.session.account.hasPin(this.businessId);
      this.failure = undefined;
    } catch (error) {
      const failure = failureOf(error);
      if (failure.kind === "signedOut") return this.session.expire();
      this.failure = failure;
    }
    this.changed();
  }

  type(text: string): void {
    const digits = pinDigits(text);
    if (digits === this.pin) return;
    this.pin = digits;
    this.trouble = undefined;
    this.changed();
  }

  get isEasy(): boolean {
    return isEasyPin(this.pin);
  }

  get canSave(): boolean {
    return this.pin.length === pinLength && !this.isEasy;
  }

  async save(): Promise<boolean> {
    if (!this.canSave) return false;
    const done = await this.run("savingPin", () => this.session.account.setPin(this.businessId, this.pin));
    if (!done) return false;
    this.hasPin = true;
    this.changed();
    return true;
  }

  reset(): void {
    this.pin = "";
    this.settle();
    this.changed();
  }
}

export type SharingWork = "sharing" | "removing";

/** The devices a salon shares among its staff, and making this one of them. */
export class SharingModel extends AccountErrands<SharingWork> {
  devices: SharedDevice[] | undefined;
  failure: Failure | undefined;
  name = "";
  removingId: string | undefined;
  /** The owner's own PIN, made in the same step when they have none: without it they could not get back in here. */
  readonly pin: PinModel;
  private readonly deviceId = newId();

  constructor(
    session: Session,
    private readonly salon: Membership,
    start: Partial<Pick<SharingModel, "devices" | "failure" | "name">> = {},
    pin?: PinModel,
  ) {
    super(session);
    this.pin = pin ?? new PinModel(session, salon.businessId);
    Object.assign(this, start);
  }

  async load(): Promise<void> {
    void this.pin.load();
    try {
      this.devices = await this.session.account.sharedDevices(this.salon.businessId);
      this.failure = undefined;
      this.trouble = undefined;
    } catch (error) {
      const failure = failureOf(error);
      if (failure.kind === "signedOut") return this.session.expire();
      this.failure = failure;
    }
    this.changed();
  }

  typeName(text: string): void {
    this.name = text;
    this.trouble = undefined;
    this.changed();
  }

  get needsPin(): boolean {
    return this.pin.hasPin === false;
  }

  get canShare(): boolean {
    return this.name.trim() !== "" && (!this.needsPin || this.pin.canSave);
  }

  /** Shares this device and leaves it with the names on it. Nobody's own account stays signed in here. */
  async share(): Promise<void> {
    if (!this.canShare) return;
    const { account } = this.session;
    const done = await this.run("sharing", async () => {
      if (this.needsPin) await account.setPin(this.salon.businessId, this.pin.pin);
      await account.shareThisDevice(this.salon.businessId, this.deviceId, this.name.trim());
    });
    if (done) await this.session.becameShared();
  }

  async remove(id: string): Promise<boolean> {
    this.removingId = id;
    const done = await this.run("removing", () => this.session.account.removeSharedDevice(this.salon.businessId, id));
    if (!done) return false;
    this.devices = this.devices?.filter((device) => device.id !== id);
    this.changed();
    return true;
  }
}
