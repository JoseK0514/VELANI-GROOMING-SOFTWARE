import type { components } from "@/api/schema";
import { call } from "./http";
import type { Attempt, ServiceOutcome } from "./salon";

/** The steps the server keeps for a person to look at when it cannot apply them. */
export type FlaggedStep = "checkIn" | "startGrooming" | "markReady" | "completePickup" | "acceptPrice";

/** What was written with a step, so that none of it is lost with the step. */
export interface WrittenStep {
  totalCents?: number;
  acceptedBy?: string;
  pickedUpBy?: string;
  authorizedBy?: string;
  outcome?: ServiceOutcome;
  reason?: string;
}

/** A step someone took on a device that the server did not apply, because the visit had changed first. */
export interface FlaggedChange {
  id: string;
  memberId: string;
  /** Missing for a step this version of the app does not know. */
  step?: FlaggedStep;
  visitId?: string;
  /** When the person took the step. */
  at: Date;
  /** When it reached the server. */
  receivedAt: Date;
  written: WrittenStep;
}

export interface FlaggedPage {
  items: FlaggedChange[];
  /** Where the next page starts. Missing on the last one. */
  next?: string;
}

/** The changes nobody has reviewed yet. The live version calls the server; tests and scenes pass their own. */
export interface ReviewAPI {
  /** The newest first, `limit` at a time and at most 100. */
  waiting(businessId: string, limit: number, from?: string): Promise<FlaggedPage>;
  /** Takes a change off the list. The visit it was about stays as it is. */
  finish(changeId: string, note: string | undefined, businessId: string, attempt: Attempt): Promise<void>;
}

type Schemas = components["schemas"];

const steps: readonly FlaggedStep[] = ["checkIn", "startGrooming", "markReady", "completePickup", "acceptPrice"];

type Body = Partial<Schemas["AcceptPriceBody"] & Schemas["CompletePickupBody"] & Schemas["MarkReadyBody"] & Schemas["StartGroomingBody"]>;

export function changeFrom(change: Schemas["Change"]): FlaggedChange {
  const body = (change.request?.body ?? {}) as Body;
  return {
    id: change.id,
    memberId: change.memberId,
    step: steps.find((step) => step === change.operation),
    visitId: change.appointmentId ?? undefined,
    at: new Date(change.deviceTime ?? change.receivedAt),
    receivedAt: new Date(change.receivedAt),
    written: {
      totalCents: body.lines?.reduce((sum, line) => sum + line.amountCents, 0),
      acceptedBy: body.acceptedByName,
      pickedUpBy: body.releasedToName,
      authorizedBy: body.releaseAuthorizedBy,
      outcome: body.outcome,
      reason: body.outcomeReason ?? body.exceptionReason,
    },
  };
}

export const liveReview: ReviewAPI = {
  async waiting(businessId, limit, from) {
    const query = new URLSearchParams({ outcome: "flagged", limit: String(limit), ...(from ? { cursor: from } : {}) });
    const { body } = await call<Schemas["ChangePage"]>("GET", `/businesses/${businessId}/changes?${query}`);
    return { items: body.items.map(changeFrom), next: body.nextCursor ?? undefined };
  },
  async finish(changeId, note, businessId, attempt) {
    const body: Schemas["ResolveChangeBody"] = note ? { note } : {};
    await call("POST", `/businesses/${businessId}/changes/${changeId}/resolve`, { body, idempotencyKey: attempt.key });
  },
};
