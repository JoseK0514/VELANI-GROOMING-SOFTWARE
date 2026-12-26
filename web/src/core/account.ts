import type { components } from "@/api/schema";
import { type AccessAPI, liveAccess, thisDevice } from "./access";
import { call } from "./http";
import type { Language } from "./words";

/** What a person may do in a salon. One person can hold several roles. */
export interface Roles {
  owner: boolean;
  frontDesk: boolean;
  groomer: boolean;
}

export interface Membership {
  businessId: string;
  businessName: string;
  memberId: string;
  roles: Roles;
}

export interface Invitation {
  businessId: string;
  /** The name the salon gave itself. Anyone can choose any name, so the app shows who sent the invitation beside it. */
  businessName: string;
  roles: Roles;
  inviterName: string;
  inviterEmail: string;
  invitedAt: Date;
}

/** A salon the person closed and can still open again. */
export interface ClosedSalon {
  businessId: string;
  businessName: string;
  /** After this its records are erased. */
  erasedAfter: Date;
}

/** How the person got in here. */
export interface OpenSession {
  id: string;
  /** Opened with a PIN on a device the salon shares. It works in that salon alone and cannot reach the person's account. */
  isStaff: boolean;
  /** The only salon a staff session works in. */
  businessId?: string;
}

/** The signed-in person, as the server describes them. */
export interface Person {
  id: string;
  email: string;
  /** Empty until the person sets it or accepts an invitation. */
  name: string;
  language: Language;
  /** The server raises this on every change and refuses an edit made from an older one. */
  version: number;
  /** Salons the person works in now. */
  salons: Membership[];
  /** Salons that invited this email and wait for an answer. */
  invitations: Invitation[];
  closedSalons: ClosedSalon[];
  session: OpenSession;
}

/** A salon about to be created. The app chooses the ids, so sending the same draft twice cannot create two salons. */
export interface SalonDraft {
  id: string;
  memberId: string;
  locationId: string;
  idempotencyKey: string;
  name: string;
  language: Language;
  timeZone: string;
  /** How many pets the salon can hold at once. */
  places: number;
}

/** The account operations of the API, in the app's own types. The live version calls the server; tests and scenes pass their own. */
export interface AccountAPI extends AccessAPI {
  sendCode(email: string, language: Language): Promise<void>;
  /** The session itself stays in a cookie the page cannot read. `stay` keeps it on this computer, for 90 days at most. */
  signIn(email: string, code: string, stay: boolean): Promise<Person>;
  signInWithPassword(email: string, password: string, stay: boolean): Promise<Person>;
  /** A code for choosing a new password. The answer never says whether the email has an account. */
  sendPasswordCode(email: string, language: Language): Promise<void>;
  /** Signs in too, and ends the person's sessions everywhere else. */
  resetPassword(email: string, code: string, password: string, stay: boolean): Promise<Person>;
  /** Ends the person's sessions everywhere else. The code works once. */
  signInWithRecoveryCode(email: string, recoveryCode: string, stay: boolean): Promise<Person>;
  /** Opens the salon a shared device belongs to. */
  signInWithPin(memberId: string, pin: string): Promise<Person>;
  me(): Promise<Person>;
  setName(name: string, version: number, idempotencyKey: string): Promise<Person>;
  accept(businessId: string): Promise<Person>;
  decline(businessId: string): Promise<Person>;
  createSalon(draft: SalonDraft): Promise<void>;
  sendEmailCode(email: string): Promise<void>;
  changeEmail(email: string, code: string): Promise<Person>;
  leaveSalon(businessId: string): Promise<Person>;
  reopenSalon(businessId: string): Promise<Person>;
  signOut(): Promise<void>;
  /** Ends only the sessions of whoever left this browser and the server was not told about. Whoever is signed in stays. */
  endLeft(): Promise<void>;
}

type Me = components["schemas"]["Me"];

export function personFrom(me: Me): Person {
  return {
    id: me.id,
    // Null only in a staff session, whose pages never show it.
    email: me.email ?? "",
    name: me.name,
    language: me.language,
    version: me.version,
    salons: me.memberships
      .filter((membership) => membership.status === "active")
      .map((membership) => ({
        businessId: membership.businessId,
        businessName: membership.businessName,
        memberId: membership.memberId,
        roles: { owner: membership.isOwner, frontDesk: membership.isFrontDesk, groomer: membership.isGroomer },
      })),
    invitations: me.invitations.map((invitation) => ({
      businessId: invitation.businessId,
      businessName: invitation.businessName,
      roles: { owner: invitation.isOwner, frontDesk: invitation.isFrontDesk, groomer: invitation.isGroomer },
      inviterName: invitation.invitedBy.name,
      inviterEmail: invitation.invitedBy.email,
      invitedAt: new Date(invitation.invitedAt),
    })),
    closedSalons: me.closedSalons.map((salon) => ({ businessId: salon.businessId, businessName: salon.businessName, erasedAfter: new Date(salon.erasedAfter) })),
    session: { id: me.session.id, isStaff: me.session.kind === "staff", businessId: me.session.businessId ?? undefined },
  };
}

/** This site's server keeps the token and answers with the person alone. */
const enter = async (path: string, body: object): Promise<Person> => personFrom((await call<{ me: Me }>("POST", path, { body })).body.me);

export const liveAccount: AccountAPI = {
  ...liveAccess,
  async sendCode(email, language) {
    await call("POST", "/auth/codes", { body: { email, language } });
  },
  signIn: (email, code, stay) => enter("/auth/sessions", { email, code, stay, device: thisDevice() }),
  signInWithPassword: (email, password, stay) => enter("/auth/password-sessions", { email, password, stay, device: thisDevice() }),
  async sendPasswordCode(email, language) {
    await call("POST", "/auth/password-codes", { body: { email, language } });
  },
  resetPassword: (email, code, newPassword, stay) => enter("/auth/password-resets", { email, code, newPassword, stay, device: thisDevice() }),
  signInWithRecoveryCode: (email, recoveryCode, stay) => enter("/auth/recovery-sessions", { email, recoveryCode, stay, device: thisDevice() }),
  signInWithPin: (memberId, pin) => enter("/shared-device/sessions", { memberId, pin }),
  async me() {
    return personFrom((await call<Me>("GET", "/me")).body);
  },
  async setName(name, version, idempotencyKey) {
    return personFrom((await call<Me>("PATCH", "/me", { body: { version, name }, idempotencyKey })).body);
  },
  async accept(businessId) {
    return personFrom((await call<Me>("POST", `/me/invitations/${businessId}/accept`)).body);
  },
  async decline(businessId) {
    return personFrom((await call<Me>("POST", `/me/invitations/${businessId}/decline`)).body);
  },
  async createSalon(draft) {
    await call("POST", "/businesses", {
      idempotencyKey: draft.idempotencyKey,
      body: {
        id: draft.id,
        name: draft.name,
        language: draft.language,
        memberId: draft.memberId,
        location: { id: draft.locationId, name: draft.name, timeZone: draft.timeZone, holdingPlaces: draft.places },
      },
    });
  },
  async sendEmailCode(email) {
    await call("POST", "/me/email-codes", { body: { email } });
  },
  async changeEmail(email, code) {
    return personFrom((await call<Me>("PUT", "/me/email", { body: { email, code } })).body);
  },
  async leaveSalon(businessId) {
    return personFrom((await call<Me>("POST", `/me/memberships/${businessId}/leave`)).body);
  },
  async reopenSalon(businessId) {
    return personFrom((await call<Me>("POST", `/me/closed-salons/${businessId}/reopen`)).body);
  },
  async signOut() {
    await call("DELETE", "/auth/sessions/current");
  },
  async endLeft() {
    await call("DELETE", "/auth/sessions/leaving");
  },
};
