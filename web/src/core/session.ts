import type { AccountAPI, Invitation, Membership, Person } from "./account";
import { type Desk, liveDesk } from "./desk";
import { type Failure, failureOf } from "./failure";
import type { Memory } from "./memory";
import { Model } from "./model";
import { unfinishedKey } from "./unfinished";
import type { SalonAPI } from "./salon";

export type Phase =
  /** The app is asking the server who is signed in on this browser. */
  | { kind: "starting" }
  /** The server could not be asked. */
  | { kind: "unreachable"; failure: Failure }
  | { kind: "signedOut" }
  | { kind: "signedIn"; person: Person };

/** What a signed-in person sees first. */
export type Place =
  /** A salon invited this email. The person answers before anything else. */
  | { kind: "invitation"; invitation: Invitation }
  | { kind: "noSalon" }
  /** The person works in several salons and has not picked one on this browser. */
  | { kind: "chooseSalon"; salons: Membership[] }
  | { kind: "salon"; salon: Membership };

const chosenSalonKey = "chosenSalonId";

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
  private chosenSalonId: string | undefined;

  constructor(
    readonly account: AccountAPI,
    readonly salon: SalonAPI,
    readonly memory: Memory,
    phase: Phase = { kind: "starting" },
    /** Payments, clients, booking and setup. */
    readonly desk: Desk = liveDesk,
  ) {
    super();
    this.phase = phase;
    this.chosenSalonId = memory.read(chosenSalonKey);
  }

  get person(): Person | undefined {
    return this.phase.kind === "signedIn" ? this.phase.person : undefined;
  }

  get place(): Place | undefined {
    const person = this.person;
    if (!person) return undefined;
    const invitation = person.invitations[0];
    if (invitation) return { kind: "invitation", invitation };
    const [first] = person.salons;
    if (!first) return { kind: "noSalon" };
    if (person.salons.length === 1) return { kind: "salon", salon: first };
    const chosen = person.salons.find((salon) => salon.businessId === this.chosenSalonId);
    return chosen ? { kind: "salon", salon: chosen } : { kind: "chooseSalon", salons: person.salons };
  }

  /** Runs when the app opens, and again when the person asks to try again. */
  async start(): Promise<void> {
    if (this.phase.kind === "signedOut" || this.phase.kind === "signedIn") return;
    this.phase = { kind: "starting" };
    this.changed();
    try {
      this.phase = { kind: "signedIn", person: await this.account.me() };
    } catch (error) {
      const failure = failureOf(error);
      if (failure.kind === "signedOut") {
        this.forget();
        return;
      }
      this.phase = { kind: "unreachable", failure };
    }
    this.changed();
  }

  signedIn(person: Person): void {
    this.declined = undefined;
    this.phase = { kind: "signedIn", person };
    this.changed();
  }

  /** Takes the person as the server last described them. */
  update(person: Person): void {
    if (this.phase.kind !== "signedIn") return;
    this.phase = { kind: "signedIn", person };
    this.changed();
  }

  noteDeclined(invitation: Invitation): void {
    this.declined = invitation;
  }

  choose(salon: Membership): void {
    this.chosenSalonId = salon.businessId;
    this.memory.write(chosenSalonKey, salon.businessId);
    this.changed();
  }

  /** Goes back to the list of salons. */
  leaveSalon(): void {
    this.chosenSalonId = undefined;
    this.memory.forget(chosenSalonKey);
    this.changed();
  }

  /**
   * Signs this browser out whatever the server answers. This site's own
   * server drops the cookie even when the salon's server cannot be reached,
   * and a session nobody holds stops by itself after 30 idle days.
   */
  async signOut(): Promise<void> {
    try {
      await this.account.signOut();
    } catch {
      // Signed out here all the same.
    }
    this.forget();
  }

  /** The server no longer accepts the session. */
  expire(): void {
    this.forget();
  }

  private forget(): void {
    this.declined = undefined;
    this.chosenSalonId = undefined;
    this.memory.forget(chosenSalonKey);
    // What was under way on the visits belongs to the person who left.
    this.memory.forget(unfinishedKey);
    this.phase = { kind: "signedOut" };
    this.changed();
  }
}
