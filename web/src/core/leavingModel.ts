import type { ClosurePreview, DeletionSalon } from "./access";
import { AccountErrands } from "./accountErrands";
import { type Failure, failureOf } from "./failure";
import type { Session } from "./session";
import type { TeamMember } from "./setup";
import { serviceDate } from "./dayWords";

export type LeavingWork = "readingPeople" | "makingOwner" | "readingClosure" | "closing" | "leaving" | "deleting";

/** Leaving a salon, handing it over, closing it, and deleting the account. */
export class LeavingModel extends AccountErrands<LeavingWork> {
  salons: DeletionSalon[] | undefined;
  failure: Failure | undefined;
  /** Whoever could own the salon that is being handed over. */
  people: TeamMember[] | undefined;
  personId: string | undefined;
  closure: ClosurePreview | undefined;
  /** The salon's name as the person types it, before it closes. */
  typedName = "";
  /** The salon that just closed, and the last day it can be opened again. */
  closed: { name: string; until: Date } | undefined;

  constructor(
    session: Session,
    private readonly now: () => Date = () => new Date(),
    start: Partial<Pick<LeavingModel, "salons" | "failure" | "people" | "personId" | "closure" | "typedName" | "closed">> = {},
  ) {
    super(session);
    Object.assign(this, start);
  }

  async load(): Promise<void> {
    try {
      this.salons = await this.session.account.deletionPreview();
      this.failure = undefined;
    } catch (error) {
      const failure = failureOf(error);
      if (failure.kind === "signedOut") return this.session.expire();
      this.failure = failure;
    }
    this.changed();
  }

  /** The salons that would be left without an owner. Each is handed over or closed first. */
  get undecided(): DeletionSalon[] {
    return (this.salons ?? []).filter((salon) => salon.isOnlyOwner);
  }

  get canDelete(): boolean {
    return this.salons !== undefined && this.undecided.length === 0;
  }

  /** Empties what one dialog gathered. */
  reset(): void {
    this.people = undefined;
    this.personId = undefined;
    this.closure = undefined;
    this.typedName = "";
    this.settle();
    this.changed();
  }

  // ── Another owner ────────────────────────────────────────────────────────

  async readPeople(businessId: string): Promise<void> {
    const mine = this.session.person?.salons.find((salon) => salon.businessId === businessId)?.memberId;
    const done = await this.run("readingPeople", () => this.session.desk.setup.book(businessId, (zone) => serviceDate(this.now(), zone)));
    if (!done) return;
    this.saved = undefined;
    this.people = done.answer.members.filter((member) => member.status === "active" && member.id !== mine);
    if (this.people.length === 1) this.personId = this.people[0]?.id;
    this.changed();
  }

  choosePerson(id: string): void {
    this.personId = id;
    this.trouble = undefined;
    this.changed();
  }

  async makeOwner(businessId: string): Promise<boolean> {
    const member = this.people?.find((one) => one.id === this.personId);
    if (!member) return false;
    const change = { ...member, roles: { ...member.roles, owner: true } };
    const done = await this.run("makingOwner", () =>
      this.session.desk.setup.apply({ kind: "member", member: change }, businessId, { key: this.keyFor(`owner ${businessId} ${member.id} ${member.version}`), at: this.now() }),
    );
    if (!done) {
      // Somebody changed that person first. The list is read again, and what happened stays on the page.
      if (this.trouble?.failure.kind === "conflict") {
        const { trouble } = this;
        await this.readPeople(businessId);
        this.trouble ??= trouble;
        this.changed();
      }
      return false;
    }
    await this.load();
    return true;
  }

  // ── Closing ──────────────────────────────────────────────────────────────

  async readClosure(businessId: string): Promise<void> {
    const done = await this.run("readingClosure", () => this.session.account.closurePreview(businessId));
    if (!done) return;
    this.saved = undefined;
    this.closure = done.answer;
    this.changed();
  }

  typeName(text: string): void {
    this.typedName = text;
    this.trouble = undefined;
    this.changed();
  }

  /** The name has to be the salon's, so nobody closes one by accident. Capitals make no difference. */
  matches(name: string): boolean {
    const plain = (text: string) => text.trim().replace(/\s+/g, " ").toLocaleLowerCase();
    return plain(this.typedName) === plain(name);
  }

  async close(businessId: string, name: string): Promise<boolean> {
    if (!this.matches(name)) return false;
    const typed = this.typedName.trim();
    const done = await this.run("closing", () => this.session.account.closeSalon(businessId, typed, this.keyFor(`close ${businessId}`)));
    if (!done) return false;
    this.closed = { name, until: done.answer };
    this.salons = this.salons?.filter((salon) => salon.businessId !== businessId);
    this.changed();
    return true;
  }

  /** Reads who the person is now, once they are done looking at what happened. */
  async refreshPerson(): Promise<void> {
    try {
      this.session.update(await this.session.account.me());
    } catch (error) {
      if (failureOf(error).kind === "signedOut") this.session.expire();
    }
  }

  // ── Leaving ──────────────────────────────────────────────────────────────

  async leave(businessId: string): Promise<boolean> {
    const done = await this.run("leaving", () => this.session.account.leaveSalon(businessId));
    if (!done) return false;
    this.salons = this.salons?.filter((salon) => salon.businessId !== businessId);
    this.session.update(done.answer);
    return true;
  }

  /** Sending it again after a lost answer uses the same try. The server says it worked, also once the account is gone. */
  async deleteAccount(): Promise<void> {
    if (!this.canDelete) return;
    const done = await this.run("deleting", () => this.session.account.deleteAccount(this.keyFor("delete")));
    if (done) this.session.accountDeleted();
    // Somebody may have made this person the only owner since.
    else if (this.trouble?.failure.kind === "account") await this.load();
  }
}
