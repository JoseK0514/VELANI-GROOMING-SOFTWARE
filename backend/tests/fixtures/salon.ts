import { randomUUID } from "node:crypto";
import type { Client } from "pg";
import { withBusiness } from "@/server/db/client";
import * as s from "@/server/db/schema";

export type Salon = Awaited<ReturnType<typeof seedSalon>>;

const at = (day: string, time: string) => new Date(`${day}T${time}:00Z`);

/**
 * Creates one complete salon through the API's own database role: an owner,
 * a second groomer, a catalog, a household with a pet, and one appointment
 * taken from booking through pickup. Every table receives at least one row,
 * so the isolation tests cover all of them.
 */
export async function seedSalon(label: string, language: "en" | "es") {
  const ids = {
    business: randomUUID(),
    user: randomUUID(),
    owner: randomUUID(),
    groomer: randomUUID(),
    location: randomUUID(),
    bath: randomUUID(),
    nails: randomUUID(),
    matting: randomUUID(),
    agreement: randomUUID(),
    agreementVersion: randomUUID(),
    customer: randomUUID(),
    contact: randomUUID(),
    pet: randomUUID(),
    appointment: randomUUID(),
    acceptance: randomUUID(),
    payment: randomUUID(),
  };
  const b = { businessId: ids.business };
  const day = "2027-03-01";

  await withBusiness(
    ids.business,
    async (tx) => {
      await tx.insert(s.users).values({
        id: ids.user,
        email: `owner@${label}.example`,
        name: `${label} owner`,
        language,
      });
      await tx.insert(s.businesses).values({ id: ids.business, name: label, language });
      await tx.insert(s.memberships).values([
        {
          ...b,
          id: ids.owner,
          userId: ids.user,
          email: `owner@${label}.example`,
          name: `${label} owner`,
          status: "active",
          isOwner: true,
          isFrontDesk: true,
          isGroomer: true,
          maxPetsPerDay: 6,
          maxPetsAtOnce: 2,
          commissionBps: 5000,
        },
        {
          ...b,
          id: ids.groomer,
          invitedBy: ids.owner,
          email: `groomer@${label}.example`,
          name: `${label} groomer`,
          isGroomer: true,
          maxPetsPerDay: 5,
          maxPetsAtOnce: 2,
          commissionBps: 4000,
        },
      ]);
      await tx.insert(s.locations).values({
        ...b,
        id: ids.location,
        name: "Main",
        timeZone: "America/Puerto_Rico",
        holdingPlaces: 6,
      });
      await tx
        .insert(s.dropOffWindows)
        .values({ ...b, locationId: ids.location, opensAt: "08:00", closesAt: "09:30" });
      await tx
        .insert(s.locationHours)
        .values({ ...b, locationId: ids.location, weekday: 1, opensAt: "08:00", closesAt: "17:00" });
      await tx.insert(s.staffShifts).values({
        ...b,
        membershipId: ids.owner,
        locationId: ids.location,
        weekday: 1,
        startsAt: "08:00",
        endsAt: "17:00",
      });
      await tx
        .insert(s.timeOff)
        .values({ ...b, membershipId: ids.groomer, firstDay: "2027-04-05", lastDay: "2027-04-09" });

      await tx.insert(s.services).values([
        {
          ...b,
          id: ids.bath,
          nameEn: "Bath and haircut",
          nameEs: "Baño y recorte",
          kind: "main",
          bathMinutes: 40,
          finishMinutes: 60,
        },
        {
          ...b,
          id: ids.nails,
          nameEn: "Nail trim",
          nameEs: "Corte de uñas",
          kind: "add_on",
          finishMinutes: 10,
        },
      ]);
      await tx.insert(s.servicePrices).values([
        { ...b, serviceId: ids.bath, size: "small", priceFromCents: 4500, priceToCents: 6000 },
        { ...b, serviceId: ids.bath, size: "large", priceFromCents: 7000, priceToCents: 9500 },
        { ...b, serviceId: ids.nails, size: "small", priceFromCents: 1200, priceToCents: 1200 },
      ]);
      await tx.insert(s.staffServices).values([
        { ...b, membershipId: ids.owner, serviceId: ids.bath },
        { ...b, membershipId: ids.owner, serviceId: ids.nails },
      ]);
      await tx.insert(s.surcharges).values({
        ...b,
        id: ids.matting,
        nameEn: "Matting",
        nameEs: "Nudos",
        amountCents: 1500,
      });
      await tx.insert(s.agreements).values({
        ...b,
        id: ids.agreement,
        kind: "matted_pet_release",
        nameEn: "Matted pet release",
        nameEs: "Relevo por pelo enredado",
        required: true,
      });
      await tx.insert(s.agreementVersions).values({
        ...b,
        id: ids.agreementVersion,
        agreementId: ids.agreement,
        number: 1,
        textEn: "I understand that removing mats can irritate the skin.",
        textEs: "Entiendo que quitar los nudos puede irritar la piel.",
        publishedBy: ids.owner,
      });

      await tx.insert(s.customers).values({ ...b, id: ids.customer, name: `${label} household` });
      await tx.insert(s.customerContacts).values({
        ...b,
        id: ids.contact,
        customerId: ids.customer,
        name: "Marisol Vega",
        phone: "+17875550123",
        email: `marisol@${label}.example`,
        channel: "email",
        language,
        isPrimary: true,
        mayPickUp: true,
      });
      await tx.insert(s.pets).values({
        ...b,
        id: ids.pet,
        customerId: ids.customer,
        name: "Coco",
        species: "dog",
        size: "small",
        breed: "Shih Tzu",
        preferences: "Teddy bear cut, short ears",
        preferencesLanguage: "en",
        preferredGroomerId: ids.owner,
        usualIntervalWeeks: 6,
      });
      await tx.insert(s.petAlerts).values({ ...b, petId: ids.pet, code: "nervous", createdBy: ids.owner });
      await tx
        .insert(s.petServicePrices)
        .values({ ...b, petId: ids.pet, serviceId: ids.bath, priceCents: 5000 });
      await tx.insert(s.documents).values({
        ...b,
        petId: ids.pet,
        kind: "vaccination_record",
        label: "Rabies",
        fileKey: `${ids.business}/documents/rabies.jpg`,
        expiresOn: "2028-01-15",
        uploadedBy: ids.owner,
      });
      await tx.insert(s.consents).values({
        ...b,
        customerId: ids.customer,
        contactId: ids.contact,
        kind: "appointment_messages",
        granted: true,
        source: "in_person",
        recordedBy: ids.owner,
      });

      await tx.insert(s.appointments).values({
        ...b,
        id: ids.appointment,
        locationId: ids.location,
        customerId: ids.customer,
        petId: ids.pet,
        groomerId: ids.owner,
        serviceDate: day,
        dropOffFrom: at(day, "12:00"),
        dropOffTo: at(day, "13:30"),
        expectedPickupAt: at(day, "17:00"),
        quotedFromCents: 5000,
        quotedToCents: 6000,
        createdBy: ids.owner,
      });
      await tx.insert(s.appointmentServices).values({
        ...b,
        appointmentId: ids.appointment,
        serviceId: ids.bath,
        nameEn: "Bath and haircut",
        nameEs: "Baño y recorte",
        bathMinutes: 40,
        finishMinutes: 60,
        quotedFromCents: 5000,
        quotedToCents: 6000,
      });
      await tx.insert(s.appointmentEvents).values({
        ...b,
        appointmentId: ids.appointment,
        fromStatus: null,
        toStatus: "scheduled",
        actorId: ids.owner,
        occurredAt: at("2027-02-20", "15:00"),
      });
      await tx.insert(s.priceAcceptances).values({
        ...b,
        id: ids.acceptance,
        appointmentId: ids.appointment,
        quotedFromCents: 5000,
        quotedToCents: 6000,
        subtotalCents: 6500,
        discountCents: 500,
        totalCents: 6000,
        acceptedByContactId: ids.contact,
        acceptedByName: "Marisol Vega",
        method: "in_person",
        acceptedAt: at(day, "12:10"),
        recordedBy: ids.owner,
      });
      await tx.insert(s.priceAcceptanceLines).values([
        {
          ...b,
          acceptanceId: ids.acceptance,
          kind: "service",
          serviceId: ids.bath,
          labelEn: "Bath and haircut",
          labelEs: "Baño y recorte",
          amountCents: 5000,
        },
        {
          ...b,
          acceptanceId: ids.acceptance,
          kind: "surcharge",
          surchargeId: ids.matting,
          labelEn: "Matting",
          labelEs: "Nudos",
          amountCents: 1500,
          reason: "Mats behind both ears",
          position: 1,
        },
        {
          ...b,
          acceptanceId: ids.acceptance,
          kind: "discount",
          labelEn: "Returning customer",
          labelEs: "Cliente frecuente",
          amountCents: -500,
          reason: "Sixth visit",
          position: 2,
        },
      ]);
      await tx.insert(s.agreementSignatures).values({
        ...b,
        agreementVersionId: ids.agreementVersion,
        customerId: ids.customer,
        contactId: ids.contact,
        petId: ids.pet,
        appointmentId: ids.appointment,
        signedName: "Marisol Vega",
        language,
        method: "on_device",
        signedAt: at(day, "12:08"),
        recordedBy: ids.owner,
      });
      await tx.insert(s.notes).values({
        ...b,
        petId: ids.pet,
        appointmentId: ids.appointment,
        kind: "report_card",
        body: "Coco did great today. A few mats behind the ears.",
        language: "en",
        authorId: ids.owner,
        writtenAt: at(day, "15:30"),
      });
      await tx.insert(s.photos).values({
        ...b,
        petId: ids.pet,
        appointmentId: ids.appointment,
        kind: "condition",
        fileKey: `${ids.business}/photos/arrival.jpg`,
        takenBy: ids.owner,
        takenAt: at(day, "12:05"),
      });
      await tx.insert(s.payments).values([
        {
          ...b,
          id: ids.payment,
          appointmentId: ids.appointment,
          kind: "payment",
          amountCents: 6000,
          method: "ath_movil",
          reference: "A1B2C3",
          recordedBy: ids.owner,
          receivedAt: at(day, "16:45"),
        },
        {
          ...b,
          appointmentId: ids.appointment,
          kind: "tip",
          amountCents: 1000,
          method: "cash",
          tipForId: ids.owner,
          recordedBy: ids.owner,
          receivedAt: at(day, "16:45"),
        },
      ]);

      await tx.insert(s.clientChanges).values({
        ...b,
        id: randomUUID(),
        membershipId: ids.owner,
        operation: "appointment.check_in",
        outcome: "applied",
      });
      await tx.insert(s.messageLog).values({
        ...b,
        customerId: ids.customer,
        contactId: ids.contact,
        appointmentId: ids.appointment,
        event: "booking",
        channel: "email",
        language,
        status: "sent",
      });
      await tx.insert(s.auditLog).values({
        ...b,
        actorId: ids.owner,
        action: "service.price_changed",
        entity: "service",
        entityId: ids.bath,
        changes: { size: "small", from: 4000, to: 4500 },
      });
    },
    ids.user,
  );

  return ids;
}

/**
 * Moves a booked appointment to another day, or to today at its location, and
 * says which day it was on. A pet is only checked in on its day, and the tests
 * book ahead.
 */
export async function putOnDay(client: Client, appointmentId: string, day?: string): Promise<string> {
  await client.query("BEGIN");
  try {
    await client.query("SET LOCAL session_replication_role = replica");
    const { rows } = await client.query(
      `UPDATE appointments a SET
         service_date = was.wanted,
         drop_off_from = a.drop_off_from + make_interval(days => was.wanted - was.service_date),
         drop_off_to = a.drop_off_to + make_interval(days => was.wanted - was.service_date),
         expected_pickup_at = a.expected_pickup_at + make_interval(days => was.wanted - was.service_date)
       FROM (
         SELECT b.id, b.service_date, coalesce($2::date, (now() AT TIME ZONE l.time_zone)::date) AS wanted
           FROM appointments b JOIN locations l ON l.id = b.location_id
          WHERE b.id = $1
       ) was
       WHERE a.id = was.id
       RETURNING was.service_date::text AS day`,
      [appointmentId, day ?? null],
    );
    await client.query("COMMIT");
    return rows[0].day as string;
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  }
}
