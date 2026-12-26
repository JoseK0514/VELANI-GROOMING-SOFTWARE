import type { components } from "@/api/schema";
import { call } from "./http";

/** How a person gets in, the devices they are signed in on, the devices staff share, and leaving. */

/** What the person set up to get in. */
export interface Security {
  hasPassword: boolean;
  /** When the emergency code that works now was made. Undefined when there is none, or it was used. */
  recoveryCodeAt?: Date;
}

export type DeviceKind = "iphone" | "ipad" | "browser";

/** What this browser says it is, so the person recognizes it in the list. */
export interface ThisDevice {
  kind: DeviceKind;
  name: string;
}

/** A place where the person is signed in now. */
export interface SignedInDevice {
  id: string;
  kind: DeviceKind;
  name: string;
  signedInAt: Date;
  /** Accurate to the hour. */
  lastUsedAt: Date;
  /** Until when a device the person chose to stay signed in on may do so. */
  staysUntil?: Date;
  isCurrent: boolean;
  /** Opened with the person's PIN on a device the salon shares. */
  isShared: boolean;
}

/** A device the staff of a salon share with a PIN. */
export interface SharedDevice {
  id: string;
  name: string;
  authorizedBy: string;
  authorizedAt: Date;
  lastUsedAt?: Date;
}

export interface StaffName {
  memberId: string;
  name: string;
  hasPin: boolean;
  /** After five wrong PINs in a row. */
  lockedUntil?: Date;
}

/** What a shared device shows before anybody enters a PIN. */
export interface SharedPlace {
  businessId: string;
  businessName: string;
  staff: StaffName[];
}

/** What deleting the account means for one salon. */
export interface DeletionSalon {
  businessId: string;
  businessName: string;
  isOwner: boolean;
  isOnlyOwner: boolean;
  otherMembers: number;
  openAppointments: number;
  /** "YYYY-MM-DD" on the salon's calendar. */
  nextDay?: string;
}

/** What closing a salon would end. */
export interface ClosurePreview {
  openAppointments: number;
  nextDay?: string;
  /** What clients still owe for past visits. */
  owedCents: number;
  clients: number;
  pets: number;
  otherMembers: number;
}

/** The part of the API that is about the person's own access, in the app's own types. */
export interface AccessAPI {
  security(): Promise<Security>;
  sendIdentityCode(): Promise<void>;
  confirmIdentity(proof: { password: string } | { code: string }): Promise<void>;
  setPassword(password: string): Promise<Security>;
  /** The server shows a code once. If the answer is lost, make another. */
  createRecoveryCode(): Promise<{ code: string; at: Date }>;

  devices(): Promise<SignedInDevice[]>;
  signOutDevice(id: string): Promise<void>;
  /** Answers with how many sessions ended. */
  signOutOthers(): Promise<number>;

  sharedDevices(businessId: string): Promise<SharedDevice[]>;
  /** Sharing with the same id again is safe after a lost answer. This site's server keeps what opens the device. */
  shareThisDevice(businessId: string, id: string, name: string): Promise<void>;
  removeSharedDevice(businessId: string, id: string): Promise<void>;
  /** Whose PIN opens this device. */
  sharedPlace(): Promise<SharedPlace>;
  hasPin(businessId: string): Promise<boolean>;
  setPin(businessId: string, pin: string): Promise<void>;

  deletionPreview(): Promise<DeletionSalon[]>;
  closurePreview(businessId: string): Promise<ClosurePreview>;
  /** Answers with the day the salon's records are erased. */
  closeSalon(businessId: string, name: string, idempotencyKey: string): Promise<Date>;
  deleteAccount(idempotencyKey: string): Promise<void>;
}

type Schemas = components["schemas"];

const day = (instant: string | null | undefined): Date | undefined => (instant ? new Date(instant) : undefined);

const securityFrom = (wire: Schemas["AccountSecurity"]): Security => ({ hasPassword: wire.hasPassword, recoveryCodeAt: day(wire.recoveryCodeCreatedAt) });

/** "Chrome on Windows", from what the browser says about itself. */
export function browserName(agent: string): string {
  const browser = /Edg\//.test(agent) ? "Edge" : /OPR\//.test(agent) ? "Opera" : /Firefox|FxiOS/.test(agent) ? "Firefox" : /Chrome|CriOS/.test(agent) ? "Chrome" : /Safari/.test(agent) ? "Safari" : "Web";
  const system = /iPhone/.test(agent) ? "iPhone" : /iPad/.test(agent) ? "iPad" : /Android/.test(agent) ? "Android" : /Windows/.test(agent) ? "Windows" : /Mac OS X|Macintosh/.test(agent) ? "Mac" : /CrOS/.test(agent) ? "Chromebook" : /Linux/.test(agent) ? "Linux" : undefined;
  return system ? `${browser} on ${system}` : browser;
}

export const thisDevice = (): ThisDevice => ({ kind: "browser", name: browserName(typeof navigator === "undefined" ? "" : navigator.userAgent) });

export const liveAccess: AccessAPI = {
  async security() {
    return securityFrom((await call<Schemas["AccountSecurity"]>("GET", "/me/security")).body);
  },
  async sendIdentityCode() {
    await call("POST", "/me/identity-codes");
  },
  async confirmIdentity(proof) {
    await call("POST", "/me/identity", { body: proof });
  },
  async setPassword(password) {
    return securityFrom((await call<Schemas["AccountSecurity"]>("PUT", "/me/password", { body: { newPassword: password } })).body);
  },
  async createRecoveryCode() {
    const made = (await call<Schemas["RecoveryCodeCreated"]>("POST", "/me/recovery-code")).body;
    return { code: made.recoveryCode, at: new Date(made.createdAt) };
  },

  async devices() {
    const list = (await call<Schemas["SignedInDeviceList"]>("GET", "/me/devices")).body;
    return list.items.map((item) => ({
      id: item.id,
      kind: item.device.kind,
      name: item.device.name,
      signedInAt: new Date(item.signedInAt),
      lastUsedAt: new Date(item.lastUsedAt),
      staysUntil: day(item.trustedUntil),
      isCurrent: item.isCurrent,
      isShared: item.isShared,
    }));
  },
  async signOutDevice(id) {
    await call("DELETE", `/me/devices/${id}`);
  },
  async signOutOthers() {
    return (await call<Schemas["SignedOutDevices"]>("POST", "/me/devices/sign-out-others")).body.signedOut;
  },

  async sharedDevices(businessId) {
    const list = (await call<Schemas["SharedDeviceList"]>("GET", `/businesses/${businessId}/shared-devices`)).body;
    return list.items.map((item) => ({ id: item.id, name: item.name, authorizedBy: item.authorizedBy, authorizedAt: new Date(item.authorizedAt), lastUsedAt: day(item.lastUsedAt) }));
  },
  async shareThisDevice(businessId, id, name) {
    await call("POST", `/businesses/${businessId}/shared-devices`, { body: { id, name, device: thisDevice() } });
  },
  async removeSharedDevice(businessId, id) {
    await call("DELETE", `/businesses/${businessId}/shared-devices/${id}`);
  },
  async sharedPlace() {
    const wire = (await call<Schemas["SharedDeviceStaff"]>("GET", "/shared-device")).body;
    return {
      businessId: wire.businessId,
      businessName: wire.businessName,
      staff: wire.staff.map((person) => ({ memberId: person.memberId, name: person.name, hasPin: person.hasPin, lockedUntil: day(person.lockedUntil) })),
    };
  },
  async hasPin(businessId) {
    return (await call<Schemas["PinState"]>("GET", `/businesses/${businessId}/my-pin`)).body.hasPin;
  },
  async setPin(businessId, pin) {
    await call("PUT", `/businesses/${businessId}/my-pin`, { body: { pin } });
  },

  async deletionPreview() {
    const wire = (await call<Schemas["AccountDeletionPreview"]>("GET", "/me/deletion")).body;
    return wire.salons.map((salon) => ({
      businessId: salon.businessId,
      businessName: salon.businessName,
      isOwner: salon.isOwner,
      isOnlyOwner: salon.isOnlyOwner,
      otherMembers: salon.otherMembers,
      openAppointments: salon.openAppointments,
      nextDay: salon.nextServiceDate ?? undefined,
    }));
  },
  async closurePreview(businessId) {
    const wire = (await call<Schemas["SalonClosurePreview"]>("GET", `/businesses/${businessId}/closure`)).body;
    return { openAppointments: wire.openAppointments, nextDay: wire.nextServiceDate ?? undefined, owedCents: wire.balanceDueCents, clients: wire.clients, pets: wire.pets, otherMembers: wire.otherMembers };
  },
  async closeSalon(businessId, name, idempotencyKey) {
    const wire = (await call<Schemas["SalonClosed"]>("POST", `/businesses/${businessId}/closure`, { body: { businessName: name }, idempotencyKey })).body;
    return new Date(wire.erasedAfter);
  },
  async deleteAccount(idempotencyKey) {
    await call("POST", "/me/deletion", { idempotencyKey });
  },
};
