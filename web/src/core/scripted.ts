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

type AccountCall = "sendCode" | "signIn" | "me" | "setName" | "accept" | "decline" | "createSalon" | "signOut";

export class ScriptedAccount implements AccountAPI {
  readonly calls: AccountCall[] = [];
  readonly sentDrafts: SalonDraft[] = [];
  private readonly failures = new Map<AccountCall, Failure>();

  constructor(public person: Person) {}

  /** Makes every later call of this kind fail, until `succeed` undoes it. */
  fail(call: AccountCall, failure: Failure): void {
    this.failures.set(call, failure);
  }

  succeed(call: AccountCall): void {
    this.failures.delete(call);
  }

  private async run<T>(call: AccountCall, change: () => T): Promise<T> {
    await Promise.resolve();
    this.calls.push(call);
    const failure = this.failures.get(call);
    if (failure) throw fail(failure);
    return change();
  }

  sendCode(): Promise<void> {
    return this.run("sendCode", () => undefined);
  }

  signIn(): Promise<Person> {
    return this.run("signIn", () => this.person);
  }

  me(): Promise<Person> {
    return this.run("me", () => this.person);
  }

  setName(name: string): Promise<Person> {
    return this.run("setName", () => {
      this.person = { ...this.person, name, version: this.person.version + 1 };
      return this.person;
    });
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
