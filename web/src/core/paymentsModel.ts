import type { Membership } from "./account";
import { type Failure, failureOf, mayBeSaved } from "./failure";
import { newId } from "./http";
import { Model } from "./model";
import type { NewEntry, NewRelease } from "./payments";
import { PaymentDraft, RefundDraft, someoneElse } from "./paymentsDraft";
import type { UnpaidVisit } from "./clients";
import { amountText, type MoneyEntry, noMoney, overpaidCents, refundable, undoRule, type VisitMoney } from "./paymentsMoney";
import type { Attempt, StaffMember, VisitDetail } from "./salon";
import type { Session } from "./session";
import type { Unfinished } from "./unfinished";
import type { Outcome, VisitModel } from "./visitModel";

/** One thing the server is asked to save. */
export type Part = { kind: "payment" | "tip" | "undo" | "refund"; entry: NewEntry } | { kind: "handOver"; release: NewRelease };
export type PartKind = Part["kind"];

export interface PlannedPart {
  part: Part;
  attempt: Attempt;
  state: "waiting" | "notConfirmed" | "saved";
}

/** What one press of the button asks for. */
export type Job = "pickUp" | "takePayment" | "addPayment" | "undo" | "refund";

/** The parts of one press, in the order they are sent. */
export interface Plan {
  job: Job;
  parts: PlannedPart[];
}

export type MoneyCause =
  | Failure
  | { kind: "paymentsChanged" }
  /** The app or the page was closed before the press ended. */
  | { kind: "interrupted" }
  /** The visit was read after the answer was lost, and it does not show it. */
  | { kind: "notThere" };

/** A part that did not go through. */
export interface MoneyTrouble {
  part: PartKind;
  cause: MoneyCause;
  /** It was sent and no answer came back, so it may have been saved. */
  isUnconfirmed: boolean;
  /** What the same press had already saved. */
  saved: Part[];
}

/** What the server confirmed, for the words that say so. */
export interface Confirmation {
  parts: Part[];
  /** The entries it added, so the screen can show where they went. */
  entryIds: string[];
  dueCents: number;
}

export type MoneySheet = { kind: "pickUp" } | { kind: "takePayment" } | { kind: "entry"; entryId: string } | { kind: "refund"; entryId: string };

export interface PaymentsStart {
  sheet?: MoneySheet;
  draft?: PaymentDraft;
  refund?: RefundDraft;
  working?: PartKind;
  trouble?: MoneyTrouble;
  stuck?: Plan;
  earlier?: UnpaidVisit[];
  done?: Confirmation;
  now?: () => Date;
  /** Where a press that is not finished is kept on this device. */
  unfinished?: Unfinished;
}

/**
 * The money of one visit, and handing the pet over.
 *
 * Money goes first, then the tip, then the pet. A completed visit cannot go
 * back, while money can be recorded at any time, so what the client paid is
 * on the books before the pet leaves.
 *
 * Each part keeps its own try until the server confirms it. When one part
 * fails, the parts before it are saved and never sent again, and the rest
 * waits in `stuck` to be sent as it was. This device keeps that until it is
 * finished, so closing the app halfway neither loses it nor repeats it.
 */
export class PaymentsModel extends Model {
  sheet: MoneySheet | undefined;
  draft: PaymentDraft | undefined;
  refund: RefundDraft | undefined;
  /** What is on its way to the server. */
  working: PartKind | undefined;
  trouble: MoneyTrouble | undefined;
  /** A press that was saved in part, or that got no answer. It is finished or checked before anything new is sent. */
  stuck: Plan | undefined;
  /** What was saved last. It stays on screen until the next press. */
  done: Confirmation | undefined;
  /** What this client owes from other visits. Undefined until it is read, and for a person who may not see it. */
  earlier: UnpaidVisit[] | undefined;
  /** What the client owes from other visits could not be read. */
  earlierFailed = false;
  /** How many presses the server has confirmed. */
  saves = 0;

  private readonly now: () => Date;
  private readonly unfinished: Unfinished | undefined;
  /** The visit is being read to see what was saved. */
  isChecking = false;
  /** Why what stopped is held against the next reading of the visit. Undefined when nothing waits for one. */
  private awaits: "interrupted" | "notThere" | undefined;
  private staff: StaffMember[] = [];

  constructor(
    private readonly session: Session,
    readonly salon: Membership,
    private readonly visit: VisitModel,
    start: PaymentsStart = {},
  ) {
    super();
    this.sheet = start.sheet;
    this.draft = start.draft;
    this.refund = start.refund;
    this.working = start.working;
    this.trouble = start.trouble;
    this.stuck = start.stuck;
    this.done = start.done;
    this.earlier = start.earlier;
    this.now = start.now ?? (() => new Date());
    this.unfinished = start.unfinished;
    const kept = this.stuck ? undefined : this.unfinished?.read(visit.visitId).money;
    if (!kept) return;
    this.awaits = "interrupted";
    this.stuck = { ...kept, parts: kept.parts.map((one) => ({ ...one, attempt: { ...one.attempt, at: new Date(one.attempt.at) } })) };
    this.trouble = this.troubleIn(this.stuck, { kind: "interrupted" }, false);
  }

  /** The visit was read. A press nobody knows the end of is held against it once: what the visit shows is saved, and the rest was not. */
  seen(detail: VisitDetail): void {
    const plan = this.stuck;
    const kind = this.awaits;
    if (!plan || !kind || this.working) return;
    this.awaits = undefined;
    settle(plan, detail);
    if (plan.parts.every((one) => one.state === "saved")) return this.confirm(plan);
    for (const one of plan.parts) if (one.state === "notConfirmed") one.state = "waiting";
    if (plan.parts.some((one) => one.state === "waiting" && one.part.kind === "handOver") && detail.visit.status !== "ready") {
      // Someone else handed the pet over since. The visit shows who took it and what was paid.
      this.stuck = undefined;
      this.trouble = undefined;
    } else {
      this.trouble = this.troubleIn(plan, { kind }, false);
    }
    this.keep(this.stuck);
  }

  private keep(plan: Plan | undefined): void {
    this.unfinished?.write(this.visit.visitId, "money", plan);
  }

  get detail(): VisitDetail | undefined {
    return this.visit.detail;
  }

  get money(): VisitMoney {
    return this.visit.detail?.money ?? noMoney;
  }

  get dueCents(): number {
    return this.visit.visit?.dueCents ?? 0;
  }

  /** The main step money gives a visit: handing the pet over, or collecting what a pet that left still owes. */
  get step(): "pickUp" | "takePayment" | undefined {
    const visit = this.visit.visit;
    if (!visit || !this.detail) return undefined;
    if (visit.status === "ready") return visit.steps.includes("pick_up") ? "pickUp" : undefined;
    return visit.status === "completed" && visit.dueCents > 0 ? "takePayment" : undefined;
  }

  /** The server takes money at any status, so what is owed can be paid before pickup, and a tip can come after it. */
  get quietStep(): "takePayment" | "addTip" | undefined {
    const visit = this.visit.visit;
    if (!visit || !this.detail || this.step) return undefined;
    if (visit.status === "completed") return "addTip";
    return visit.status !== "ready" && visit.dueCents > 0 ? "takePayment" : undefined;
  }

  undoRule(entry: MoneyEntry): "yes" | "no" | "refundFirst" {
    return undoRule(entry, this.money, this.salon.roles.owner);
  }

  /** What an owner may still return from an entry. Nobody else records a refund. */
  refundableCents(entry: MoneyEntry): number {
    return this.salon.roles.owner ? refundable(entry, this.money) : 0;
  }

  /** What the client should get back after the price went down. */
  get giveBackCents(): number {
    return this.visit.visit?.isPriceAccepted ? overpaidCents(this.money) : 0;
  }

  /** Where an owner gives it back from: the last payment that still has money to return. */
  get giveBackFrom(): MoneyEntry | undefined {
    return this.giveBackCents > 0 ? this.money.entries.filter((entry) => this.refundableCents(entry) > 0).at(-1) : undefined;
  }

  /** The entry the open screen is about. */
  get entry(): MoneyEntry | undefined {
    const sheet = this.sheet;
    if (sheet?.kind !== "entry" && sheet?.kind !== "refund") return undefined;
    return this.money.entries.find((entry) => entry.id === sheet.entryId);
  }

  open(sheet: MoneySheet, staff: StaffMember[]): void {
    const detail = this.detail;
    if (!detail || this.working) return;
    this.staff = staff;
    this.done = undefined;
    if (this.stuck) {
      // Something may have been saved without an answer. That is settled first.
      this.sheet = this.sheetFor(this.stuck);
    } else {
      this.trouble = undefined;
      this.sheet = sheet;
      if (sheet.kind === "pickUp" || sheet.kind === "takePayment") {
        this.draft = new PaymentDraft(detail, staff, sheet.kind === "pickUp");
        void this.loadEarlier();
      } else if (sheet.kind === "refund" && this.entry) {
        this.refund = this.refundOf(this.entry);
      }
    }
    this.changed();
  }

  /** Owners and front desk see what a client owes from other visits. The server tells nobody else. */
  async loadEarlier(): Promise<void> {
    const client = this.visit.visit?.customerId;
    if (!client || this.earlier || !(this.salon.roles.owner || this.salon.roles.frontDesk)) return;
    this.earlierFailed = false;
    try {
      const { unpaid = [] } = await this.session.desk.clients.client(client, this.salon.businessId);
      this.earlier = unpaid.filter((one) => one.id !== this.visit.visitId);
    } catch (error) {
      if (failureOf(error).kind === "signedOut") return this.session.expire();
      this.earlierFailed = true;
    }
    this.changed();
  }

  /** Starts at what the client should get back, or at all of it when nothing says less. */
  private refundOf(entry: MoneyEntry): RefundDraft {
    const most = this.refundableCents(entry);
    return new RefundDraft(entry, most, Math.min(most, this.giveBackCents || most));
  }

  private sheetFor(plan: Plan): MoneySheet {
    if (plan.job === "takePayment") return { kind: "takePayment" };
    const first = plan.parts[0]?.part;
    if ((plan.job === "undo" || plan.job === "refund") && first && first.kind !== "handOver") {
      return { kind: plan.job === "undo" ? "entry" : "refund", entryId: first.entry.answersId ?? "" };
    }
    return { kind: "pickUp" };
  }

  /** Closes the screen. A press that is not settled is checked against the visit, so nothing saved stays hidden. */
  async close(): Promise<void> {
    if (this.working || this.isChecking) return;
    this.sheet = undefined;
    // The screen said it already. The visit behind it shows the entry and does not say it again.
    this.done = undefined;
    if (!this.stuck) {
      if (this.trouble && !isPast(this.trouble)) this.trouble = undefined;
      this.changed();
      return;
    }
    this.changed();
    if ((await this.read()) !== undefined) return;
    if (this.sheet) return;
    this.settled();
    this.changed();
  }

  /** Call after the draft changes, so the screen draws it. */
  edited(): void {
    // What was wrong with the last press says nothing about the new answer.
    if (!this.stuck) this.trouble = undefined;
    this.changed();
  }

  /** The one button: the money, the tip, and the pet when it is a pickup. */
  finish(): Promise<Outcome> {
    const draft = this.draft;
    if (!draft) return Promise.resolve("notSaved");
    if (draft.need) {
      draft.asks += 1;
      this.changed();
      return Promise.resolve("notSaved");
    }
    const parts: Part[] = [];
    if (draft.payment) parts.push({ kind: "payment", entry: draft.payment });
    if (draft.tipEntry) parts.push({ kind: "tip", entry: draft.tipEntry });
    if (draft.release) parts.push({ kind: "handOver", release: draft.release });
    return this.begin(draft.handsOver ? "pickUp" : "takePayment", parts);
  }

  /** Saves this payment now and leaves the screen ready for the next one. */
  addAnother(): Promise<Outcome> {
    const draft = this.draft;
    if (!draft?.canAddAnother || !draft.payment) return Promise.resolve("notSaved");
    return this.begin("addPayment", [{ kind: "payment", entry: draft.payment }]);
  }

  undo(entry: MoneyEntry): Promise<Outcome> {
    if (this.undoRule(entry) !== "yes") return Promise.resolve("notSaved");
    return this.begin("undo", [{ kind: "undo", entry: { kind: "reversal", cents: entry.cents, method: entry.method, answersId: entry.id } }]);
  }

  giveRefund(): Promise<Outcome> {
    const draft = this.refund;
    if (!draft) return Promise.resolve("notSaved");
    if (draft.problem) {
      draft.asks += 1;
      this.changed();
      return Promise.resolve("notSaved");
    }
    return this.begin("refund", [{ kind: "refund", entry: draft.refund }]);
  }

  /** Sends what is left of a press that stopped, each part as it was. */
  retry(): Promise<Outcome> {
    return this.stuck ? this.run(this.stuck, false) : Promise.resolve("notSaved");
  }

  /** Reads the visit to see which parts were saved, and sends nothing. */
  async check(): Promise<void> {
    if (!this.stuck || this.working || this.isChecking) return;
    this.isChecking = true;
    this.awaits = "notThere";
    this.changed();
    const failure = await this.read();
    this.isChecking = false;
    if (failure && this.stuck) {
      this.awaits = undefined;
      this.trouble = this.troubleIn(this.stuck, failure, false);
    }
    this.changed();
  }

  /**
   * Goes back to the answers. The visit is read first: a part that got no
   * answer may be saved, and only what is not on the visit can be changed.
   */
  async edit(): Promise<void> {
    const plan = this.stuck;
    if (!plan || this.working || this.isChecking) return;
    this.awaits = undefined;
    this.working = (plan.parts.find((one) => one.state !== "saved") ?? plan.parts[0])?.part.kind;
    this.changed();
    const failure = await this.read();
    this.working = undefined;
    if (failure) this.trouble = this.troubleIn(plan, failure, false);
    else this.settled();
    this.changed();
  }

  private begin(job: Job, parts: Part[]): Promise<Outcome> {
    if (this.stuck || this.working || this.isChecking) return Promise.resolve("notSaved");
    const at = this.now();
    return this.run({ job, parts: parts.map((part) => ({ part, attempt: { key: newId(), at }, state: "waiting" })) }, true);
  }

  private async run(plan: Plan, isNew: boolean): Promise<Outcome> {
    if (this.working || this.isChecking) return "notSaved";
    this.awaits = undefined;
    const first = plan.parts.find((one) => one.state !== "saved");
    if (!first) return "saved";
    const seen = this.mark;
    this.working = first.part.kind;
    this.trouble = undefined;
    this.done = undefined;
    this.changed();
    try {
      // Two people can have the same visit open. Reading it first keeps one from taking money the other already took.
      const failure = await this.read();
      if (failure) return this.stopped(plan, first, failure, false);
      settle(plan, this.detail);
      const pending = plan.parts.filter((one) => one.state !== "saved");
      if (pending.some((one) => one.part.kind === "handOver") && this.visit.visit?.status !== "ready") {
        return this.stopped(plan, pending.at(-1)!, { kind: "moved", conflict: { status: this.visit.visit?.status ?? "completed" } }, false);
      }
      if (isNew && this.mark !== seen) {
        this.startOver(first.part.kind);
        return "notSaved";
      }
      for (const one of pending) {
        this.working = one.part.kind;
        // Written down before it leaves: closing the app now must not lose that it may have arrived.
        const before = one.state;
        one.state = "notConfirmed";
        this.keep(plan);
        one.state = before;
        this.changed();
        try {
          await this.send(one);
          one.state = "saved";
        } catch (error) {
          return await this.stopped(plan, one, failureOf(error), true);
        }
      }
      this.confirm(plan);
      return "saved";
    } finally {
      this.working = undefined;
      this.changed();
    }
  }

  /** Someone else's money is on the visit, so the amounts start again from what it owes now. */
  private startOver(part: PartKind): void {
    this.trouble = { part, cause: { kind: "paymentsChanged" }, isUnconfirmed: false, saved: [] };
    if (this.detail && this.draft) this.draft = this.draft.over(this.detail);
    if (this.entry && this.refund) this.refund = this.refundOf(this.entry);
  }

  private confirm(plan: Plan): void {
    this.keep(undefined);
    this.stuck = undefined;
    this.trouble = undefined;
    this.saves += 1;
    this.done = { parts: plan.parts.map((one) => one.part), entryIds: plan.parts.map((one) => one.attempt.key), dueCents: this.dueCents };
    if (plan.job === "addPayment" && this.draft && this.detail) this.draft = this.draft.over(this.detail);
    else this.sheet = undefined;
  }

  private async send(one: PlannedPart): Promise<void> {
    const { part, attempt } = one;
    const api = this.session.desk.payments;
    if (part.kind === "handOver") {
      this.visit.take(await api.handOver(part.release, this.visit.visitId, this.salon.businessId, attempt));
      return;
    }
    const { entry, balance } = await api.record(part.entry, this.visit.visitId, this.salon.businessId, attempt);
    const detail = this.detail;
    if (!detail) return;
    const entries = [...this.money.entries.filter((other) => other.id !== entry.id), entry];
    this.visit.take({ ...detail, visit: { ...detail.visit, dueCents: balance.dueCents }, money: { ...this.money, entries, balance } });
  }

  private async stopped(plan: Plan, one: PlannedPart, failure: Failure, wasSent: boolean): Promise<Outcome> {
    if (failure.kind === "signedOut") {
      this.session.expire();
      return "notSaved";
    }
    if (wasSent) one.state = mayBeSaved(failure) ? "notConfirmed" : "waiting";
    const isMoved = failure.kind === "moved" || failure.kind === "conflict" || failure.kind === "notFound";
    this.trouble = this.troubleIn(plan, failure, one.state === "notConfirmed", one);
    if (isMoved) {
      // Someone else got there first. The visit shows where it stands, with the money that was saved.
      if (wasSent) await this.read();
      this.stuck = undefined;
      this.keep(undefined);
      this.sheet = undefined;
      return "overtaken";
    }
    const seen = this.mark;
    if (wasSent && failure.kind === "invalid") await this.read();
    this.stuck = plan.parts.some((part) => part.state !== "waiting") ? plan : undefined;
    this.keep(this.stuck);
    if (!this.stuck && this.mark !== seen) this.startOver(one.part.kind);
    return "notSaved";
  }

  private troubleIn(plan: Plan, failure: MoneyCause, isUnconfirmed: boolean, one?: PlannedPart): MoneyTrouble {
    const stopped = one ?? plan.parts.find((part) => part.state !== "saved") ?? plan.parts[0]!;
    return {
      part: stopped.part.kind,
      cause: failure,
      isUnconfirmed: isUnconfirmed || stopped.state === "notConfirmed",
      saved: plan.parts.filter((part) => part.state === "saved").map((part) => part.part),
    };
  }

  /** Reads the visit again and shows it. Answers with why it could not be read. */
  private async read(): Promise<Failure | undefined> {
    try {
      this.visit.take(await this.session.salon.visit(this.visit.visitId, this.salon.businessId));
      return undefined;
    } catch (error) {
      const failure = failureOf(error);
      if (failure.kind === "signedOut") this.session.expire();
      return failure;
    }
  }

  /** After a fresh read, what is on the visit is saved and what is not was never saved. */
  private settled(): void {
    const plan = this.stuck;
    const detail = this.detail;
    if (!plan || !detail) return;
    settle(plan, detail);
    if (plan.parts.every((one) => one.state === "saved")) return this.confirm(plan);
    this.stuck = undefined;
    this.keep(undefined);
    this.trouble = undefined;
    if (plan.job === "undo" || plan.job === "refund") {
      if (plan.job === "refund" && this.entry) this.refund ??= this.refundOf(this.entry);
      return;
    }
    const before = this.draft ?? this.draftOf(plan, detail);
    const draft = before.over(detail);
    const has = (kind: PartKind) => plan.parts.find((one) => one.part.kind === kind);
    if (has("payment")?.state === "saved") {
      if (draft.dueCents > 0 && draft.handsOver) draft.choice = "later";
    } else if (draft.dueCents === before.dueCents) {
      draft.choice = before.choice;
      draft.amount = before.amount;
      draft.reference = before.reference;
    }
    const tip = has("tip");
    if (tip?.state === "saved") {
      draft.tip = "";
      draft.tipMethod = undefined;
    } else if (tip && tip.part.kind !== "handOver") {
      draft.tipMethod = tip.part.entry.method;
    }
    this.draft = draft;
  }

  /** The answers a press was made with, for one that was found on this device. */
  private draftOf(plan: Plan, detail: VisitDetail): PaymentDraft {
    const draft = new PaymentDraft(detail, this.staff, plan.job !== "takePayment");
    let paid = false;
    for (const { part } of plan.parts) {
      if (part.kind === "handOver") {
        const { contactId, name, authorizedBy = "" } = part.release;
        draft.taker = contactId ?? someoneElse;
        if (!contactId) Object.assign(draft, { takerName: name, authorizedBy });
      } else if (part.kind === "tip") {
        Object.assign(draft, { tip: amountText(part.entry.cents), tipMethod: part.entry.method, tipFor: part.entry.tipForId });
      } else if (part.kind === "payment") {
        paid = true;
        Object.assign(draft, { choice: part.entry.method, amount: amountText(part.entry.cents), reference: part.entry.reference ?? "" });
      }
    }
    if (!paid && draft.handsOver && draft.dueCents > 0) draft.choice = "later";
    return draft;
  }

  /** Changes whenever the money on the visit does. */
  private get mark(): string {
    return [this.dueCents, ...this.money.entries.map((entry) => entry.id)].join();
  }
}

/** Marks the parts the visit shows as saved. An entry carries the id of its try. */
function settle(plan: Plan, detail: VisitDetail | undefined): void {
  for (const one of plan.parts) {
    if (one.state === "saved") continue;
    const isThere =
      one.part.kind === "handOver"
        ? one.state === "notConfirmed" && detail?.visit.status === "completed" && detail.money?.release?.name === one.part.release.name
        : detail?.money?.entries.some((entry) => entry.id.toLowerCase() === one.attempt.key.toLowerCase());
    if (isThere) one.state = "saved";
  }
}

/** True when someone else changed the visit first, so there is nothing to send again. */
export const isPast = (trouble: MoneyTrouble): boolean =>
  trouble.cause.kind === "moved" || trouble.cause.kind === "conflict" || trouble.cause.kind === "notFound";
