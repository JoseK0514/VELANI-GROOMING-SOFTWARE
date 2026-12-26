import type { ClosurePreview, DeletionSalon, Security, SharedDevice, SharedPlace, SignedInDevice } from "./access";
import type { AccountAPI, Person, SalonDraft } from "./account";
import type { UnpaidVisit } from "./clients";
import { serviceDate } from "./dayWords";
import { type Failure, fail } from "./failure";
import { balanceOf } from "./paymentsScript";
import type {
  AcceptedPrice,
  Attempt,
  BookedService,
  SalonAPI,
  SalonDay,
  SalonLocation,
  StaffMember,
  Surcharge,
  VisitChange,
  VisitDetail,
  VisitStatus,
  VisitStep,
} from "./salon";

/**
 * An account and a salon that answer from a script instead of the server.
 * Tests and the scenes use them. The app itself never does.
 */

type AccountCall = keyof AccountAPI;

/** What the made-up server knows about how the person gets in, and about the salon's shared devices. */
export interface AccessScript {
  password?: string;
  recoveryCode?: string;
  recoveryCodeAt?: Date;
  devices?: SignedInDevice[];
  sharedDevices?: SharedDevice[];
  sharedPlace?: SharedPlace;
  /** By member. The person's own is under their member id. */
  pins?: Record<string, string>;
  /** Whoever a PIN opens, by member. Everyone else is the signed-in person. */
  staff?: Record<string, Person>;
  deletion?: DeletionSalon[];
  closure?: ClosurePreview;
}

export class ScriptedAccount implements AccountAPI {
  readonly calls: AccountCall[] = [];
  readonly sentDrafts: SalonDraft[] = [];
  /** What each call was given, in order, for tests that look at more than its name. */
  readonly given: { call: AccountCall; with: unknown[] }[] = [];
  /** While true, a sensitive change is refused until the person confirms it is them. */
  asksIdentity = false;
  private readonly failures = new Map<AccountCall, Failure>();
  private readonly lost = new Set<AccountCall>();
  private holds: Promise<void> | undefined;
  private isGone = false;

  constructor(
    public person: Person,
    readonly script: AccessScript = {},
  ) {}

  /** Makes every later call of this kind fail, until `succeed` undoes it. */
  fail(call: AccountCall, failure: Failure): void {
    this.failures.set(call, failure);
  }

  succeed(call: AccountCall): void {
    this.failures.delete(call);
  }

  /** The next call of this kind does its work, and its answer never arrives. */
  loseAnswer(call: AccountCall): void {
    this.lost.add(call);
  }

  /** Keeps every answer back until the returned function is called. */
  hold(): () => void {
    let release = () => {};
    this.holds = new Promise((resolve) => {
      release = resolve;
    });
    return () => {
      this.holds = undefined;
      release();
    };
  }

  private async run<T>(call: AccountCall, change: () => T, ...given: unknown[]): Promise<T> {
    await Promise.resolve();
    this.calls.push(call);
    this.given.push({ call, with: given });
    if (this.holds) await this.holds;
    const failure = this.failures.get(call);
    if (failure) throw fail(failure);
    const answer = change();
    if (this.lost.delete(call)) throw fail({ kind: "noAnswer" });
    return answer;
  }

  /** A change the server makes only for somebody who just proved who they are. */
  private sensitive<T>(call: AccountCall, change: () => T, ...given: unknown[]): Promise<T> {
    return this.run(
      call,
      () => {
        if (this.asksIdentity) throw fail({ kind: "account", reason: "identityNeeded" });
        return change();
      },
      ...given,
    );
  }

  sendCode(): Promise<void> {
    return this.run("sendCode", () => undefined);
  }

  signIn(...given: [string, string, boolean]): Promise<Person> {
    return this.run("signIn", () => this.person, ...given);
  }

  signInWithPassword(...given: [string, string, boolean]): Promise<Person> {
    return this.run(
      "signInWithPassword",
      () => {
        if (this.script.password !== given[1]) throw fail({ kind: "account", reason: "wrongPassword" });
        return this.person;
      },
      ...given,
    );
  }

  sendPasswordCode(): Promise<void> {
    return this.run("sendPasswordCode", () => undefined);
  }

  resetPassword(...given: [string, string, string, boolean]): Promise<Person> {
    return this.run(
      "resetPassword",
      () => {
        this.endCode();
        this.endPins();
        this.script.password = given[2];
        return this.person;
      },
      ...given,
    );
  }

  signInWithRecoveryCode(...given: [string, string, boolean]): Promise<Person> {
    return this.run(
      "signInWithRecoveryCode",
      () => {
        this.script.recoveryCode = undefined;
        this.script.recoveryCodeAt = undefined;
        this.endPins();
        return this.person;
      },
      ...given,
    );
  }

  signInWithPin(...given: [string, string]): Promise<Person> {
    return this.run(
      "signInWithPin",
      () => {
        const [memberId, pin] = given;
        if (this.script.pins?.[memberId] !== pin) throw fail({ kind: "account", reason: "wrongPin" });
        const businessId = this.script.sharedPlace?.businessId;
        const person = this.script.staff?.[memberId] ?? this.person;
        this.person = { ...person, session: { id: `staff-${memberId}`, isStaff: true, businessId } };
        return this.person;
      },
      ...given,
    );
  }

  me(): Promise<Person> {
    return this.run("me", () => this.person);
  }

  setName(name: string, ...given: [number, string]): Promise<Person> {
    return this.run(
      "setName",
      () => {
        this.person = { ...this.person, name, version: this.person.version + 1 };
        return this.person;
      },
      name,
      ...given,
    );
  }

  accept(businessId: string): Promise<Person> {
    return this.run("accept", () => {
      const invitation = this.person.invitations.find((item) => item.businessId === businessId);
      if (invitation) {
        this.person = {
          ...this.person,
          invitations: this.person.invitations.filter((item) => item !== invitation),
          salons: [
            ...this.person.salons,
            {
              businessId: invitation.businessId,
              businessName: invitation.businessName,
              memberId: "scripted-member",
              roles: invitation.roles,
            },
          ],
        };
      }
      return this.person;
    });
  }

  decline(businessId: string): Promise<Person> {
    return this.run("decline", () => {
      this.person = { ...this.person, invitations: this.person.invitations.filter((item) => item.businessId !== businessId) };
      return this.person;
    });
  }

  createSalon(draft: SalonDraft): Promise<void> {
    // The draft is recorded even when the answer is scripted to fail, the
    // way a real request can reach the server and lose its answer.
    this.sentDrafts.push(draft);
    return this.run("createSalon", () => {
      this.person = {
        ...this.person,
        salons: [
          ...this.person.salons,
          {
            businessId: draft.id,
            businessName: draft.name,
            memberId: draft.memberId,
            roles: { owner: true, frontDesk: false, groomer: false },
          },
        ],
      };
    });
  }

  signOut(): Promise<void> {
    return this.run("signOut", () => undefined);
  }

  endLeft(): Promise<void> {
    return this.run("endLeft", () => undefined);
  }

  // ── The person's own access ──────────────────────────────────────────────

  /** Setting, changing or resetting the password ends the emergency code. */
  private endCode(): void {
    this.script.recoveryCode = undefined;
    this.script.recoveryCodeAt = undefined;
  }

  private get secured(): Security {
    return { hasPassword: this.script.password !== undefined, recoveryCodeAt: this.script.recoveryCodeAt };
  }

  security(): Promise<Security> {
    return this.run("security", () => this.secured);
  }

  sendIdentityCode(): Promise<void> {
    return this.run("sendIdentityCode", () => undefined);
  }

  confirmIdentity(proof: { password: string } | { code: string }): Promise<void> {
    return this.run(
      "confirmIdentity",
      () => {
        if ("password" in proof && proof.password !== this.script.password) throw fail({ kind: "account", reason: "wrongPassword" });
        this.asksIdentity = false;
      },
      proof,
    );
  }

  setPassword(password: string): Promise<Security> {
    return this.sensitive(
      "setPassword",
      () => {
        if (password !== this.script.password) this.endCode();
        this.script.password = password;
        return this.secured;
      },
      password,
    );
  }

  createRecoveryCode(): Promise<{ code: string; at: Date }> {
    return this.sensitive("createRecoveryCode", () => {
      this.script.recoveryCode = "K7QM2-9XTRB-4HWDN-P6VCA";
      this.script.recoveryCodeAt ??= new Date(1_798_117_200_000);
      return { code: this.script.recoveryCode, at: this.script.recoveryCodeAt };
    });
  }

  sendEmailCode(email: string): Promise<void> {
    return this.sensitive("sendEmailCode", () => undefined, email);
  }

  changeEmail(email: string, code: string): Promise<Person> {
    return this.sensitive(
      "changeEmail",
      () => {
        this.person = { ...this.person, email, version: this.person.version + 1 };
        return this.person;
      },
      email,
      code,
    );
  }

  devices(): Promise<SignedInDevice[]> {
    return this.run("devices", () => this.script.devices ?? []);
  }

  signOutDevice(id: string): Promise<void> {
    return this.run(
      "signOutDevice",
      () => {
        this.script.devices = this.script.devices?.filter((device) => device.id !== id);
      },
      id,
    );
  }

  signOutOthers(): Promise<number> {
    return this.run("signOutOthers", () => {
      const all = this.script.devices ?? [];
      this.script.devices = all.filter((device) => device.isCurrent);
      return all.length - this.script.devices.length;
    });
  }

  // ── Shared devices ───────────────────────────────────────────────────────

  sharedDevices(): Promise<SharedDevice[]> {
    return this.run("sharedDevices", () => this.script.sharedDevices ?? []);
  }

  shareThisDevice(businessId: string, id: string, name: string): Promise<void> {
    return this.sensitive(
      "shareThisDevice",
      () => {
        const others = (this.script.sharedDevices ?? []).filter((device) => device.id !== id);
        this.script.sharedDevices = [...others, { id, name, authorizedBy: this.person.name, authorizedAt: new Date(1_798_117_200_000) }];
      },
      businessId,
      id,
      name,
    );
  }

  removeSharedDevice(_businessId: string, id: string): Promise<void> {
    return this.run(
      "removeSharedDevice",
      () => {
        this.script.sharedDevices = this.script.sharedDevices?.filter((device) => device.id !== id);
      },
      id,
    );
  }

  sharedPlace(): Promise<SharedPlace> {
    return this.run("sharedPlace", () => {
      if (!this.script.sharedPlace) throw fail({ kind: "account", reason: "deviceNotShared" });
      return this.script.sharedPlace;
    });
  }

  private memberIn(businessId: string): string {
    return this.person.salons.find((salon) => salon.businessId === businessId)?.memberId ?? "";
  }

  hasPin(businessId: string): Promise<boolean> {
    return this.run("hasPin", () => this.script.pins?.[this.memberIn(businessId)] !== undefined);
  }

  setPin(businessId: string, pin: string): Promise<void> {
    return this.sensitive(
      "setPin",
      () => {
        this.script.pins = { ...this.script.pins, [this.memberIn(businessId)]: pin };
      },
      pin,
    );
  }

  /** Coming back into the account, with a new password or the emergency code, removes the person's PINs in every salon. */
  private endPins(): void {
    const mine = new Set(this.person.salons.map((salon) => salon.memberId));
    this.script.pins = Object.fromEntries(Object.entries(this.script.pins ?? {}).filter(([memberId]) => !mine.has(memberId)));
    const place = this.script.sharedPlace;
    if (place) this.script.sharedPlace = { ...place, staff: place.staff.map((one) => (mine.has(one.memberId) ? { ...one, hasPin: false } : one)) };
  }

  // ── Leaving ──────────────────────────────────────────────────────────────

  private without(businessId: string): Person {
    return { ...this.person, salons: this.person.salons.filter((salon) => salon.businessId !== businessId) };
  }

  deletionPreview(): Promise<DeletionSalon[]> {
    return this.run("deletionPreview", () => (this.script.deletion ?? []).filter((one) => this.person.salons.some((salon) => salon.businessId === one.businessId)));
  }

  closurePreview(): Promise<ClosurePreview> {
    return this.run("closurePreview", () => this.script.closure ?? { openAppointments: 0, owedCents: 0, clients: 0, pets: 0, otherMembers: 0 });
  }

  closeSalon(businessId: string, name: string, idempotencyKey: string): Promise<Date> {
    return this.sensitive(
      "closeSalon",
      () => {
        const erasedAfter = new Date(1_800_709_200_000);
        const salon = this.person.salons.find((one) => one.businessId === businessId);
        if (salon) this.person = { ...this.without(businessId), closedSalons: [...this.person.closedSalons, { businessId, businessName: salon.businessName, erasedAfter }] };
        return erasedAfter;
      },
      businessId,
      name,
      idempotencyKey,
    );
  }

  leaveSalon(businessId: string): Promise<Person> {
    return this.sensitive("leaveSalon", () => (this.person = this.without(businessId)), businessId);
  }

  reopenSalon(businessId: string): Promise<Person> {
    return this.sensitive(
      "reopenSalon",
      () => {
        const closed = this.person.closedSalons.find((salon) => salon.businessId === businessId);
        if (!closed) throw fail({ kind: "notFound" });
        this.person = {
          ...this.person,
          closedSalons: this.person.closedSalons.filter((salon) => salon !== closed),
          salons: [...this.person.salons, { businessId, businessName: closed.businessName, memberId: "scripted-member", roles: { owner: true, frontDesk: false, groomer: false } }],
        };
        return this.person;
      },
      businessId,
    );
  }

  deleteAccount(idempotencyKey: string): Promise<void> {
    return this.run(
      "deleteAccount",
      () => {
        // The same try again, after the account is gone, is told it worked.
        if (this.isGone) return;
        if (this.asksIdentity) throw fail({ kind: "account", reason: "identityNeeded" });
        this.isGone = true;
      },
      idempotencyKey,
    );
  }
}

type SalonCall = "locations" | "staff" | "day" | "visit" | "surcharges" | "apply" | "accept";

/** One change that reached the salon, with the try it came in. */
export interface Received {
  what: { change: VisitChange } | { price: AcceptedPrice };
  visitId: string;
  attempt: Attempt;
}

export interface SalonScript {
  locations?: SalonLocation[];
  staff?: StaffMember[];
  day?: SalonDay;
  visits?: VisitDetail[];
  surcharges?: Surcharge[];
  /** What the salon offers besides what is on the visits. */
  services?: BookedService[];
}

export class ScriptedSalon implements SalonAPI {
  readonly calls: SalonCall[] = [];
  /** The "location/date" of each day that was asked for, in order. */
  readonly askedDays: string[] = [];
  /** Every change that arrived, in order, whether or not it was a repeat. */
  readonly received: Received[] = [];

  private allLocations: SalonLocation[];
  private allStaff: StaffMember[];
  private readonly allSurcharges: Surcharge[];
  private readonly days = new Map<string, SalonDay>();
  private anyDay: SalonDay | undefined;
  private nextDays: SalonDay[] = [];
  private readonly details = new Map<string, VisitDetail>();
  private readonly failures = new Map<SalonCall, Failure>();
  private readonly applied = new Set<string>();
  /** The visits a step changed here. */
  private readonly moved = new Set<string>();
  private lostAnswers = 0;
  private holds: Promise<void> | undefined;

  constructor(private readonly script: SalonScript = {}) {
    this.allLocations = script.locations ?? [];
    this.allStaff = script.staff ?? [];
    this.allSurcharges = script.surcharges ?? [];
    this.anyDay = script.day;
    for (const detail of script.visits ?? []) this.details.set(detail.visit.id, detail);
  }

  /** Someone changes the salon's settings on another page. */
  setSalon({ locations, staff }: { locations: SalonLocation[]; staff: StaffMember[] }): void {
    this.allLocations = locations;
    this.allStaff = staff;
  }

  /** Applies the next changes and then loses the answer, as a connection that drops on the way back does. */
  loseAnswers(count: number): void {
    this.lostAnswers = count;
  }

  /** Makes every later call of this kind fail, until `succeed` undoes it. */
  fail(call: SalonCall, failure: Failure): void {
    this.failures.set(call, failure);
  }

  succeed(call: SalonCall): void {
    this.failures.delete(call);
  }

  /** Replaces a visit, as when someone else at the salon moved it. */
  /** The visit as it stands now, without a call. */
  current(visitId: string): VisitDetail | undefined {
    return this.details.get(visitId);
  }

  setVisit(detail: VisitDetail): void {
    this.details.set(detail.visit.id, detail);
  }

  /** Changes a visit the way a step does, so the day shows it too. */
  change(visitId: string, work: (detail: VisitDetail) => VisitDetail): VisitDetail | undefined {
    const detail = this.details.get(visitId);
    if (!detail) return undefined;
    const changed = work(detail);
    this.details.set(visitId, changed);
    this.moved.add(visitId);
    return changed;
  }

  /** Every visit as it stands. */
  get everyVisit(): VisitDetail[] {
    return [...this.details.values()];
  }

  /** The time zone a location keeps its days in. */
  zoneOf(locationId: string): string | undefined {
    return this.allLocations.find((location) => location.id === locationId)?.timeZone;
  }

  /** These visits with what each still owes, after the money recorded here since. */
  stillUnpaid(visits: UnpaidVisit[] | undefined): UnpaidVisit[] | undefined {
    return visits?.map((visit) => ({ ...visit, dueCents: this.details.get(visit.id)?.visit.dueCents ?? visit.dueCents })).filter((visit) => visit.dueCents > 0);
  }

  /** The day every location answers with, whatever the date, or one location's day. */
  setDay(day: SalonDay, locationId?: string): void {
    if (locationId) this.days.set(locationId, day);
    else this.anyDay = day;
  }

  /** The next answers to the day, in order, before the usual one. */
  answerNext(...days: SalonDay[]): void {
    this.nextDays = days;
  }

  /** Keeps every answer back until the returned function is called. A scene uses it to stay in a waiting state. */
  hold(): () => void {
    let release = () => {};
    this.holds = new Promise((resolve) => {
      release = resolve;
    });
    return release;
  }

  private async run<T>(call: SalonCall, answer: () => T | undefined): Promise<T> {
    await Promise.resolve();
    if (this.holds) await this.holds;
    this.calls.push(call);
    const failure = this.failures.get(call);
    if (failure) throw fail(failure);
    const value = answer();
    if (value === undefined) throw fail({ kind: "notFound" });
    return value;
  }

  locations(): Promise<SalonLocation[]> {
    return this.run("locations", () => this.allLocations);
  }

  staff(): Promise<StaffMember[]> {
    return this.run("staff", () => this.allStaff);
  }

  day(serviceDate: string, locationId: string): Promise<SalonDay> {
    return this.run("day", () => {
      this.askedDays.push(`${locationId}/${serviceDate}`);
      const day = this.nextDays.shift() ?? this.days.get(locationId) ?? this.anyDay;
      if (!day) return undefined;
      // A visit that was moved here shows as moved in the day too, as it would at a real salon.
      const visits = day.visits.map((visit) => (this.moved.has(visit.id) ? (this.details.get(visit.id)?.visit ?? visit) : visit));
      return { ...day, visits, serviceDate };
    });
  }

  visit(visitId: string): Promise<VisitDetail> {
    return this.run("visit", () => this.details.get(visitId));
  }

  surcharges(): Promise<Surcharge[]> {
    return this.run("surcharges", () => this.allSurcharges);
  }

  apply(change: VisitChange, visitId: string, _businessId: string, attempt: Attempt): Promise<VisitDetail> {
    return this.run("apply", () => {
      this.received.push({ what: { change }, visitId, attempt });
      let detail = this.details.get(visitId);
      if (!detail) return undefined;
      // A try the salon has seen before changes nothing: it gets the visit as it stands.
      if (!this.applied.has(attempt.key)) {
        const { status, dropOffFrom } = detail.visit;
        if (change.kind === "checkIn" && status === "scheduled" && !this.isSameDay(attempt.at, dropOffFrom)) throw fail({ kind: "refused", reason: "notToday" });
        this.applied.add(attempt.key);
        const moved = movedBy(detail, change, attempt.at);
        if (!moved) throw fail({ kind: "moved", conflict: { status: detail.visit.status, at: detail.visit.statusSince } });
        detail = moved;
        this.details.set(visitId, detail);
        this.moved.add(visitId);
      }
      this.maybeLose();
      return detail;
    });
  }

  accept(price: AcceptedPrice, visitId: string, _businessId: string, attempt: Attempt): Promise<number> {
    return this.run("accept", () => {
      this.received.push({ what: { price }, visitId, attempt });
      const detail = this.details.get(visitId);
      if (!detail) return undefined;
      const total = price.lines.reduce((sum, line) => sum + line.cents, 0);
      const known = [...detail.services, ...(this.script.services ?? [])];
      const services = price.lines.flatMap((line) => (line.kind === "service" ? (known.find((service) => service.id === line.id) ?? []) : []));
      const money = detail.money && { ...detail.money, balance: balanceOf(total, detail.money.entries) };
      const isLower = detail.visit.status === "ready" && detail.acceptedTotalCents !== undefined;
      if (!this.applied.has(attempt.key)) {
        this.applied.add(attempt.key);
        if (isLower && total > (detail.acceptedTotalCents ?? 0)) throw fail({ kind: "invalid", fields: ["lines"] });
        if (detail.visit.status !== "checked_in" && detail.visit.status !== "in_progress" && !isLower) {
          throw fail({ kind: "moved", conflict: { status: detail.visit.status, at: detail.visit.statusSince } });
        }
        this.details.set(visitId, {
          ...detail,
          visit: {
            ...detail.visit,
            isPriceAccepted: true,
            dueCents: money?.balance.dueCents ?? total,
            services: services.map((service) => service.name),
            quotedFromCents: services.reduce((sum, service) => sum + service.fromCents, 0),
            quotedToCents: services.reduce((sum, service) => sum + service.toCents, 0),
          },
          services,
          money,
          acceptedTotalCents: total,
          acceptedLines: price.lines,
          acceptance: { id: attempt.key, by: price.acceptedBy, method: price.method, at: attempt.at },
        });
        this.moved.add(visitId);
      }
      this.maybeLose();
      return total;
    });
  }

  private isSameDay(one: Date, other: Date): boolean {
    const zone = this.allLocations[0]?.timeZone ?? "America/Puerto_Rico";
    return serviceDate(one, zone) === serviceDate(other, zone);
  }

  private maybeLose(): void {
    if (this.lostAnswers > 0) {
      this.lostAnswers -= 1;
      throw fail({ kind: "noAnswer" });
    }
  }
}

/** The steps the server offers from each status to a person who may take them all. A pet is checked in only on its day. */
export function stepsFrom(status: VisitStatus, isToday = true): VisitStep[] {
  switch (status) {
    case "scheduled":
      return isToday ? ["check_in", "cancel", "mark_no_show", "reschedule", "change_services"] : ["cancel", "reschedule", "change_services"];
    case "checked_in":
      return ["accept_price", "start", "mark_ready"];
    case "in_progress":
      return ["accept_price", "mark_ready"];
    case "ready":
      return ["pick_up", "return_to_grooming", "lower_price"];
    default:
      return [];
  }
}

/** The visit after one step, by the server's own rules. Undefined when the step does not start from where the visit stands. */
function movedBy(detail: VisitDetail, change: VisitChange, moment: Date): VisitDetail | undefined {
  const before = detail.visit.status;
  let after: VisitStatus;
  let correction: string | undefined;
  switch (change.kind) {
    case "checkIn":
      if (before !== "scheduled") return undefined;
      after = "checked_in";
      break;
    case "undoCheckIn":
      if (before !== "checked_in") return undefined;
      after = "scheduled";
      correction = change.reason;
      break;
    case "start":
      if (before !== "checked_in") return undefined;
      after = "in_progress";
      break;
    case "markReady":
      if (before !== "checked_in" && before !== "in_progress") return undefined;
      after = "ready";
      break;
    case "returnToGrooming":
      if (before !== "ready") return undefined;
      after = "in_progress";
      correction = change.reason;
      break;
  }
  return {
    ...detail,
    visit: { ...detail.visit, status: after, statusSince: moment, steps: stepsFrom(after) },
    events: [
      ...detail.events,
      {
        id: `event-${detail.events.length + 1}`,
        status: after,
        from: before,
        at: moment,
        actorId: detail.events.at(-1)?.actorId ?? "",
        correctionReason: correction,
      },
    ],
  };
}
