import type { signInWithPinBodySchema, sharedDeviceStaffSchema, SignedIn as SignedInBody } from "@/contract/schemas";
import { and, asc, eq, isNull } from "drizzle-orm";
import type { z } from "zod";
import { authTransaction } from "@/server/auth/auth";
import { countPin, forgetPin, pinLocks, pinMatches, pinOf, pinsOf, type SharedDeviceRow, deviceWith } from "@/server/auth/shared-devices";
import { awaitChanges, openStaffSession, personOf } from "@/server/auth/sessions";
import { withBusiness } from "@/server/db/client";
import * as s from "@/server/db/schema";
import { Refusal } from "@/server/http/problem";
import { loadMe } from "./me";

/**
 * What a salon's shared device can do before anyone is signed in on it: show
 * the names of the staff, and open the salon as one of them with their PIN.
 */

export const sharedDeviceHeader = "x-pombop-device";

/** The device a request comes from. One that was removed, or not used for 90 days, is refused. */
async function deviceOf(request: Request): Promise<SharedDeviceRow> {
  const token = request.headers.get(sharedDeviceHeader)?.trim();
  const device = token ? await deviceWith(token) : undefined;
  if (!device) throw new Refusal(401, "device_not_authorized");
  return device;
}

/** The salon as its shared device may know it: its name and who works there now. Nothing when it is closed. */
function staffOf(businessId: string) {
  return withBusiness(businessId, async (tx) => {
    const [salon] = await tx
      .select({ name: s.businesses.name })
      .from(s.businesses)
      .where(and(eq(s.businesses.id, businessId), isNull(s.businesses.closedAt)));
    const staff = await tx
      .select({ memberId: s.memberships.id, userId: s.memberships.userId, name: s.memberships.name })
      .from(s.memberships)
      .where(and(eq(s.memberships.businessId, businessId), eq(s.memberships.status, "active")))
      .orderBy(asc(s.memberships.name), asc(s.memberships.id));
    return salon && { name: salon.name, staff };
  });
}

export async function getSharedDevice(request: Request): Promise<z.infer<typeof sharedDeviceStaffSchema>> {
  const device = await deviceOf(request);
  const salon = await staffOf(device.businessId);
  if (!salon) throw new Refusal(401, "device_not_authorized");
  const pins = await pinsOf(device.businessId);
  const locks = await pinLocks(device, salon.staff.map((person) => person.memberId));
  return {
    id: device.id,
    name: device.name,
    businessId: device.businessId,
    businessName: salon.name,
    staff: salon.staff.map(({ memberId, name }) => ({
      memberId,
      name,
      hasPin: pins.has(memberId),
      lockedUntil: locks.get(memberId)?.toISOString() ?? null,
    })),
  };
}

export async function signInWithPin(request: Request, body: z.infer<typeof signInWithPinBodySchema>): Promise<SignedInBody> {
  const device = await deviceOf(request);
  const memberId = body.memberId.toLowerCase();
  // Counted before the PIN is checked, so that tries sent together are all counted.
  const { lastTry, retryAfter } = await countPin(device, memberId);

  const salon = await staffOf(device.businessId);
  if (!salon) throw new Refusal(401, "device_not_authorized");
  const person = salon.staff.find((one) => one.memberId === memberId);
  const pin = await pinOf(device.businessId, memberId);
  const right = await pinMatches(memberId, body.pin, pin?.hash);
  const token =
    right && pin && person?.userId === pin.userId
      ? await authTransaction(async (client) => {
          await awaitChanges(client, pin.userId);
          // A PIN removed or changed while it was being checked no longer opens anything.
          const { rowCount } = await client.query(
            "SELECT 1 FROM staff_pin WHERE business_id = $1 AND member_id = $2 AND hash = $3 FOR SHARE",
            [device.businessId, memberId, pin.hash],
          );
          return rowCount ? openStaffSession(client, pin.userId, device) : undefined;
        }).catch((error: unknown) => {
          // The owner removed the device at the same moment.
          if ((error as { code?: string }).code === "23503") throw new Refusal(401, "device_not_authorized");
          throw error;
        })
      : undefined;
  if (!token) {
    if (lastTry) throw new Refusal(429, "rate_limited", { headers: { "retry-after": String(retryAfter) } });
    throw new Refusal(401, "invalid_pin");
  }
  await forgetPin(device, memberId);
  return { token, me: await loadMe(await personOf(token)) };
}
