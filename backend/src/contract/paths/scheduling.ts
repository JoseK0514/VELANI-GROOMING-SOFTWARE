import {
  appointmentRowPageSchema,
  appointmentSchema,
  availabilitySchema,
  calendarDaySchema,
  cancelAppointmentBodySchema,
  createAppointmentBodySchema,
  daySchema,
  findOpenDaysBodySchema,
  getAvailabilityQuerySchema,
  idSchema,
  listAppointmentsQuerySchema,
  openDaysSchema,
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
      "For each groomer who performs every service asked for and works that day, lists the drop-off windows and exact times that pass every limit: the groomer's pets per day, the groomer's pets in care at once, and the location's holding places. With `batherId`, the bath part counts against the bather's two limits instead of the groomer's, and a time is listed only when both have room. With `movingAppointmentId`, an appointment of the same pet, the places that appointment holds now are counted as free. Also gives the price range and total minutes quoted for this pet. Exact times are offered on the hour and the half hour, while the location is open and the groomer's shift runs. Only the booking modes the salon offers are listed, and a time that overlaps another appointment of the same pet is left out. A groomer with no room that day is listed with nothing open, and so is everyone on a day already gone or a day the location is closed. The answer is a snapshot: the booking checks the limits again.",
    roles: office,
    query: getAvailabilityQuerySchema,
    conflicts: ["pet_not_bookable", "service_retired"],
    ok: { description: "The open times for that day.", schema: availabilitySchema },
  });

  op({
    method: "post",
    path: "/availability/days",
    operationId: "findOpenDays",
    tag: "scheduling",
    summary: "Finds the next three days with room for one or more pets.",
    description:
      "Looks at 28 days from the one asked for and answers with the first three on which every pet has a place, each with one open time for each pet. The times pass the same rules as `getAvailability`, and the pets are counted against the limits together, so two pets are never offered the last place of one groomer. A pet with no `groomerId` gets its preferred groomer where that one has room. Nothing is changed or held: the booking checks the limits again. It is a question asked with a body, because each pet has its own services.",
    roles: office,
    keyless: true,
    body: findOpenDaysBodySchema,
    conflicts: ["pet_not_bookable", "service_retired"],
    ok: { description: "The days found, the first one first.", schema: openDaysSchema },
  });

  op({
    method: "get",
    path: "/locations/{locationId}/days/{serviceDate}",
    operationId: "getDay",
    tag: "scheduling",
    summary: "Shows one day at a location: who is coming, how full it is and what needs attention.",
    description:
      "Everything the Today screen needs in one call: the appointment rows, planned and actual occupancy against the holding places, each groomer's count against their limits, and the items that need a person: unconfirmed appointments, failed messages, flagged offline changes and pets still on site after closing. Occupancy counts every pet at the location, whoever asks. Flagged offline changes belong to no one day, so they are listed on today's day, for owners and front desk. A groomer receives only their own rows, their own count and the items about their own assignments.",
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
    description:
      "In drop-off order. `groomerId` finds the appointments a person has as groomer or as bather. A groomer receives only their own assignments.",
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
      "The three limits are checked and the place is taken together, so two bookings can never take the last place. The price range and the minutes are stored as quoted, and later catalog changes do not alter them. `deposit_required` is returned to front desk when the household is past the salon's no-show limit and `depositRequiredCents` is missing or zero; a booking made by an owner counts as the manual approval. Each service is quoted at the price agreed for this pet, or else at the service's price for the pet's size; a service with neither is refused with `validation_failed` and the code `no_price`. A time agreed for this pet is split between bath and finish as the service splits its own. The groomer must perform every service, have a shift at the location on that weekday and not be away, and an exact time must fall inside one of the groomer's shifts. A bather must be one of the salon's groomers and work that day, and need not be listed for the services. Staff who were invited and have not signed in yet can be booked. An exact time is a whole minute inside the location's opening hours on the service date. A day already gone is refused with the code `past`, and a day the location is closed with `closed`. A large or extra-large dog takes two places where the salon counts large dogs double. `capacity_full` names the limit that is full and offers up to five open times on the same day, the groomer asked for first.",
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
    description: `The old place is released and the new one is taken together, or nothing changes. Each move queues one reschedule message to the customer, so an appointment moved twice sends two. The message goes to the household's primary contact, and only when that contact has a channel and has agreed to appointment messages. A move takes the confirmation back, because the customer agreed to the old time. \`groomerId\` and \`batherId\` stay as they are when left out. A request that keeps the day and the time and changes only the staff keeps the confirmation and sends nothing, and one for the place the appointment already has changes nothing. The new time is checked as a new booking is. ${onlyWhileScheduled}`,
    roles: office,
    params: ids("appointmentId"),
    body: rescheduleAppointmentBodySchema,
    conflicts: [
      "capacity_full",
      "pet_overlap",
      "pet_not_bookable",
      "staff_cannot_perform_service",
      "outside_shift",
      "booking_mode_not_offered",
      "invalid_transition",
    ],
    ok: { description: "The appointment at its new time.", schema: appointmentSchema },
  });

  op({
    method: "post",
    path: "/appointments/{appointmentId}/reassign",
    operationId: "reassignAppointment",
    tag: "scheduling",
    summary: "Gives an appointment to another groomer or bather.",
    description:
      "Allowed until the pet is ready. A new groomer must perform the services, work that day and have room under their limits. A new bather must work that day and have room. Someone whose part of the visit does not change is not checked again. `batherId` left out keeps the bather, and null takes the bather off.",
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
    description: `Takes the full list. Services that stay keep their quote; new ones are quoted from the catalog as it is now, and the expected pickup time follows. The limits are checked again for the new length of the visit. The same services in another order change nothing. ${onlyWhileScheduled}`,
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
    description: `Cancelled is final. Messages about the appointment that were queued and not sent yet are withdrawn. ${onlyWhileScheduled}`,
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
    description: `No-show is final and adds one to the household's no-show count. Refused with \`invalid_transition\` until 15 minutes after the drop-off time ends. Messages about the appointment that were queued and not sent yet are withdrawn. ${onlyWhileScheduled}`,
    roles: office,
    params: ids("appointmentId"),
    conflicts: ["invalid_transition"],
    ok: { description: "The appointment, marked as a no-show.", schema: appointmentSchema },
  });
}
