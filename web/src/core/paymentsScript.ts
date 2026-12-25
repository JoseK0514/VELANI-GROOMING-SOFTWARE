import { serviceDate } from "./dayWords";
import { type Failure, fail } from "./failure";
import type { NewEntry, NewRelease, PaymentsAPI, RecordedEntry } from "./payments";
import { type Balance, type DayMoney, type MoneyEntry, noMoney, paymentMethods, refundable, standing, undoRule } from "./paymentsMoney";
import type { Attempt, VisitDetail } from "./salon";
import type { ScriptedSalon } from "./scripted";

/** One request that reached the salon, with the try it came in. */
export interface ReceivedMoney {
  what: { entry: NewEntry } | { release: NewRelease };
  attempt: Attempt;
}

type Call = "record" | "handOver" | "dayMoney";

/** The totals by the server's own rules, for a visit whose price was accepted before any refund: money returned is not owed again. */
export function balanceOf(chargeCents: number, entries: MoneyEntry[]): Balance {
  const sum = (...kinds: MoneyEntry["kind"][]) =>
    standing(entries)
      .filter((entry) => kinds.includes(entry.kind))
      .reduce((total, entry) => total + entry.cents, 0);
  const paidCents = sum("payment", "deposit");
  const refundedCents = sum("refund");
  return { chargeCents, paidCents, tipCents: sum("tip"), refundedCents, dueCents: Math.max(0, chargeCents - paidCents) };
}

/** A day's totals by the server's own rules: deposits are payments, and what was undone counts nowhere. */
export function dayMoneyOf(entries: MoneyEntry[]): DayMoney {
  const methods = paymentMethods.flatMap((method) => {
    const used = entries.filter((entry) => entry.method === method);
    if (used.length === 0) return [];
    const { paidCents: paymentCents, tipCents, refundedCents: refundCents } = balanceOf(0, used);
    return [{ method, paymentCents, tipCents, refundCents, netCents: paymentCents + tipCents - refundCents }];
  });
  return { methods, netCents: methods.reduce((sum, one) => sum + one.netCents, 0) };
}

/** Payments and pickups against a scripted salon, by the server's rules. Tests and the scenes use it. The app never does. */
export class ScriptedPayments implements PaymentsAPI {
  /** Every request that arrived, in order, whether or not it was a repeat. */
  readonly received: ReceivedMoney[] = [];
  /** The "location/date" of each day whose money was asked for, in order. */
  readonly askedDays: string[] = [];
  private readonly failures = new Map<Call, Failure>();
  private readonly answered = new Map<string, RecordedEntry>();
  private readonly released = new Set<string>();
  private readonly lost: Partial<Record<Call, number>> = {};
  private holds: Promise<void> | undefined;

  constructor(
    private readonly salon: ScriptedSalon,
    /** Who is signed in. */
    private readonly me: string,
    private readonly isOwner = true,
    /** Owners and front desk see the day's money. */
    private readonly isOffice = true,
  ) {}

  /** Makes every later call of this kind fail before it is saved, until `succeed` undoes it. */
  fail(call: Call, failure: Failure): void {
    this.failures.set(call, failure);
  }

  succeed(call: Call): void {
    this.failures.delete(call);
  }

  /** Saves the next calls of this kind and then loses the answer. */
  loseAnswers(call: Call, count = 1): void {
    this.lost[call] = count;
  }

  /** Keeps every answer back until the returned function is called. */
  hold(): () => void {
    let release = () => {};
    this.holds = new Promise((resolve) => {
      release = resolve;
    });
    return release;
  }

  /** Money that somebody else at the salon recorded. */
  addFromElsewhere(visitId: string, entry: MoneyEntry): void {
    this.salon.change(visitId, (detail) => withEntry(detail, entry));
  }

  private async arrive(call: Call): Promise<void> {
    await Promise.resolve();
    if (this.holds) await this.holds;
    const failure = this.failures.get(call);
    if (failure) throw fail(failure);
  }

  private maybeLose(call: Call): void {
    const left = this.lost[call] ?? 0;
    if (left === 0) return;
    this.lost[call] = left - 1;
    throw fail({ kind: "noAnswer" });
  }

  async record(entry: NewEntry, visitId: string, _businessId: string, attempt: Attempt): Promise<RecordedEntry> {
    this.received.push({ what: { entry }, attempt });
    await this.arrive("record");
    let answer = this.answered.get(attempt.key);
    if (!answer) {
      const saved: MoneyEntry = { ...entry, id: attempt.key, byId: this.me, at: attempt.at };
      const changed = this.salon.change(visitId, (detail) => {
        this.check(entry, detail);
        return withEntry(detail, saved);
      });
      if (!changed?.money) throw fail({ kind: "notFound" });
      answer = { entry: saved, balance: changed.money.balance };
      this.answered.set(attempt.key, answer);
    }
    this.maybeLose("record");
    return answer;
  }

  private check(entry: NewEntry, detail: VisitDetail): void {
    if (entry.kind === "payment" || entry.kind === "deposit") {
      // Before a price is accepted nobody knows what the visit will owe.
      const isAbove = detail.acceptedTotalCents !== undefined && entry.cents > detail.visit.dueCents;
      if (isAbove) throw fail({ kind: "invalid", fields: ["amountCents"] });
      return;
    }
    if (entry.kind !== "refund" && entry.kind !== "reversal") return;
    const money = detail.money ?? noMoney;
    const answers = money.entries.find((one) => one.id === entry.answersId);
    if (entry.kind === "refund" && !this.isOwner) throw fail({ kind: "refused", reason: "notAllowed" });
    if (!answers) throw fail({ kind: "invalid", fields: ["answersId"] });
    if (entry.kind === "refund" && entry.cents > refundable(answers, money)) throw fail({ kind: "invalid", fields: ["amountCents"] });
    if (entry.kind === "reversal") {
      if (answers.kind === "refund" && !this.isOwner) throw fail({ kind: "refused", reason: "notAllowed" });
      if (undoRule(answers, money, this.isOwner) !== "yes") throw fail({ kind: "invalid", fields: ["answersId"] });
    }
  }

  async handOver(release: NewRelease, visitId: string, _businessId: string, attempt: Attempt): Promise<VisitDetail> {
    this.received.push({ what: { release }, attempt });
    await this.arrive("handOver");
    const isRepeat = this.released.has(attempt.key);
    const changed = this.salon.change(visitId, (detail) => {
      if (isRepeat) return detail;
      if (detail.visit.status !== "ready") {
        throw fail({ kind: "moved", conflict: { status: detail.visit.status, at: detail.visit.statusSince } });
      }
      return {
        ...detail,
        visit: { ...detail.visit, status: "completed", statusSince: attempt.at, steps: [] },
        money: { ...(detail.money ?? noMoney), release: { name: release.name, authorizedBy: release.authorizedBy } },
        events: [...detail.events, { id: attempt.key, status: "completed", from: "ready", at: attempt.at, actorId: this.me }],
      };
    });
    if (!changed) throw fail({ kind: "notFound" });
    this.released.add(attempt.key);
    this.maybeLose("handOver");
    return changed;
  }

  async dayMoney(day: string, locationId: string): Promise<DayMoney> {
    this.askedDays.push(`${locationId}/${day}`);
    await this.arrive("dayMoney");
    if (!this.isOffice) throw fail({ kind: "refused", reason: "notAllowed" });
    const zone = this.salon.zoneOf(locationId);
    if (!zone) throw fail({ kind: "notFound" });
    // An entry can be undone on a later day, so what stands is settled first.
    const counted = this.salon.everyVisit.flatMap((visit) => standing(visit.money?.entries ?? []));
    return dayMoneyOf(counted.filter((entry) => serviceDate(entry.at, zone) === day));
  }
}

function withEntry(detail: VisitDetail, entry: MoneyEntry): VisitDetail {
  const entries = [...(detail.money?.entries ?? []), entry];
  const balance = balanceOf(detail.acceptedTotalCents ?? 0, entries);
  return { ...detail, visit: { ...detail.visit, dueCents: balance.dueCents }, money: { ...(detail.money ?? noMoney), entries, balance } };
}
