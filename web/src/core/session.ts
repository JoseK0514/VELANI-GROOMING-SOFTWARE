import type { SharedPlace } from "./access";
import type { AccountAPI, Invitation, Membership, Person } from "./account";
import { type Desk, liveDesk } from "./desk";
import { type Failure, failureOf } from "./failure";
import { leaveRequestsBehind } from "./http";
import type { Memory } from "./memory";
import { Model } from "./model";
import { forgetFaces } from "./petFaces";
import type { SalonAPI } from "./salon";
import { forgetSetups } from "./setupModel";

export type Phase =
  /** The app is asking the server who is signed in on this browser. */
  | { kind: "starting" }
  /** The server could not be asked. With `isLeaving`, somebody left and the server does not know it yet. */
  | { kind: "unreachable"; failure: Failure; isLeaving?: boolean }
  | { kind: "signedOut" }
  /** A device the staff share, with nobody in it. Nothing of whoever used it last is left. */
  | { kind: "choosing"; place: SharedPlace }
  | { kind: "signedIn"; person: Person }
  /** The person deleted their account. */
  | { kind: "goodbye" };

/** What a person gets to see once, right after they came in. */
export type Arrival =
  /** They signed in with a code, have no password, and can make one if they like. */
  | "offerPassword"
  /** They chose a new password with a code, which ended their other sessions. */
  | "passwordChanged"
  /** They used the emergency code, which works once. */
  | "recovered"
  /** They signed in with their email on a shared device, to make the PIN they lacked. */
  | "makePin";

/** What a signed-in person sees first. */
export type Place =
  | { kind: "arrival"; arrival: Arrival }
  /** A salon invited this email. The person answers before anything else. */
  | { kind: "invitation"; invitation: Invitation }
  | { kind: "noSalon" }
  /** The person works in several salons and has not picked one on this browser. */
  | { kind: "chooseSalon"; salons: Membership[] }
  | { kind: "salon"; salon: Membership };

/** What the sign-in page has to say about how the last person left. */
export type SignInNote =
  /** There was no connection, so the server does not know it yet. */
  | "notTold"
  /** An owner took this device off the salon's shared ones, or it was not used for 90 days. */
  | "notShared";

const chosenSalonKey = "chosenSalonId";
/**
 * Somebody left and the server was not told. "yes": nobody came after them, so
 * it is told before anything else happens here. "behind": the next person is
 * signed in already, and it is told without disturbing them.
 */
const leavingKey = "device.leaving";
/** This is a device the staff share. What opens it stays in a cookie the page cannot read. */
const sharedKey = "device.shared";
const touchedKey = "touchedAt";
/** Whose session this browser holds. It changes when somebody comes or goes, so another tab hears of it. */
export const holderKey = "device.holder";
const offeredKey = (personId: string) => `device.passwordOffered.${personId}`;

/** What stays on the device when a person leaves: facts about the device, and which moments have played on it. */
const staysOnDevice = (key: string): boolean => key.startsWith("device.") || key.startsWith("motion.");

/** A shared device goes back to the list of names after this long without a touch. */
export const idleSeconds = 5 * 60;

/**
 * Who is signed in on this browser, and which salon they are working in.
 *
 * The session lives in a cookie the page cannot read, so the only way to
 * know whether someone is signed in is to ask the server.
 */
export class Session extends Model {
  phase: Phase;
  /** The invitation the person turned down in this session, for the words on the next screen. */
  declined: Invitation | undefined;
  note: SignInNote | undefined;
  /** The salon that closed while the person was in it. */
  closedName: string | undefined;
  private arrival: Arrival | undefined;
  /** The salon whose shared device sent the person to sign in with their email, to make a PIN. */
  private pinSalonId: string | undefined;
  /** Coming back into the account ended the PIN they had here. Only a shared device knows that there was one. */
  lostPin = false;
  /** The names this device showed before somebody went to sign in with their email. */
  private names: SharedPlace | undefined;
  private leaving: Promise<boolean> | undefined;
  private chosenSalonId: string | undefined;
  private readonly onLeft = new Set<() => void>();

  constructor(
    readonly account: AccountAPI,
    readonly salon: SalonAPI,
    readonly memory: Memory,
    phase: Phase = { kind: "starting" },
    /** Payments, clients, booking and setup. */
    readonly desk: Desk = liveDesk,
    private readonly now: () => Date = () => new Date(),
  ) {
    super();
    this.phase = phase;
    this.chosenSalonId = memory.read(chosenSalonKey);
  }

  get person(): Person | undefined {
    return this.phase.kind === "signedIn" ? this.phase.person : undefined;
  }

  /** Whether staff share this device. */
  get isShared(): boolean {
    return this.memory.read(sharedKey) !== undefined;
  }

  /** Whether whoever signs in now came to make a PIN. */
  get pinToMake(): boolean {
    return this.pinSalonId !== undefined;
  }

  /** Where the person is about to make their PIN. */
  get pinSalon(): Membership | undefined {
    return this.person?.salons.find((salon) => salon.businessId === this.pinSalonId);
  }

  get place(): Place | undefined {
    const person = this.person;
    if (!person) return undefined;
    if (person.session.isStaff) {
      const salon = person.salons.find((one) => one.businessId === person.session.businessId);
      return salon ? { kind: "salon", salon } : { kind: "noSalon" };
    }
    if (this.arrival && this.arrival !== "offerPassword") return { kind: "arrival", arrival: this.arrival };
    const invitation = person.invitations[0];
    if (invitation) return { kind: "invitation", invitation };
    const [first] = person.salons;
    if (!first) return { kind: "noSalon" };
    // A password is offered once the person has somewhere to be, not before.
    if (this.arrival) return { kind: "arrival", arrival: this.arrival };
    if (person.salons.length === 1) return { kind: "salon", salon: first };
    const chosen = person.salons.find((salon) => salon.businessId === this.chosenSalonId);
    return chosen ? { kind: "salon", salon: chosen } : { kind: "chooseSalon", salons: person.salons };
  }

  /** Runs when the app opens, and again when the person asks to try again. */
  async start(): Promise<void> {
    if (this.phase.kind !== "starting" && this.phase.kind !== "unreachable") return;
    this.phase = { kind: "starting" };
    this.changed();
    if (this.memory.read(leavingKey) === "behind") void this.endLeft();
    else if (this.memory.read(leavingKey) && !(await this.tellServer())) {
      this.phase = { kind: "unreachable", failure: this.untold ?? { kind: "noAnswer" }, isLeaving: true };
      this.changed();
      return;
    }
    try {
      const person = await this.account.me();
      if (person.session.isStaff) this.memory.write(sharedKey, "yes");
      this.phase = { kind: "signedIn", person };
      // A shared device that slept, or a page that was closed, was left all the same.
      if (this.isShared && this.isLeftAlone) return await this.switchPerson();
    } catch (error) {
      const failure = failureOf(error);
      if (failure.kind === "signedOut") return await this.nobody();
      this.phase = { kind: "unreachable", failure };
    }
    this.changed();
  }

  signedIn(person: Person, arrival?: Arrival): void {
    if (this.memory.read(leavingKey)) {
      this.memory.write(leavingKey, "behind");
      void this.endLeft();
    }
    this.declined = undefined;
    this.note = undefined;
    this.closedName = undefined;
    const isOld = arrival === "offerPassword" && (this.isShared || this.memory.read(offeredKey(person.id)) !== undefined);
    this.arrival = isOld ? undefined : arrival;
    const cameBack = arrival === "passwordChanged" || arrival === "recovered";
    this.lostPin = cameBack && this.names !== undefined && this.names.staff.some((one) => one.hasPin && person.salons.some((salon) => salon.memberId === one.memberId));
    this.names = undefined;
    if (person.session.isStaff) this.memory.write(sharedKey, "yes");
    if (this.isShared) this.touched();
    this.phase = { kind: "signedIn", person };
    this.memory.write(holderKey, person.session.id);
    if (!this.arrival && this.pinSalon) this.arrival = "makePin";
    this.changed();
  }

  /** The person has seen what there was to see on the way in. */
  arrived(): void {
    if (this.arrival === "offerPassword" && this.person) this.memory.write(offeredKey(this.person.id), "yes");
    this.arrival = this.arrival !== "makePin" && this.pinSalon ? "makePin" : undefined;
    if (!this.arrival) this.pinSalonId = undefined;
    this.lostPin = false;
    this.changed();
  }

  /** Takes the person as the server last described them. An answer about somebody who left is let go. */
  update(person: Person): void {
    if (this.phase.kind !== "signedIn" || this.phase.person.id !== person.id) return;
    this.phase = { kind: "signedIn", person };
    this.changed();
  }

  noteDeclined(invitation: Invitation): void {
    this.declined = invitation;
  }

  choose(salon: Membership): void {
    this.chosenSalonId = salon.businessId;
    this.closedName = undefined;
    this.memory.write(chosenSalonKey, salon.businessId);
    this.changed();
  }

  /** Goes back to the list of salons. */
  leaveSalon(): void {
    this.chosenSalonId = undefined;
    this.memory.forget(chosenSalonKey);
    this.changed();
  }

  /** The server says the salon in use is closed. What the person has now is read again. */
  async salonClosed(): Promise<void> {
    const place = this.place;
    if (place?.kind !== "salon") return;
    try {
      const person = await this.account.me();
      if (person.salons.some((salon) => salon.businessId === place.salon.businessId)) return;
      if (person.session.isStaff) return await this.switchPerson();
      this.closedName = place.salon.businessName;
      this.update(person);
    } catch (error) {
      if (failureOf(error).kind === "signedOut") this.expire();
    }
  }

  // ── Leaving ──────────────────────────────────────────────────────────────

  /** Says when a person has left, so the address and the history let go of where they were. */
  onLeaving(listener: () => void): () => void {
    this.onLeft.add(listener);
    return () => this.onLeft.delete(listener);
  }

  /**
   * Signs out of this browser. What was on the screen is gone at once. If the
   * server cannot be told, the page says so, and it is told as soon as there
   * is a connection.
   */
  async signOut(): Promise<void> {
    if (this.isShared) return this.switchPerson();
    this.clear({ kind: "signedOut" });
    if (!(await this.tellServer()) && this.phase.kind === "signedOut") this.note = "notTold";
    this.changed();
  }

  /**
   * Takes a shared device from one person to the next. The first person's
   * clients, drafts and pages are gone before the names show, and their
   * session ends on the server.
   */
  async switchPerson(): Promise<void> {
    if (this.phase.kind !== "signedIn") return;
    this.clear({ kind: "starting" });
    await this.tellServer();
    await this.nobody();
  }

  /** The server no longer accepts the session. */
  expire(): void {
    if (this.phase.kind !== "signedIn") return;
    this.clear(this.isShared ? { kind: "starting" } : { kind: "signedOut" });
    if (this.isShared) void this.nobody();
  }

  /** The account is gone on the server, and so is everything of it here. */
  accountDeleted(): void {
    this.clear({ kind: "goodbye" });
  }

  /** Somebody came or went in another tab of this browser. What this one shows belongs to nobody now. */
  leftElsewhere(): void {
    this.clear({ kind: "starting" }, false);
  }

  /** From the last page of a deleted account back to the start. */
  sayGoodbye(): void {
    this.phase = { kind: "signedOut" };
    this.changed();
  }

  /** Reads the names of a shared device again, such as when one was locked for a while. */
  async readNames(): Promise<void> {
    await this.nobody(false);
  }

  /** From now on this device shows the staff's names. Whoever shared it is signed out of it first. */
  async becameShared(): Promise<void> {
    this.memory.write(sharedKey, "yes");
    await this.switchPerson();
  }

  /** The person signs in here with their email, to make a PIN or to manage the salon. */
  openSignIn(toMakePin: boolean): void {
    if (this.phase.kind !== "choosing") return;
    this.pinSalonId = toMakePin ? this.phase.place.businessId : undefined;
    this.names = this.phase.place;
    this.phase = { kind: "signedOut" };
    this.changed();
  }

  /** From what a PIN may not do to the sign-in that may. The PIN's session ends first, as when anybody leaves. */
  async signInWithOwnEmail(): Promise<void> {
    await this.switchPerson();
    this.openSignIn(false);
  }

  /** Back from the sign-in page to the names. */
  async closeSignIn(): Promise<void> {
    if (this.phase.kind !== "signedOut" || !this.isShared) return;
    this.phase = { kind: "starting" };
    this.changed();
    this.pinSalonId = undefined;
    await this.nobody();
  }

  /** Goes from the person's own sign-in to the one their PIN opens, which is the only one a shared device keeps. */
  async enterWithPin(memberId: string, pin: string): Promise<void> {
    this.clear({ kind: "starting" });
    await this.tellServer();
    try {
      this.signedIn(await this.account.signInWithPin(memberId, pin));
    } catch {
      await this.nobody();
    }
  }

  /** The server hears about whoever left without it: when the connection is back, and now and then in case the server was the one that was away. */
  async settleLeaving(): Promise<void> {
    const left = this.memory.read(leavingKey);
    if (!left || this.leaving) return;
    if (left === "behind") return this.endLeft();
    if (this.phase.kind !== "signedOut" && this.phase.kind !== "choosing") return;
    if (!(await this.tellServer()) || this.note !== "notTold") return;
    this.note = undefined;
    this.changed();
  }

  // ── A shared device left alone ───────────────────────────────────────────

  touched(): void {
    this.memory.write(touchedKey, String(this.now().getTime()));
  }

  /** Whether nobody has touched this device for five minutes. */
  get isLeftAlone(): boolean {
    const last = Number(this.memory.read(touchedKey));
    return !Number.isFinite(last) || this.now().getTime() - last >= idleSeconds * 1000;
  }

  private untold: Failure | undefined;

  /**
   * Call it before anybody signs in. The end of the last session takes the
   * cookie with it, so a sign-in that overtook it would be lost.
   */
  async beforeSigningIn(): Promise<void> {
    if (!(await this.leaving) && this.memory.read(leavingKey)) await this.tellServer();
  }

  /** True once the server has ended the session, or had ended it already. */
  private tellServer(): Promise<boolean> {
    this.memory.write(leavingKey, "yes");
    this.leaving = this.endSession().finally(() => (this.leaving = undefined));
    return this.leaving;
  }

  /** Tells the server about whoever left before the person who is here now. */
  private async endLeft(): Promise<void> {
    try {
      await this.account.endLeft();
    } catch {
      return;
    }
    if (this.memory.read(leavingKey) === "behind") this.memory.forget(leavingKey);
  }

  private async endSession(): Promise<boolean> {
    try {
      await this.account.signOut();
    } catch (error) {
      const failure = failureOf(error);
      if (failure.kind !== "signedOut") {
        this.untold = failure;
        return false;
      }
    }
    this.memory.forget(leavingKey);
    return true;
  }

  /** Nobody is signed in: the names on a shared device, the sign-in page anywhere else. */
  private async nobody(showsTrouble = true): Promise<void> {
    if (!this.isShared) {
      this.clear({ kind: "signedOut" });
      return;
    }
    try {
      this.phase = { kind: "choosing", place: await this.account.sharedPlace() };
    } catch (error) {
      const failure = failureOf(error);
      if (failure.kind === "signedOut" || (failure.kind === "account" && failure.reason === "deviceNotShared")) {
        this.memory.forget(sharedKey);
        this.clear({ kind: "signedOut" });
        this.note = "notShared";
      } else if (showsTrouble) {
        this.phase = { kind: "unreachable", failure, isLeaving: true };
      }
    }
    this.changed();
  }

  /** Lets go of everything of the person who leaves, before anything else is shown. */
  private clear(phase: Phase, tellsOthers = true): void {
    const hadPerson = this.phase.kind === "signedIn";
    leaveRequestsBehind();
    forgetSetups(this);
    forgetFaces(this.desk.clients);
    if (tellsOthers) {
      this.memory.forgetAllBut(staysOnDevice);
      if (hadPerson) this.memory.write(holderKey, "");
    }
    this.declined = undefined;
    this.closedName = undefined;
    this.note = undefined;
    this.arrival = undefined;
    this.pinSalonId = undefined;
    this.lostPin = false;
    this.names = undefined;
    this.chosenSalonId = undefined;
    this.phase = phase;
    // Whoever opens an address before signing in still gets there.
    if (hadPerson) for (const listener of [...this.onLeft]) listener();
    this.changed();
  }
}
