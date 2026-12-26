import type { BookingRefusal } from "./bookingRefusals";

/** A visit status as the server names it. */
export type VisitStatus = "scheduled" | "checked_in" | "in_progress" | "ready" | "completed" | "cancelled" | "no_show";

/** Where a visit stands when someone else changed it first. */
export interface StatusConflict {
  status: VisitStatus;
  /** Who changed it last, when the server said. */
  byName?: string;
  at?: Date;
}

/** A reason the server refused a step that the app can name. */
export type Refusal =
  | "priceNotAccepted"
  | "agreementMissing"
  | "documentMissing"
  /** Only an owner may do it. */
  | "ownerNeeded"
  /** This person's role does not include it. */
  | "notAllowed"
  | "salonSuspended"
  /** The appointment is for another day. */
  | "notToday"
  /** An owner closed the salon. */
  | "salonClosed"
  /** Refused in a session a PIN opened. It takes the person's own sign-in. */
  | "personalNeeded";

/** A reason that has to do with the person's own account, or with a device staff share. */
export type AccountRefusal =
  /** The email and the password do not belong together. */
  | "wrongPassword"
  | "wrongRecoveryCode"
  | "wrongPin"
  /** The new password or PIN is one of the first anybody would try. */
  | "tooCommon"
  /** The new email already belongs to an account. */
  | "emailTaken"
  /** This device is not, or no longer, one that staff share. */
  | "deviceNotShared"
  /** The person has to confirm it is them first. */
  | "identityNeeded"
  /** The salon would be left without an owner. */
  | "onlyOwner";

/**
 * True when the request left and may have reached the server. Without a
 * connection from the start it never left, and that can be said for sure.
 */
export const mayHaveArrived = (failure: Failure): boolean => failure.kind === "noAnswer" || failure.kind === "unexpected";

/** Why a request did not do what the person asked. */
export type Failure =
  /** The browser has no connection. */
  | { kind: "offline" }
  /** The request left the browser and no usable answer came back. */
  | { kind: "noAnswer" }
  /** The session is missing or no longer valid. */
  | { kind: "signedOut" }
  | { kind: "wrongCode" }
  /** Three wrong tries. The code no longer works. */
  | { kind: "tooManyTries" }
  /** Too many requests. The server may say how long to wait. */
  | { kind: "wait"; seconds?: number }
  /** The server refused one or more fields. */
  | { kind: "invalid"; fields: string[] }
  /** The record changed on the server since the app read it. */
  | { kind: "conflict" }
  | { kind: "notFound" }
  /** Someone else moved the visit first, so the step no longer applies. */
  | { kind: "moved"; conflict: StatusConflict }
  | { kind: "refused"; reason: Refusal }
  /** The server refused a booking or a change to one. */
  | { kind: "booking"; reason: BookingRefusal }
  | { kind: "account"; reason: AccountRefusal }
  /** An answer the contract does not describe. */
  | { kind: "unexpected"; status: number };

export class APIError extends Error {
  constructor(
    readonly failure: Failure,
    /** What the server said about the refusal, for a screen that can act on it. */
    readonly data?: Record<string, unknown>,
  ) {
    super(failure.kind);
    this.name = "APIError";
  }
}

/** What went wrong, for anything a call can throw. */
export function failureOf(error: unknown): Failure {
  return error instanceof APIError ? error.failure : { kind: "noAnswer" };
}

/**
 * True when the request may have reached the server although no usable answer
 * came back. What it asked for is then not confirmed, and never "not saved".
 */
export const mayBeSaved = (failure: Failure): boolean => failure.kind === "offline" || failure.kind === "noAnswer" || failure.kind === "unexpected";

export const fail = (failure: Failure): APIError => new APIError(failure);
