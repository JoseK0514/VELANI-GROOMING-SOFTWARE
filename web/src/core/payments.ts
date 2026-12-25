import type { components } from "@/api/schema";
import { call } from "./http";
import { type Balance, balanceFrom, type DayMoney, dayMoneyFrom, entryFrom, type MoneyEntry, type PaymentKind, type PaymentMethod } from "./paymentsMoney";
import { type Attempt, detailFrom, type VisitDetail } from "./salon";

/** Money about to be recorded. */
export interface NewEntry {
  kind: PaymentKind;
  cents: number;
  method: PaymentMethod;
  reference?: string;
  tipForId?: string;
  answersId?: string;
}

/** Who is about to take the pet. */
export interface NewRelease {
  /** The listed contact, when it is one. */
  contactId?: string;
  name: string;
  /** Who allowed it. The server requires it for anyone the household did not list for pickup. */
  authorizedBy?: string;
}

/** An entry the server saved, and the balance after it. */
export interface RecordedEntry {
  entry: MoneyEntry;
  balance: Balance;
}

/** What the app asks the server about money and handing a pet over. */
export interface PaymentsAPI {
  record(entry: NewEntry, visitId: string, businessId: string, attempt: Attempt): Promise<RecordedEntry>;
  handOver(release: NewRelease, visitId: string, businessId: string, attempt: Attempt): Promise<VisitDetail>;
  /** What a location received on a day. The server answers owners and front desk only. */
  dayMoney(serviceDate: string, locationId: string, businessId: string): Promise<DayMoney>;
}

type Schemas = components["schemas"];

export const livePayments: PaymentsAPI = {
  async record(entry, visitId, businessId, attempt) {
    const body: Schemas["RecordPaymentBody"] = {
      // The try's key names the entry, so one try can never record two, and a
      // try that got no answer is found on the visit by its id.
      id: attempt.key,
      kind: entry.kind,
      amountCents: entry.cents,
      method: entry.method,
      ...(entry.reference ? { reference: entry.reference } : {}),
      ...(entry.tipForId ? { tipForId: entry.tipForId } : {}),
      ...(entry.answersId ? { answersId: entry.answersId } : {}),
      receivedAt: attempt.at.toISOString(),
    };
    const answer = await call<Schemas["RecordedPayment"]>("POST", `/businesses/${businessId}/appointments/${visitId}/payments`, {
      body,
      idempotencyKey: attempt.key,
    });
    return { entry: entryFrom(answer.body.payment), balance: balanceFrom(answer.body.balance) };
  },
  async handOver(release, visitId, businessId, attempt) {
    const body: Schemas["CompletePickupBody"] = {
      occurredAt: attempt.at.toISOString(),
      ...(release.contactId ? { releasedToContactId: release.contactId } : {}),
      releasedToName: release.name,
      ...(release.authorizedBy ? { releaseAuthorizedBy: release.authorizedBy } : {}),
    };
    const answer = await call<Schemas["Appointment"]>("POST", `/businesses/${businessId}/appointments/${visitId}/pickup`, {
      body,
      idempotencyKey: attempt.key,
    });
    return detailFrom(answer.body);
  },
  async dayMoney(serviceDate, locationId, businessId) {
    const answer = await call<Schemas["DayMoney"]>("GET", `/businesses/${businessId}/locations/${locationId}/days/${serviceDate}/money`);
    return dayMoneyFrom(answer.body);
  },
};
