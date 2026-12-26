import { randomUUID } from "node:crypto";
import { and, eq, inArray, sql } from "drizzle-orm";
import { authTransaction } from "@/server/auth/auth";
import { accountAt, hashPassword, storeSecret, tooCommon } from "@/server/auth/passwords";
import { endSessions } from "@/server/auth/sessions";
import { type Transaction, withBusiness, withUser } from "@/server/db/client";
import * as s from "@/server/db/schema";
import { filesUnder, removeFile } from "@/server/files/storage";
import { instantsAt, nowAt } from "./salon/zone";

/**
 * One made-up salon and one account for the people at Apple who review the
 * app. No route uses this. It runs only from scripts/reviewer-salon.ts, by
 * hand (docs/reviewer-access.md).
 *
 * It cannot reach another salon. Its rows are written by the API's own
 * database role inside the one salon named here, where row-level security
 * hides every other. It takes over nothing it did not make: an email that
 * belongs to somebody, or a salon with this id that somebody else opened,
 * stops it before anything changes.
 */
export const reviewerSalon = "0b1a55e5-5a10-4f0b-8e00-000000000001";
/** The sign-in library makes the ids of real people at random, so nobody else has these two. */
export const reviewerId = "0b1a55e5-5a10-4f0b-8e00-000000000002";
const partnerId = "0b1a55e5-5a10-4f0b-8e00-000000000003";
/** Nobody can sign in as the second owner: `.invalid` addresses receive no mail. */
const partnerEmail = "luis.reviewer@pombop.invalid";

const zone = "America/Puerto_Rico";

export class NotAllowed extends Error {}

export interface ReviewerAccount {
  email: string;
  password: string;
}

/** Makes the salon and its account, or puts both back as they were. */
export async function resetReviewerSalon({ email: typed, password }: ReviewerAccount): Promise<void> {
  const email = typed.trim().toLowerCase();
  if (password.length < 10 || tooCommon(password, email)) throw new NotAllowed("the password is too short or too common");

  const holder = await accountAt(email);
  if (holder && holder.userId !== reviewerId) throw new NotAllowed("that email belongs to someone else's account");
  await withBusiness(reviewerSalon, async (tx) => {
    const [salon] = await tx.select({ id: s.businesses.id }).from(s.businesses).where(eq(s.businesses.id, reviewerSalon));
    const own = await tx
      .select({ id: s.memberships.id })
      .from(s.memberships)
      .where(and(eq(s.memberships.businessId, reviewerSalon), inArray(s.memberships.userId, [reviewerId, partnerId])));
    if (salon && own.length === 0) throw new NotAllowed("someone else opened a salon with the reviewer salon's id");
  });

  const hash = await hashPassword(password);
  await authTransaction(async (client) => {
    await client.query(`INSERT INTO "user" (id, name, email, "emailVerified") VALUES ($1, '', $2, true) ON CONFLICT (id) DO NOTHING`, [reviewerId, email]);
    const { rows } = await client.query<{ moved: string }>("SELECT sign_in.move_email($1, $2) AS moved", [reviewerId, email]);
    if (rows[0]!.moved === "taken") throw new NotAllowed("that email belongs to someone else's account");
    await storeSecret(client, reviewerId, "credential", hash);
    await client.query(`DELETE FROM account WHERE "userId" = $1 AND "providerId" = 'recovery'`, [reviewerId]);
    await endSessions(client, reviewerId);
  });
  for (const person of [
    { id: reviewerId, email, name: "Ana Rivera", language: "en" as const },
    { id: partnerId, email: partnerEmail, name: "Luis Ortega", language: "es" as const },
  ]) {
    const { name, language } = person;
    await withUser(person.id, (tx) => tx.insert(s.users).values(person).onConflictDoUpdate({ target: s.users.id, set: { name, language } }));
  }

  // Files first: while the rows are there, a run that stopped halfway can start again.
  if (process.env.FILES_BUCKET) {
    for await (const files of filesUnder(`${reviewerSalon}/`)) for (const { key } of files) await removeFile(key);
  }
  await withBusiness(
    reviewerSalon,
    async (tx) => {
      // The database erases only a salon that closed more than 30 days ago.
      await tx
        .update(s.businesses)
        .set({ closedAt: sql`now() - interval '31 days'` })
        .where(eq(s.businesses.id, reviewerSalon));
      await tx.execute(sql`select erase_salon(${reviewerSalon})`);
      await fill(tx, email);
    },
    reviewerId,
  );
}

const b = { businessId: reviewerSalon };
const addDays = (day: string, days: number) => new Date(Date.parse(`${day}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);
const minutesAgo = (minutes: number) => new Date(Date.now() - minutes * 60_000);

async function fill(tx: Transaction, email: string): Promise<void> {
  const [ana, luis, main, bath, nails, matting, release, version] = Array.from({ length: 8 }, () => randomUUID()) as [
    string, string, string, string, string, string, string, string,
  ];
  await tx.insert(s.businesses).values({ id: reviewerSalon, name: "Patitas Demo", language: "en" });
  await tx.insert(s.memberships).values([
    { ...b, id: ana, userId: reviewerId, email, name: "Ana Rivera", status: "active", isOwner: true, isFrontDesk: true, isGroomer: true, commissionBps: 5000, acceptedAt: new Date() },
    { ...b, id: luis, userId: partnerId, email: partnerEmail, name: "Luis Ortega", status: "active", isOwner: true, isGroomer: true, maxPetsPerDay: 8, commissionBps: 4500, acceptedAt: new Date() },
  ]);
  await tx.insert(s.locations).values({ ...b, id: main, name: "Main", timeZone: zone, holdingPlaces: 10, address: "100 Example Street", phone: "+17875550100" });
  // Open every day, so that there is something to do on whichever day it is reviewed.
  const weekdays = [0, 1, 2, 3, 4, 5, 6];
  await tx.insert(s.locationHours).values(weekdays.map((weekday) => ({ ...b, locationId: main, weekday, opensAt: "08:00", closesAt: "18:00" })));
  await tx.insert(s.staffShifts).values(
    [ana, luis].flatMap((membershipId) => weekdays.map((weekday) => ({ ...b, membershipId, locationId: main, weekday, startsAt: "08:00", endsAt: "18:00" }))),
  );
  await tx.insert(s.dropOffWindows).values([
    { ...b, locationId: main, opensAt: "08:00", closesAt: "10:00" },
    { ...b, locationId: main, opensAt: "10:00", closesAt: "12:00" },
  ]);

  const names = { bath: { nameEn: "Bath and haircut", nameEs: "Baño y recorte" }, nails: { nameEn: "Nail trim", nameEs: "Corte de uñas" } };
  await tx.insert(s.services).values([
    { ...b, id: bath, ...names.bath, kind: "main", bathMinutes: 40, finishMinutes: 60 },
    { ...b, id: nails, ...names.nails, kind: "add_on", finishMinutes: 10, position: 1 },
  ]);
  const prices = { small: [4500, 6000], medium: [5500, 7500], large: [7000, 9500], extra_large: [9000, 12000] } as const;
  const sizes = Object.keys(prices) as (keyof typeof prices)[];
  await tx.insert(s.servicePrices).values(
    sizes.flatMap((size) => [
      { ...b, serviceId: bath, size, priceFromCents: prices[size][0], priceToCents: prices[size][1] },
      { ...b, serviceId: nails, size, priceFromCents: 1200, priceToCents: 1200 },
    ]),
  );
  await tx.insert(s.staffServices).values([ana, luis].flatMap((membershipId) => [bath, nails].map((serviceId) => ({ ...b, membershipId, serviceId }))));
  await tx.insert(s.surcharges).values({ ...b, id: matting, nameEn: "Matting", nameEs: "Nudos", amountCents: 1500 });
  await tx.insert(s.agreements).values({ ...b, id: release, kind: "matted_pet_release", nameEn: "Matted pet release", nameEs: "Relevo por pelo enredado", required: false });
  await tx.insert(s.agreementVersions).values({
    ...b,
    id: version,
    agreementId: release,
    number: 1,
    textEn: "I understand that removing mats can irritate the skin.",
    textEs: "Entiendo que quitar los nudos puede irritar la piel.",
    publishedBy: ana,
  });

  interface Pet {
    id: string;
    size: keyof typeof prices;
    client: { id: string; contactId: string; contact: string };
  }
  const household = async (contact: string, phone: string, pets: (Omit<typeof s.pets.$inferInsert, "businessId" | "customerId" | "size"> & { size: keyof typeof prices })[]) => {
    const client = { id: randomUUID(), contactId: randomUUID(), contact };
    await tx.insert(s.customers).values({ ...b, id: client.id, name: contact });
    await tx.insert(s.customerContacts).values({
      ...b, id: client.contactId, customerId: client.id, name: contact, phone, language: "en", isPrimary: true, mayPickUp: true,
    });
    return Promise.all(
      pets.map(async ({ size, ...pet }): Promise<Pet> => {
        const id = randomUUID();
        await tx.insert(s.pets).values({ ...b, ...pet, id, customerId: client.id, size });
        return { id, size, client };
      }),
    );
  };
  // 555-01xx numbers belong to nobody, and no contact has a channel, so no message can go out.
  const [luna, coco] = await household("Marisol Vega", "+17875550123", [
    { name: "Luna", species: "dog", size: "small", breed: "Shih Tzu", preferences: "Teddy bear cut, short ears", preferencesLanguage: "en", preferredGroomerId: ana, usualIntervalWeeks: 6 },
    { name: "Coco", species: "dog", size: "medium", breed: "Cocker Spaniel", usualIntervalWeeks: 5 },
  ]);
  const [otherLuna] = await household("Héctor Ruiz", "+17875550124", [{ name: "Luna", species: "dog", size: "large", breed: "Golden Retriever" }]);
  const [max, nala] = await household("Carmen Soto", "+17875550125", [
    { name: "Max", species: "dog", size: "extra_large", breed: "Bernese Mountain Dog" },
    { name: "Nala", species: "cat", size: "small", breed: "Persian" },
  ]);
  await tx.insert(s.petAlerts).values([
    { ...b, petId: luna!.id, code: "nervous", createdBy: ana },
    { ...b, petId: max!.id, code: "bites", detail: "Only when his paws are touched.", detailLanguage: "en", createdBy: ana },
  ]);

  const { day: today } = await nowAt(tx, zone);

  /** Books a visit and takes it as far as `steps` go. Each step is `[status, when]`. */
  const visit = async (
    pet: Pet,
    on: { inDays: number; from: string; to: string; ready: string; groomer: string; confirmed?: boolean },
    steps: [status: "checked_in" | "in_progress" | "ready" | "completed" | "no_show", at: Date][] = [],
    money: { totalCents?: number; paidCents?: number; tipCents?: number } = {},
  ): Promise<string> => {
    const id = randomUUID();
    const day = addDays(today, on.inDays);
    const [from, to, ready] = await instantsAt(tx, zone, day, [on.from, on.to, on.ready]);
    const [low, high] = prices[pet.size];
    const last = steps.at(-1);
    const done = steps.some(([status]) => status === "ready");
    await tx.insert(s.appointments).values({
      ...b,
      id,
      locationId: main,
      customerId: pet.client.id,
      petId: pet.id,
      groomerId: on.groomer,
      status: last?.[0] ?? "scheduled",
      serviceDate: day,
      dropOffFrom: from!,
      dropOffTo: to!,
      expectedPickupAt: ready!,
      quotedFromCents: low,
      quotedToCents: high,
      ...(on.confirmed ? { confirmedAt: minutesAgo(24 * 60), confirmedBy: "staff" as const } : {}),
      ...(done ? { outcome: "complete" as const } : {}),
      ...(last?.[0] === "completed" ? { releasedAt: last[1], releasedToContactId: pet.client.contactId, releasedToName: pet.client.contact, commissionBps: on.groomer === ana ? 5000 : 4500 } : {}),
      createdBy: ana,
    });
    await tx.insert(s.appointmentServices).values({ ...b, appointmentId: id, serviceId: bath, ...names.bath, bathMinutes: 40, finishMinutes: 60, quotedFromCents: low, quotedToCents: high });
    const booked = new Date(Math.min(Date.now(), from!.getTime()) - 7 * 24 * 60 * 60_000);
    let before: "scheduled" | (typeof steps)[number][0] | null = null;
    for (const [status, at] of [["scheduled", booked] as const, ...steps]) {
      await tx.insert(s.appointmentEvents).values({ ...b, appointmentId: id, fromStatus: before, toStatus: status, actorId: ana, occurredAt: at });
      before = status;
    }
    if (money.totalCents !== undefined) {
      const acceptance = randomUUID();
      const accepted = { ...b, appointmentId: id, recordedBy: ana };
      await tx.insert(s.priceAcceptances).values({
        ...accepted, id: acceptance, quotedFromCents: low, quotedToCents: high, subtotalCents: money.totalCents, totalCents: money.totalCents,
        acceptedByContactId: pet.client.contactId, acceptedByName: pet.client.contact, method: "in_person", acceptedAt: steps[0]![1],
      });
      await tx.insert(s.priceAcceptanceLines).values({
        ...b, acceptanceId: acceptance, kind: "service", serviceId: bath, labelEn: names.bath.nameEn, labelEs: names.bath.nameEs, amountCents: money.totalCents,
      });
      const received = { ...accepted, method: "cash" as const, receivedAt: last![1] };
      if (money.paidCents) await tx.insert(s.payments).values({ ...received, kind: "payment", amountCents: money.paidCents });
      if (money.tipCents) await tx.insert(s.payments).values({ ...received, kind: "tip", amountCents: money.tipCents, tipForId: on.groomer });
    }
    return id;
  };

  const morning = { from: "08:00", to: "10:00", ready: "13:00" };
  const noon = { from: "10:00", to: "12:00", ready: "16:00" };
  // Today: a visit in every state the day can show. Luna still has everything to pay, Coco a part.
  const lunaToday = await visit(luna!, { inDays: 0, ...morning, groomer: ana }, [["checked_in", minutesAgo(150)], ["in_progress", minutesAgo(130)], ["ready", minutesAgo(20)]], { totalCents: 6000 });
  await visit(coco!, { inDays: 0, ...morning, groomer: luis }, [["checked_in", minutesAgo(90)], ["in_progress", minutesAgo(40)]], { totalCents: 6500, paidCents: 2000 });
  await visit(max!, { inDays: 0, ...noon, groomer: ana }, [["checked_in", minutesAgo(15)]]);
  await visit(nala!, { inDays: 0, ...morning, groomer: ana }, [["checked_in", minutesAgo(240)], ["in_progress", minutesAgo(230)], ["ready", minutesAgo(170)], ["completed", minutesAgo(140)]], { totalCents: 5500, paidCents: 5500, tipCents: 1000 });
  await visit(otherLuna!, { inDays: 0, ...noon, groomer: luis });

  // Earlier visits, one of them with something still to pay.
  const ago = (days: number, hours = 0) => minutesAgo((days * 24 - hours) * 60);
  const past = (days: number): Parameters<typeof visit>[2] => [["checked_in", ago(days)], ["in_progress", ago(days, 0.5)], ["ready", ago(days, 2)], ["completed", ago(days, 3)]];
  const lunaBefore = await visit(luna!, { inDays: -42, ...morning, groomer: ana, confirmed: true }, past(42), { totalCents: 5500, paidCents: 5500, tipCents: 800 });
  await visit(otherLuna!, { inDays: -30, ...noon, groomer: luis, confirmed: true }, past(30), { totalCents: 8500, paidCents: 6000 });
  await visit(max!, { inDays: -21, ...noon, groomer: ana }, [["no_show", ago(21)]]);

  // The next two weeks, so that a later day of the review has visits too.
  const pets = [luna!, coco!, otherLuna!, max!, nala!];
  for (let inDays = 1; inDays <= 14; inDays++) {
    await visit(pets[inDays % 5]!, { inDays, ...morning, groomer: inDays % 2 ? ana : luis, confirmed: true });
    await visit(pets[(inDays + 2) % 5]!, { inDays, ...noon, groomer: inDays % 2 ? luis : ana });
  }

  await tx.insert(s.notes).values({
    ...b, petId: luna!.id, appointmentId: lunaBefore, kind: "report_card", body: "Luna did great. A few mats behind the ears.", language: "en", authorId: ana, writtenAt: ago(42, 2),
  });
  await tx.insert(s.agreementSignatures).values({
    ...b, agreementVersionId: version, customerId: luna!.client.id, contactId: luna!.client.contactId, petId: luna!.id, appointmentId: lunaToday,
    signedName: luna!.client.contact, language: "en", method: "paper", signedAt: minutesAgo(145), recordedBy: ana,
  });
}
