import type { components } from "@/api/schema";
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
export interface AccountAPI {
  sendCode(email: string, language: Language): Promise<void>;
  /** The session itself stays in a cookie the page cannot read. */
  signIn(email: string, code: string): Promise<Person>;
  me(): Promise<Person>;
  setName(name: string, version: number, idempotencyKey: string): Promise<Person>;
  accept(businessId: string): Promise<Person>;
  decline(businessId: string): Promise<Person>;
  createSalon(draft: SalonDraft): Promise<void>;
  signOut(): Promise<void>;
}

type Me = components["schemas"]["Me"];

export function personFrom(me: Me): Person {
  return {
    id: me.id,
    email: me.email,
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
  };
}

export const liveAccount: AccountAPI = {
  async sendCode(email, language) {
    await call("POST", "/auth/codes", { body: { email, language } });
  },
  async signIn(email, code) {
    // This site's server keeps the token and answers with the person alone.
    const answer = await call<{ me: Me }>("POST", "/auth/sessions", { body: { email, code } });
    return personFrom(answer.body.me);
  },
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
  async signOut() {
    await call("DELETE", "/auth/sessions/current");
  },
};
