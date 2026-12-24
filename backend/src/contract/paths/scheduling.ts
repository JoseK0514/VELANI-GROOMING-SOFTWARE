import {
  appointmentRowPageSchema,
  appointmentSchema,
  availabilitySchema,
  calendarDaySchema,
  cancelAppointmentBodySchema,
  createAppointmentBodySchema,
  daySchema,
  getAvailabilityQuerySchema,
  idSchema,
  listAppointmentsQuerySchema,
  reassignAppointmentBodySchema,
  replaceAppointmentServicesBodySchema,
  rescheduleAppointmentBodySchema,
} from "../schemas";
import { type Api, bookingConflicts, everyone, ids, office } from "./api";

const onlyWhileScheduled =
  "Only while the appointment is scheduled; after that it is refused with `invalid_transition`.";

export function registerSchedulingPaths({ op }: Api): void {
  op({
    method: "get",
    path: "/availability",
    operationId: "getAvailability",
    tag: "scheduling",
    summary: "Shows when a pet can be booked for the chosen services on one day.",
    description:
      "For each groomer who performs every service asked for and works that day, lists the drop-off windows and exact times that pass every limit: the groomer's pets per day, the groomer's pets in care at once, and the location's holding places. With `batherId`, the bath part counts against the bather's two limits instead of the groomer's, and a time is listed only when both have room. With `movingAppointmentId`, the places that appointment holds now are counted as free. Also gives the price range and total minutes quoted for this pet. The answer is a snapshot: the booking checks the limits again.",
    roles: office,
    query: getAvailabilityQuerySchema,
    conflicts: ["pet_not_bookable", "service_retired"],
    ok: { description: "The open times for that day.", schema: availabilitySchema },
  });

  op({
    method: "get",
    path: "/locations/{locationId}/days/{serviceDate}",
    operationId: "getDay",
    tag: "scheduling",
    summary: "Shows one day at a location: who is coming, how full it is and what needs attention.",
    description:
      "Everything the Today screen needs in one call: the appointment rows, planned and actual occupancy against the holding places, each groomer's count against their limits, and the items that need a person: unconfirmed appointments, failed messages, flagged offline changes and pets still on site after closing. A groomer receives only their own rows, their own count and the items about their own assignments.",
    roles: everyone,
    params: { locationId: idSchema, serviceDate: calendarDaySchema },
    ok: { description: "The day.", schema: daySchema },
  });

  op({
    method: "get",
    path: "/appointments",
    operationId: "listAppointments",
    tag: "scheduling",
    summary: "Lists appointments for the calendar or for one pet, household or groomer.",
    description: "In drop-off order. A groomer receives only their own assignments.",
    roles: everyone,
    query: listAppointmentsQuerySchema,
    ok: { description: "One page of appointments.", schema: appointmentRowPageSchema },
  });

  op({
    method: "post",
    path: "/appointments",
    operationId: "createAppointment",
    tag: "scheduling",
    summary: "Books a pet for a day, a groomer and a drop-off time.",
    description:
      "The three limits are checked and the place is taken together, so two bookings can never take the last place. The price range and the minutes are stored as quoted, and later catalog changes do not alter them. `deposit_required` is returned to front desk when the household is past the salon's no-show limit and `depositRequiredCents` is missing or zero; a booking made by an owner counts as the manual approval.",
    roles: office,
    body: createAppointmentBodySchema,
    conflicts: bookingConflicts,
    ok: { status: 201, description: "The new appointment.", schema: appointmentSchema },
  });

  op({
    method: "get",
    path: "/appointments/{appointmentId}",
    operationId: "getAppointment",
    tag: "scheduling",
    summary: "Shows one appointment with everything recorded on it.",
    description:
      "Includes the balance, what still stands in the way of starting the groom, and `nextActions`, the steps that are valid now for the caller. A groomer may read only their own assignments.",
    roles: everyone,
    params: ids("appointmentId"),
    ok: { description: "The appointment.", schema: appointmentSchema },
  });

  op({
    method: "post",
    path: "/appointments/{appointmentId}/reschedule",
    operationId: "rescheduleAppointment",
    tag: "scheduling",
    summary: "Moves an appointment to another day or drop-off time.",
    description: `The old place is released and the new one is taken together, or nothing changes. Each move queues one reschedule message to the customer, so an appointment moved twice sends two. ${onlyWhileScheduled}`,
    roles: office,
    params: ids("appointmentId"),
    body: rescheduleAppointmentBodySchema,
    conflicts: [...bookingConflicts, "invalid_transition"],
    ok: { description: "The appointment at its new time.", schema: appointmentSchema },
  });

  op({
    method: "post",
    path: "/appointments/{appointmentId}/reassign",
    operationId: "reassignAppointment",
    tag: "scheduling",
    summary: "Gives an appointment to another groomer or bather.",
    description:
      "Allowed until the pet is ready. The new person must perform the services, work that day and have room under their limits.",
    roles: office,
    params: ids("appointmentId"),
    body: reassignAppointmentBodySchema,
    conflicts: [
      "capacity_full",
      "staff_cannot_perform_service",
      "outside_shift",
      "invalid_transition",
    ],
    ok: { description: "The appointment with its new staff.", schema: appointmentSchema },
  });

  op({
    method: "put",
    path: "/appointments/{appointmentId}/services",
    operationId: "replaceAppointmentServices",
    tag: "scheduling",
    summary: "Changes which services an appointment is booked for.",
    description: `Takes the full list. Services that stay keep their quote; new ones are quoted from the catalog as it is now, and the expected pickup time follows. ${onlyWhileScheduled}`,
    roles: office,
    params: ids("appointmentId"),
    body: replaceAppointmentServicesBodySchema,
    conflicts: [
      "capacity_full",
      "pet_overlap",
      "service_retired",
      "staff_cannot_perform_service",
      "outside_shift",
      "invalid_transition",
    ],
    ok: { description: "The appointment with its new services.", schema: appointmentSchema },
  });

  op({
    method: "post",
    path: "/appointments/{appointmentId}/confirm",
    operationId: "confirmAppointment",
    tag: "scheduling",
    summary: "Marks an appointment as confirmed by staff on the customer's word.",
    description: `An appointment that is already confirmed is returned as it is. ${onlyWhileScheduled}`,
    roles: office,
    params: ids("appointmentId"),
    conflicts: ["invalid_transition"],
    ok: { description: "The confirmed appointment.", schema: appointmentSchema },
  });

  op({
    method: "post",
    path: "/appointments/{appointmentId}/cancel",
    operationId: "cancelAppointment",
    tag: "scheduling",
    summary: "Cancels an appointment and frees its place.",
    description: `Cancelled is final. ${onlyWhileScheduled}`,
    roles: office,
    params: ids("appointmentId"),
    body: cancelAppointmentBodySchema,
    conflicts: ["invalid_transition"],
    ok: { description: "The cancelled appointment.", schema: appointmentSchema },
  });

  op({
    method: "post",
    path: "/appointments/{appointmentId}/no-show",
    operationId: "markNoShow",
    tag: "scheduling",
    summary: "Records that the customer did not come, and frees the place.",
    description: `No-show is final and adds one to the household's no-show count. ${onlyWhileScheduled}`,
    roles: office,
    params: ids("appointmentId"),
    conflicts: ["invalid_transition"],
    ok: { description: "The appointment, marked as a no-show.", schema: appointmentSchema },
  });
}
