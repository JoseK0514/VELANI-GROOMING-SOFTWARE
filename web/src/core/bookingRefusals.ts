import type { components } from "@/api/schema";

/** Why the server refused a booking, or a change to one. */
export type BookingRefusal =
  /** The groomer or the salon has no place left at that time. */
  | "full"
  /** The pet already has a visit at that time. */
  | "petBusy"
  /** The pet or its household was archived, or the pet died. */
  | "petNotBookable"
  /** The salon stopped offering one of the services. */
  | "serviceRetired"
  /** A service has no price for a pet of this size. */
  | "noPrice"
  | "cannotDoService"
  | "outsideShift"
  /** The groomer left the salon since the list was read. */
  | "groomerGone"
  /** The salon stopped offering windows, or exact times. */
  | "wayNotOffered"
  /** The household missed too many visits, so front desk needs a deposit. */
  | "depositNeeded"
  | "past"
  | "closed";

type Problem = components["schemas"]["Problem"];

const codes: Partial<Record<Problem["code"], BookingRefusal>> = {
  capacity_full: "full",
  pet_overlap: "petBusy",
  pet_not_bookable: "petNotBookable",
  service_retired: "serviceRetired",
  staff_cannot_perform_service: "cannotDoService",
  outside_shift: "outsideShift",
  booking_mode_not_offered: "wayNotOffered",
  deposit_required: "depositNeeded",
};

export function bookingRefusal(problem: Problem | undefined): BookingRefusal | undefined {
  if (!problem) return undefined;
  if (problem.code !== "validation_failed") return codes[problem.code];
  for (const field of problem.fields ?? []) {
    // A question about several pets names the pet first: `pets.0.groomerId`.
    const path = field.path.replace(/^pets\.\d+\./, "");
    if (path === "serviceDate" && (field.code === "past" || field.code === "closed")) return field.code;
    if (path.startsWith("serviceIds") && field.code === "no_price") return "noPrice";
    if (path === "groomerId" && field.code === "invalid") return "groomerGone";
    // The hours changed since the window was shown, and it no longer fits that day.
    if (path === "dropOff.windowId" && field.code === "outside_hours") return "wayNotOffered";
  }
  return undefined;
}

/** True when another time is the way on, with everything else as it is. */
export const needsAnotherTime = (reason: BookingRefusal): boolean =>
  ["full", "petBusy", "outsideShift", "wayNotOffered", "past", "closed", "cannotDoService", "groomerGone"].includes(reason);
