import { and, eq, inArray, ne, or, sql } from "drizzle-orm";
import type { z } from "zod";
import { type commissionReportSchema, type dayMoneySchema, getCommissionReportQuerySchema } from "@/contract/schemas";
import * as s from "@/server/db/schema";
import { Refusal } from "@/server/http/problem";
import { invalid, notFound, salonRoute } from "./scope";
import { dayAfter, instantsAt } from "./zone";

type CommissionReport = z.infer<typeof commissionReportSchema>;
type DayMoney = z.infer<typeof dayMoneySchema>;

/** The longest stretch one report covers. */
const longestDays = 366;
const daysBetween = (from: string, to: string) => (Date.parse(to) - Date.parse(from)) / 86_400_000;

export const getCommissionReport = salonRoute(
  "getCommissionReport",
  { query: getCommissionReportQuerySchema },
  async ({ tx, businessId, caller, query }): Promise<CommissionReport> => {
    if (query.to < query.from) throw invalid("to");
    if (daysBetween(query.from, query.to) >= longestDays) throw invalid("to", "too_long");
    // What each person earns stays with the owner. Anyone else reads their own line.
    if (!caller.isOwner && query.memberId !== undefined && query.memberId !== caller.id) throw new Refusal(403, "forbidden");
    const only = caller.isOwner ? query.memberId : caller.id;

    const [salon] = await tx
      .select({ afterDiscounts: s.businesses.commissionAfterDiscounts })
      .from(s.businesses)
      .where(eq(s.businesses.id, businessId));

    const afterDiscounts = salon?.afterDiscounts ?? true;

    // The work: appointments the pet went home from, each with the price the customer accepted last.
    // Commission is worked out for each appointment and rounded to the cent, then added up.
    const { rows: work } = await tx.execute<{ member: string; visits: number; charge: string; commission: string }>(sql`
      select a.groomer_id as member,
             count(*)::int as visits,
             coalesce(sum(p.total_cents), 0) as charge,
             coalesce(sum(round(
               (case when ${afterDiscounts}::boolean then p.total_cents else p.subtotal_cents end)::numeric
               * coalesce(a.commission_bps, 0) / 10000)), 0) as commission
        from appointments a
        left join lateral (
          select pa.total_cents, pa.subtotal_cents
            from price_acceptances pa
           where pa.business_id = a.business_id and pa.appointment_id = a.id
           order by pa.recorded_at desc, pa.id desc
           limit 1
        ) p on true
       where a.business_id = ${businessId}
         and a.status = 'completed'
         and a.service_date between ${query.from}::date and ${query.to}::date
         ${only ? sql`and a.groomer_id = ${only}::uuid` : sql``}
       group by a.groomer_id
    `);

    // The tips: each names who it is for. A reversal takes its tip back.
    const { rows: tips } = await tx.execute<{ member: string; tips: string }>(sql`
      select t.tip_for_id as member,
             greatest(sum(t.amount_cents) - coalesce(sum(r.reversed), 0), 0) as tips
        from payments t
        join appointments a on a.business_id = t.business_id and a.id = t.appointment_id
        left join lateral (
          select sum(x.amount_cents) as reversed
            from payments x
           where x.business_id = t.business_id and x.appointment_id = t.appointment_id
             and x.kind = 'reversal' and x.answers_id = t.id
        ) r on true
       where t.business_id = ${businessId}
         and t.kind = 'tip'
         and a.status = 'completed'
         and a.service_date between ${query.from}::date and ${query.to}::date
         ${only ? sql`and t.tip_for_id = ${only}::uuid` : sql``}
       group by t.tip_for_id
    `);

    // One line for everyone who grooms and has not been removed, the same people who can be booked,
    // and for anyone else with work or tips in the range.
    const named = [...new Set([...work.map((row) => row.member), ...tips.map((row) => row.member), ...(only ? [only] : [])])];
    const members = await tx
      .select({ id: s.memberships.id, name: s.memberships.name, isGroomer: s.memberships.isGroomer, status: s.memberships.status })
      .from(s.memberships)
      .where(
        and(
          eq(s.memberships.businessId, businessId),
          only
            ? eq(s.memberships.id, only)
            : or(
                and(eq(s.memberships.isGroomer, true), ne(s.memberships.status, "removed")),
                named.length ? inArray(s.memberships.id, named) : undefined,
              ),
        ),
      )
      .orderBy(s.memberships.name, s.memberships.id);
    if (only && members.length === 0) throw invalid("memberId");

    return {
      from: query.from,
      to: query.to,
      items: members.map((member) => {
        const done = work.find((row) => row.member === member.id);
        return {
          groomer: { id: member.id, name: member.name },
          completedAppointments: done?.visits ?? 0,
          chargeCents: Number(done?.charge ?? 0),
          commissionCents: Number(done?.commission ?? 0),
          tipCents: Number(tips.find((row) => row.member === member.id)?.tips ?? 0),
        };
      }),
    };
  },
);

export const getDayMoney = salonRoute(
  "getDayMoney",
  { ids: ["locationId"], days: ["serviceDate"] },
  async ({ tx, businessId, ids }): Promise<DayMoney> => {
    const [location] = await tx
      .select({ id: s.locations.id, timeZone: s.locations.timeZone })
      .from(s.locations)
      .where(and(eq(s.locations.businessId, businessId), eq(s.locations.id, ids.locationId)));
    if (!location) throw notFound();
    const day = ids.serviceDate;
    // The day runs from midnight to midnight at the location, however many hours that is.
    const [from] = await instantsAt(tx, location.timeZone, day, ["00:00"]);
    const [until] = await instantsAt(tx, location.timeZone, dayAfter(day), ["00:00"]);
    const { rows } = await tx.execute<{ method: DayMoney["methods"][number]["method"]; payments: string; tips: string; refunds: string }>(sql`
      select p.method,
             coalesce(sum(p.amount_cents) filter (where p.kind in ('payment', 'deposit')), 0) as payments,
             coalesce(sum(p.amount_cents) filter (where p.kind = 'tip'), 0) as tips,
             coalesce(sum(p.amount_cents) filter (where p.kind = 'refund'), 0) as refunds
        from payments p
        join appointments a on a.business_id = p.business_id and a.id = p.appointment_id
       where p.business_id = ${businessId}
         and a.location_id = ${location.id}
         and p.received_at >= ${from!.toISOString()}::timestamptz
         and p.received_at < ${until!.toISOString()}::timestamptz
         and p.kind <> 'reversal'
         and not exists (
           select 1 from payments r
            where r.business_id = p.business_id and r.kind = 'reversal' and r.answers_id = p.id
              and r.appointment_id = p.appointment_id
         )
       group by p.method
       order by p.method
    `);
    const methods = rows.map((row) => {
      const [paymentCents, tipCents, refundCents] = [Number(row.payments), Number(row.tips), Number(row.refunds)];
      return { method: row.method, paymentCents, tipCents, refundCents, netCents: paymentCents + tipCents - refundCents };
    });
    const sum = (field: "paymentCents" | "tipCents" | "refundCents" | "netCents") =>
      methods.reduce((total, method) => total + method[field], 0);
    return {
      locationId: location.id,
      serviceDate: day,
      methods,
      paymentCents: sum("paymentCents"),
      tipCents: sum("tipCents"),
      refundCents: sum("refundCents"),
      netCents: sum("netCents"),
    };
  },
);
