import { and, eq } from "drizzle-orm";
import type { z } from "zod";
import { authorizeSharedDeviceBodySchema, setPinBodySchema, type sharedDeviceSchema } from "@/contract/schemas";
import {
  authorizeDevice,
  devicesOf,
  pinOf,
  pinTooCommon,
  removeDevices,
  removePinOf,
  type SharedDeviceRow,
  storePin,
} from "@/server/auth/shared-devices";
import * as s from "@/server/db/schema";
import { Refusal } from "@/server/http/problem";
import { invalid, notFound, salonRoute } from "./scope";

/** The devices a salon's staff share, and each person's PIN there. */

const shown = (row: SharedDeviceRow): z.infer<typeof sharedDeviceSchema> => ({
  id: row.id,
  name: row.name,
  device: row.device,
  authorizedBy: row.authorizedBy,
  authorizedAt: row.authorizedAt.toISOString(),
  lastUsedAt: row.lastUsedAt?.toISOString() ?? null,
});

export const listSharedDevices = salonRoute("listSharedDevices", {}, async ({ businessId }) => ({
  items: (await devicesOf(businessId)).map(shown),
}));

export const authorizeSharedDevice = salonRoute(
  "authorizeSharedDevice",
  { body: authorizeSharedDeviceBodySchema },
  async ({ tx, businessId, person, caller, body, audit }) => {
    const [owner] = await tx
      .select({ name: s.memberships.name })
      .from(s.memberships)
      .where(and(eq(s.memberships.businessId, businessId), eq(s.memberships.id, caller.id)));
    const id = body.id.toLowerCase();
    const { row, token, added } = await authorizeDevice(person, businessId, { ...body, id, authorizedBy: owner!.name });
    if (added) await audit({ action: "added", entity: "shared_device", entityId: id, changes: { name: body.name } });
    return { sharedDevice: shown(row), deviceToken: token };
  },
);

export const removeSharedDevice = salonRoute(
  "removeSharedDevice",
  { ids: ["sharedDeviceId"] },
  async ({ businessId, ids, audit }) => {
    for (const { id, name } of await removeDevices(businessId, ids.sharedDeviceId)) {
      await audit({ action: "removed", entity: "shared_device", entityId: id, changes: { name } });
    }
  },
);

export const getMyPin = salonRoute("getMyPin", {}, async ({ businessId, caller }) => ({
  hasPin: Boolean(await pinOf(businessId, caller.id)),
}));

export const setMyPin = salonRoute("setMyPin", { body: setPinBodySchema }, async ({ businessId, person, caller, body }) => {
  if (pinTooCommon(body.pin)) throw invalid("pin", "too_common");
  await storePin(person, businessId, caller.id, body.pin);
  return { hasPin: true };
});

export const removePin = salonRoute("removePin", { ids: ["memberId"] }, async ({ tx, businessId, caller, ids, audit }) => {
  if (!caller.isOwner && ids.memberId !== caller.id) throw new Refusal(403, "forbidden");
  const [member] = await tx
    .select({ id: s.memberships.id })
    .from(s.memberships)
    .where(and(eq(s.memberships.businessId, businessId), eq(s.memberships.id, ids.memberId)));
  if (!member) throw notFound();
  if (await removePinOf(businessId, member.id)) await audit({ action: "pin_removed", entity: "member", entityId: member.id });
});
