import { and, asc, eq, inArray, isNull, ne, sql } from "drizzle-orm";
import { closeSalonBodySchema, type SalonClosurePreview } from "@/contract/schemas";
import { erasedAfter } from "@/server/account/me";
import { removeDevices } from "@/server/auth/shared-devices";
import type { Transaction } from "@/server/db/client";
import * as s from "@/server/db/schema";
import { balancesOf, onSite, wrongStatus } from "./appointments";
import { invalid, Overtaken, salonRoute } from "./scope";

/** Closing a salon (docs/decisions/0018). Opening it again is the person's own doing, in account/leaving.ts. */

/** Appointments that are not over yet. `member` keeps the ones that name a person, from today on. */
export async function openAppointments(
  tx: Transaction,
  businessId: string,
  member?: string,
): Promise<{ openAppointments: number; nextServiceDate: string | null }> {
  const upcoming = sql`a.service_date >= (now() at time zone l.time_zone)::date`;
  const { rows } = await tx.execute<{ count: number; next: string | null }>(sql`
    select count(*)::int as count, (min(a.service_date) filter (where ${upcoming}))::text as next
    from appointments a
    join locations l on l.business_id = a.business_id and l.id = a.location_id
    where a.business_id = ${businessId}
      and a.status in ('scheduled', 'checked_in', 'in_progress', 'ready')
      ${member ? sql`and (a.groomer_id = ${member} or a.bather_id = ${member}) and ${upcoming}` : sql``}`);
  return { openAppointments: rows[0]!.count, nextServiceDate: rows[0]!.next };
}

/** How many people work in the salon besides this one. */
export const otherMembers = (tx: Transaction, businessId: string, member: string): Promise<number> =>
  tx.$count(
    s.memberships,
    and(eq(s.memberships.businessId, businessId), eq(s.memberships.status, "active"), ne(s.memberships.id, member)),
  );

export const previewSalonClosure = salonRoute(
  "previewSalonClosure",
  {},
  async ({ tx, businessId, caller }): Promise<SalonClosurePreview> => {
    const finished = await tx
      .select({ id: s.appointments.id })
      .from(s.appointments)
      .where(and(eq(s.appointments.businessId, businessId), eq(s.appointments.status, "completed")));
    const balances = await balancesOf(tx, businessId, finished.map((visit) => visit.id));
    return {
      ...(await openAppointments(tx, businessId)),
      balanceDueCents: [...balances.values()].reduce((sum, { dueCents }) => sum + Math.max(0, dueCents), 0),
      clients: await tx.$count(s.customers, and(eq(s.customers.businessId, businessId), isNull(s.customers.archivedAt))),
      pets: await tx.$count(s.pets, and(eq(s.pets.businessId, businessId), eq(s.pets.status, "active"))),
      otherMembers: await otherMembers(tx, businessId, caller.id),
    };
  },
);

const closedReason = { en: "The salon closed", es: "El salón cerró" };
const spoken = (name: string) => name.normalize("NFC").trim().toLocaleLowerCase("es");

export const closeSalon = salonRoute(
  "closeSalon",
  { body: closeSalonBodySchema, closes: true },
  async ({ tx, businessId, caller, body, audit }) => {
    const [salon] = await tx
      .select({ name: s.businesses.name, language: s.businesses.language })
      .from(s.businesses)
      .where(eq(s.businesses.id, businessId));
    if (spoken(body.businessName) !== spoken(salon!.name)) throw invalid("businessName");

    // History is ordered by when each change began. One that finished while
    // this waited for it began later, so this starts over and comes last.
    const { rows: later } = await tx.execute(
      sql`select 1 from appointment_events where business_id = ${businessId} and recorded_at >= transaction_timestamp() limit 1`,
    );
    if (later.length > 0) throw new Overtaken();

    const [inside] = await tx
      .select()
      .from(s.appointments)
      .where(and(eq(s.appointments.businessId, businessId), inArray(s.appointments.status, onSite)))
      .orderBy(asc(s.appointments.dropOffFrom), asc(s.appointments.id))
      .limit(1);
    if (inside) throw await wrongStatus(tx, businessId, inside);

    // Nobody is told: the salon decides what to say to its clients.
    const reason = closedReason[salon!.language];
    await tx.execute(sql`
      insert into appointment_events (business_id, appointment_id, from_status, to_status, actor_id, occurred_at)
      select business_id, id, 'scheduled', 'cancelled', ${caller.id}, now() from appointments
      where business_id = ${businessId} and status = 'scheduled'`);
    const cancelled = await tx
      .update(s.appointments)
      .set({ status: "cancelled", cancellationReason: reason })
      .where(and(eq(s.appointments.businessId, businessId), eq(s.appointments.status, "scheduled")))
      .returning({ id: s.appointments.id });
    await tx
      .update(s.messageLog)
      .set({ status: "cancelled" })
      .where(and(eq(s.messageLog.businessId, businessId), inArray(s.messageLog.status, ["queued", "failed"])));

    const [closed] = await tx
      .update(s.businesses)
      .set({ closedAt: sql`now()` })
      .where(eq(s.businesses.id, businessId))
      .returning({ at: s.businesses.closedAt });
    await audit({
      action: "closed",
      entity: "business",
      entityId: businessId,
      changes: { cancelledAppointments: cancelled.length },
    });
    // Everyone's own sessions are refused from now on because the salon is
    // closed. A shared device has nothing else to open, so it stops.
    await removeDevices(businessId);
    return { closedAt: closed!.at!.toISOString(), erasedAfter: erasedAfter(closed!.at!).toISOString() };
  },
);
