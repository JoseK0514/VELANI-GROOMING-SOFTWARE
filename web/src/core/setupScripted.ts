import type { Person } from "./account";
import { type Failure, fail } from "./failure";
import type { Attempt } from "./salon";
import { type ComingVisits, holderOf, type SetupAPI, type SetupBook, type SetupChange, type SetupLocation, type TeamMember, yearAfter } from "./setup";
import { isOffered } from "./setupDrafts";

type SetupCall = "book" | "remove" | SetupChange["kind"];

/**
 * A salon's setup that answers from a script instead of the server, by the
 * server's rules. Tests and the scenes use it. The app itself never does.
 */
export class ScriptedSetup implements SetupAPI {
  readonly calls: SetupCall[] = [];
  /** Every change that reached the salon, with the try it came in. */
  readonly received: { change: SetupChange; key: string }[] = [];
  /** The visits that still name a person. */
  visits = new Map<string, ComingVisits>();

  private readonly failures = new Map<SetupCall, Failure>();
  private lost: SetupCall | undefined;
  private held = false;
  private readonly answered = new Set<string>();

  /** @param account Whose name and roles follow the changes, the way the server's answer to "who am I" does. */
  constructor(
    public book_: SetupBook,
    private readonly account?: { person: Person; asksIdentity?: boolean },
  ) {}

  /** Makes every later call of this kind fail, until `succeed` undoes it. */
  fail(call: SetupCall, failure: Failure): void {
    this.failures.set(call, failure);
  }

  succeed(call: SetupCall): void {
    this.failures.delete(call);
  }

  /** The next call of this kind reaches the salon, and its answer is lost on the way back. */
  loseAnswer(call: SetupCall): void {
    this.lost = call;
  }

  /** Never answers a call again, for a picture of the wait. */
  hold(): void {
    this.held = true;
  }

  async book(_businessId: string, today: (zone: string) => string): Promise<SetupBook> {
    await this.reach("book");
    const day = today(this.book_.locations[0]?.timeZone ?? "UTC");
    return { ...this.book_, timeOff: this.book_.timeOff.filter((one) => one.lastDay >= day && one.firstDay <= yearAfter(day)) };
  }

  async apply(change: SetupChange, _businessId: string, attempt: Attempt): Promise<number | undefined> {
    await this.reach(change.kind);
    this.allow(change.kind !== "timeOff" && change.kind !== "endTimeOff", ownerChange(change, this.book_));
    this.received.push({ change, key: attempt.key });
    if (!this.answered.has(attempt.key)) {
      this.book_ = applied(change, this.book_);
      this.answered.add(attempt.key);
      this.tellAccount();
    }
    this.answer(change.kind);
    const holder = holderOf(change);
    return [...this.book_.locations, ...this.book_.members].find((one) => one.id === holder)?.version;
  }

  async remove(memberId: string, _businessId: string, attempt: Attempt): Promise<ComingVisits | undefined> {
    await this.reach("remove");
    this.allow(true, this.book_.members.find((one) => one.id === memberId)?.roles.owner === true);
    const visits = this.visits.get(memberId);
    if (visits) return visits;
    if (!this.answered.has(attempt.key)) {
      const member = this.book_.members.find((one) => one.id === memberId);
      if (!member || member.status === "removed") throw fail({ kind: "notFound" });
      keepOwner(this.book_, member, undefined);
      this.book_ = { ...this.book_, members: this.book_.members.map((one) => (one === member ? { ...one, status: "removed", shifts: [], version: one.version + 1 } : one)) };
      this.answered.add(attempt.key);
    }
    this.answer("remove");
    return undefined;
  }

  private async reach(call: SetupCall): Promise<void> {
    await Promise.resolve();
    this.calls.push(call);
    if (this.held) await new Promise(() => undefined);
    const failure = this.failures.get(call);
    if (failure) throw fail(failure);
  }

  /** A PIN runs the day only, and an owner is changed only by somebody who just proved who they are. */
  private allow(isPersonal: boolean, isAboutOwner: boolean): void {
    if (isPersonal && this.account?.person.session.isStaff) throw fail({ kind: "refused", reason: "personalNeeded" });
    if (isAboutOwner && this.account?.asksIdentity) throw fail({ kind: "account", reason: "identityNeeded" });
  }

  private answer(call: SetupCall): void {
    if (this.lost !== call) return;
    this.lost = undefined;
    throw fail({ kind: "noAnswer" });
  }

  private tellAccount(): void {
    const account = this.account;
    if (!account) return;
    const salons = account.person.salons.map((salon) => {
      const member = this.book_.members.find((one) => one.id === salon.memberId);
      return member ? { ...salon, businessName: this.book_.salon.name, roles: member.roles } : salon;
    });
    account.person = { ...account.person, salons };
  }
}

/** Whether the change invites an owner, emails their invitation, or gives or takes the role. */
function ownerChange(change: SetupChange, book: SetupBook): boolean {
  const isOwner = (id: string) => book.members.find((one) => one.id === id)?.roles.owner === true;
  if (change.kind === "invite") return change.member.roles.owner;
  if (change.kind === "invitation") return isOwner(change.memberId);
  return change.kind === "member" && change.member.roles.owner !== isOwner(change.member.id);
}

const invalid = (field: string) => fail({ kind: "invalid", fields: [field] });

/** Replaces the entry with this id by its next version, unless someone changed it first. */
function next<T extends { id: string; version: number }>(list: T[], wanted: T): T[] {
  const now = list.find((one) => one.id === wanted.id);
  if (!now) throw fail({ kind: "notFound" });
  if (now.version !== wanted.version) throw fail({ kind: "conflict" });
  return list.map((one) => (one === now ? { ...wanted, version: wanted.version + 1 } : one));
}

/** A salon keeps at least one owner who can sign in. */
function keepOwner(book: SetupBook, before: TeamMember, after: TeamMember | undefined): void {
  if (!before.roles.owner || before.status !== "active" || after?.roles.owner) return;
  if (!book.members.some((one) => one.id !== before.id && one.roles.owner && one.status === "active")) throw invalid("isOwner");
}

function applied(change: SetupChange, book: SetupBook): SetupBook {
  const withMember = (id: string, version: number, set: Partial<TeamMember>): SetupBook => {
    const member = book.members.find((one) => one.id === id && one.status !== "removed");
    if (!member) throw fail({ kind: "notFound" });
    return { ...book, members: next(book.members, { ...member, ...set, version }) };
  };
  const withLocation = (id: string, version: number, set: Partial<SetupLocation>): SetupBook => {
    const location = book.locations.find((one) => one.id === id);
    if (!location) throw fail({ kind: "notFound" });
    return { ...book, locations: next(book.locations, { ...location, ...set, version }) };
  };
  switch (change.kind) {
    case "salon":
      if (!change.salon.offersWindows && !change.salon.offersExactTimes) throw invalid("offersDropOffWindows");
      if (change.salon.version !== book.salon.version) throw fail({ kind: "conflict" });
      return { ...book, salon: { ...change.salon, version: change.salon.version + 1 } };
    case "location":
      return { ...book, locations: next(book.locations, change.location) };
    case "hours":
      return withLocation(change.locationId, change.version, { hours: change.hours });
    case "windows": {
      const hours = book.locations.find((one) => one.id === change.locationId)?.hours ?? [];
      const after = withLocation(change.locationId, change.version, { windows: change.windows });
      const outside = change.windows.findIndex((window) => !isOffered(window, hours));
      if (outside >= 0) throw invalid(`windows.${outside}`);
      return after;
    }
    case "newService":
      return { ...book, services: [...book.services, change.service] };
    case "service":
      return { ...book, services: next(book.services, change.service) };
    case "newCharge":
      return { ...book, charges: [...book.charges, change.charge] };
    case "charge":
      return { ...book, charges: next(book.charges, change.charge) };
    case "newAgreement":
      return { ...book, agreements: [...book.agreements, change.agreement] };
    case "agreement":
      return { ...book, agreements: next(book.agreements, change.agreement) };
    case "agreementText":
      return {
        ...book,
        agreements: book.agreements.map((one) =>
          one.id === change.agreementId ? { ...one, textId: change.textId, number: one.number + 1, text: change.text, version: one.version + 1 } : one,
        ),
      };
    case "invite":
      if (book.members.some((one) => one.status !== "removed" && one.email === change.member.email)) throw invalid("email");
      return { ...book, members: [...book.members, change.member] };
    case "member": {
      const before = book.members.find((one) => one.id === change.member.id);
      if (before) keepOwner(book, before, change.member);
      return { ...book, members: next(book.members, change.member) };
    }
    case "shifts":
      return withMember(change.memberId, change.version, { shifts: change.shifts });
    case "performs":
      return withMember(change.memberId, change.version, { serviceIds: change.serviceIds });
    case "invitation": {
      const member = book.members.find((one) => one.id === change.memberId);
      if (!member) throw fail({ kind: "notFound" });
      if (member.status !== "invited") throw invalid("memberId");
      return withMember(member.id, member.version, { invitationSentAt: new Date("2026-12-24T14:48:00Z") });
    }
    case "timeOff":
      return { ...book, timeOff: [...book.timeOff, change.timeOff] };
    case "endTimeOff":
      if (!book.timeOff.some((one) => one.id === change.id)) throw fail({ kind: "notFound" });
      return { ...book, timeOff: book.timeOff.filter((one) => one.id !== change.id) };
  }
}
