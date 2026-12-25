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
    if (field.path === "serviceDate" && (field.code === "past" || field.code === "closed")) return field.code;
    if (field.path.startsWith("serviceIds") && field.code === "no_price") return "noPrice";
    // The hours changed since the window was shown, and it no longer fits that day.
    if (field.path === "dropOff.windowId" && field.code === "outside_hours") return "wayNotOffered";
  }
  return undefined;
}
