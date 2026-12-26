"use client";

import { type ReactNode, useEffect } from "react";
import type { SharedPlace, SignedInDevice } from "@/core/access";
import type { Membership, Person } from "@/core/account";
import { AccountModel, DevicesModel, PinModel, SharingModel } from "@/core/accountModel";
import { ChooserModel } from "@/core/chooserModel";
import { InvitationModel } from "@/core/invitationModel";
import { LeavingModel } from "@/core/leavingModel";
import type { AccessScript } from "@/core/scripted";
import type { Phase, Session } from "@/core/session";
import { ScriptedSetup } from "@/core/setupScripted";
import { SignInModel, type SignInStep } from "@/core/signInModel";
import { t } from "@/core/words";
import { Account, type AccountSheetName, Devices, MakePin, MyPin, Recovered, SharedDevices } from "@/ui/account";
import { Chooser } from "@/ui/chooser";
import { Goodbye, InvitationPage, NoSalon, OfferPassword, PasswordChanged, SignIn, Unreachable } from "@/ui/entry";
import { type Decision, DeleteAccount, LeaveSalon } from "@/ui/leaving";
import { Router } from "@/ui/router";
import { Shell } from "@/ui/shell";
import * as sample from "./sample";
import { working } from "./setup";
import { world } from "./stage";

/** Signing in, the account, shared devices and leaving, each in every state a person can meet. */

const email = "kiara@patitas.example";
const day = 24 * 60 * 60 * 1000;
const ago = (ms: number) => new Date(Date.now() - ms);

function made(person: Person = sample.person({ salons: [sample.owner] }), script: AccessScript = {}, phase?: Phase) {
  const all = world(person, phase, undefined, undefined, { setup: new ScriptedSetup(working) });
  Object.assign(all.account.script, script);
  return all;
}

/** Opens the ⋯ of one row, as a person would. */
function Press({ label, children }: { label: string; children: ReactNode }) {
  useEffect(() => {
    document.querySelector<HTMLButtonElement>(`.mark[aria-label*="${label}"]`)?.click();
  }, [label]);
  return children;
}

/** Somebody who had a PIN here lost their way in, and came back with a new password or the emergency code. */
function cameBack(arrival: "passwordChanged" | "recovered") {
  const person = sample.person({ salons: [sample.owner] });
  const names = { ...place, staff: [{ memberId: sample.owner.memberId, name: person.name, hasPin: true }] };
  const { session } = made(person, {}, { kind: "choosing", place: names });
  session.openSignIn(false);
  session.signedIn(person, arrival);
  return session;
}

const signIn = (start: ConstructorParameters<typeof SignInModel>[2]): ReactNode => {
  const { session } = made(sample.person(), {}, { kind: "signedOut" });
  return <SignIn session={session} model={new SignInModel(session, undefined, { email, ...start })} />;
};
const wrong = (step: SignInStep, kind: "wrongCode" | "tooManyTries", more = {}) => signIn({ step, problem: { kind }, failed: step === "code" ? "checkingCode" : "savingPassword", ...more });

const inSalon = (session: Session, as: Membership, page: ReactNode, path = "/more/account"): ReactNode => (
  <Shell session={session} salon={as} router={new Router(path)} memory={session.memory}>
    {page}
  </Shell>
);

const security = { hasPassword: true, recoveryCodeAt: ago(20 * day) };
const nothing = () => {};

function account(start: ConstructorParameters<typeof AccountModel>[1] = {}, opening?: AccountSheetName, pose?: Parameters<AccountModel["pose"]>[0], person?: Person): ReactNode {
  const { session } = made(person);
  const model = new AccountModel(session, { security, ...start });
  if (pose) model.pose(pose);
  return inSalon(session, sample.owner, <Account session={session} back={t("More")} onBack={nothing} go={nothing} model={model} opening={opening} />);
}

function identity(some: { way: "password" | "code"; isSent?: boolean; code?: string; password?: string; problem?: { kind: "wrongPassword" | "wrongCode" } }): ReactNode {
  const { session } = made();
  const model = new AccountModel(session, { security, password: "tres perros azules" });
  Object.assign(model.gate, { isOpen: true, hasPassword: true, ...some });
  return inSalon(session, sample.owner, <Account session={session} back={t("More")} onBack={nothing} go={nothing} model={model} opening="password" />);
}

const signedIn: SignedInDevice[] = [
  { id: "d-1", kind: "browser", name: "Chrome on Windows", signedInAt: ago(day), lastUsedAt: ago(0), isCurrent: true, isShared: false },
  { id: "d-2", kind: "iphone", name: "iPhone 17", signedInAt: ago(30 * day), lastUsedAt: ago(day), staysUntil: ago(-60 * day), isCurrent: false, isShared: false },
  { id: "d-3", kind: "ipad", name: "Front desk iPad", signedInAt: ago(day), lastUsedAt: ago(60_000), isCurrent: false, isShared: true },
  { id: "d-4", kind: "browser", name: "Safari on Mac", signedInAt: ago(40 * day), lastUsedAt: ago(26 * day), isCurrent: false, isShared: false },
];

function devices(start: ConstructorParameters<typeof DevicesModel>[1] = {}, pose?: Parameters<DevicesModel["pose"]>[0]): ReactNode {
  const { session } = made();
  const model = new DevicesModel(session, { devices: signedIn, ...start });
  if (pose) model.pose(pose);
  return inSalon(session, sample.owner, <Devices session={session} back={t("Account")} onBack={nothing} model={model} />);
}

const place: SharedPlace = {
  businessId: sample.owner.businessId,
  businessName: sample.owner.businessName,
  staff: [
    { memberId: "m-1", name: "Kiara Vega", hasPin: true },
    { memberId: "m-2", name: "Sonia Rosario", hasPin: true, lockedUntil: ago(-12 * 60_000) },
    { memberId: "m-3", name: "Andrés Colón", hasPin: false },
    { memberId: "m-4", name: "Luz María Santiago-Fernández", hasPin: true },
  ],
};

function chooser(start?: ConstructorParameters<typeof ChooserModel>[3]): ReactNode {
  const { session } = made(sample.person(), { sharedPlace: place }, { kind: "choosing", place });
  return <Chooser session={session} place={place} model={new ChooserModel(session, place, undefined, start)} />;
}

const shared = [
  { id: "sd-1", name: "Front desk", authorizedBy: "Kiara Vega", authorizedAt: ago(40 * day), lastUsedAt: ago(60_000) },
  { id: "sd-2", name: "Bathing room iPad", authorizedBy: "Kiara Vega", authorizedAt: ago(9 * day) },
];

function sharing(some: { devices?: typeof shared; hasPin?: boolean; opening?: boolean; name?: string; pin?: string } = {}): ReactNode {
  const { session } = made();
  const model = new SharingModel(session, sample.owner, { devices: some.devices ?? shared, name: some.name ?? "" }, new PinModel(session, sample.owner.businessId, { hasPin: some.hasPin ?? true, pin: some.pin ?? "" }));
  return inSalon(session, sample.owner, <SharedDevices session={session} salon={sample.owner} back={t("More")} onBack={nothing} model={model} opening={some.opening} />);
}

const staffPerson = (as: Membership) => sample.person({ salons: [as], session: { id: "staff-session", isStaff: true, businessId: as.businessId } });

const only = { businessId: sample.owner.businessId, businessName: sample.owner.businessName, isOwner: true, isOnlyOwner: true, otherMembers: 3, openAppointments: 4, nextDay: "2026-12-28" };
const other = { ...only, businessId: "b-2", businessName: "Peluquería Canina Luna", isOwner: false, isOnlyOwner: false, openAppointments: 0, nextDay: undefined };
const closure = { openAppointments: 12, nextDay: "2026-12-28", owedCents: 14_550, clients: 86, pets: 112, otherMembers: 3 };

function leaving(start: ConstructorParameters<typeof LeavingModel>[2], view: { isLast?: boolean; opening?: Decision; leaves?: boolean } = {}, pose?: Parameters<LeavingModel["pose"]>[0]): ReactNode {
  const { session } = made(sample.person({ salons: [sample.owner] }));
  const model = new LeavingModel(session, undefined, start);
  if (pose) model.pose(pose);
  return inSalon(
    session,
    sample.owner,
    view.leaves ? (
      <LeaveSalon session={session} businessId={sample.owner.businessId} back={t("Account")} onBack={nothing} model={model} opening={view.opening} />
    ) : (
      <DeleteAccount session={session} back={t("Account")} onBack={nothing} onLast={nothing} isLast={view.isLast ?? false} model={model} opening={view.opening} />
    ),
  );
}
const team = () => working.members.filter((member) => member.status === "active").slice(1);

export const accountScenes: Record<string, () => ReactNode> = {
  accountWrongPassword: () => signIn({ problem: { kind: "wrongPassword" }, failed: "checkingPassword" }),
  accountNoEmail: () => signIn({ email: "", problem: { kind: "emailMissing" } }),
  accountSigningIn: () => signIn({ password: "tres perros azules", work: "checkingPassword" }),
  accountTooManyTries: () => wrong("code", "tooManyTries"),
  accountForgot: () => signIn({ step: "forgot" }),
  accountNewPassword: () => signIn({ step: "newPassword", code: "4827" }),
  accountNewPasswordWrongCode: () => wrong("newPassword", "wrongCode", { newPassword: "tres perros azules" }),
  accountNewPasswordEasy: () => signIn({ step: "newPassword", code: "48271936", newPassword: "password123", problem: { kind: "tooCommon" }, failed: "savingPassword" }),
  accountRecovery: () => signIn({ step: "recovery" }),
  accountSignedOutOffline: () => {
    const { session } = made(sample.person(), {}, { kind: "signedOut" });
    session.note = "notTold";
    return <SignIn session={session} />;
  },
  accountNoLongerShared: () => {
    const { session } = made(sample.person(), {}, { kind: "signedOut" });
    session.note = "notShared";
    return <SignIn session={session} />;
  },
  accountPasswordChanged: () => <PasswordChanged session={made().session} />,
  accountRecovered: () => {
    const { session } = made();
    return <Recovered session={session} model={new AccountModel(session, { security: { hasPassword: false } })} />;
  },
  accountPasswordChangedPin: () => <PasswordChanged session={cameBack("passwordChanged")} />,
  accountRecoveredPin: () => {
    const session = cameBack("recovered");
    return <Recovered session={session} model={new AccountModel(session, { security: { hasPassword: false } })} />;
  },
  accountOffer: () => <OfferPassword session={made().session} />,
  accountOfferWithCode: () => <OfferPassword session={made(undefined, { recoveryCode: "x", recoveryCodeAt: security.recoveryCodeAt }).session} />,
  accountJoiningSlowly: () => {
    const { session } = made(sample.person({ invitations: [sample.invitation] }));
    return <InvitationPage session={session} invitation={sample.invitation} model={new InvitationModel(session, { work: "joining", isSlow: true })} />;
  },

  account: () => account(),
  accountNew: () => account({ security: { hasPassword: false } }),
  accountTwoSalons: () => <Press label="Luna">{account({}, undefined, undefined, sample.person({ salons: sample.twoSalons }))}</Press>,
  accountClosedSalon: () => account({}, undefined, undefined, sample.person({ salons: [sample.owner], closedSalons: [{ businessId: "b-7", businessName: "Salón Viejo", erasedAfter: ago(-20 * day) }] })),
  accountName: () => account({}, "name"),
  accountEmail: () => account({ email: "kiara.vega@patitas.example" }, "email"),
  accountEmailCode: () => account({ email: "kiara.vega@patitas.example", isCodeSent: true }, "email", { trouble: { work: "changingEmail", failure: { kind: "wrongCode" } } }),
  accountEmailTaken: () => account({ email: "sonia@patitas.example", isCodeSent: true, code: "48271936" }, "email", { trouble: { work: "changingEmail", failure: { kind: "account", reason: "emailTaken" } } }),
  accountPassword: () => account({ password: "tres perros azules" }, "password"),
  accountPasswordUnsure: () => account({ password: "tres perros azules" }, "password", { trouble: { work: "savingPassword", failure: { kind: "noAnswer" } } }),
  accountPasswordSaved: () => account({}, "password", { saved: "savingPassword" }),
  accountPasswordFirst: () => account({ security: { hasPassword: false, recoveryCodeAt: security.recoveryCodeAt } }, "password"),
  accountNewCode: () => account({ security: { hasPassword: true } }, "newCode"),
  accountCodeMake: () => account({ security: { hasPassword: true } }, "code"),
  accountCodeShown: () => account({ recoveryCode: "K7QM2-9XTRB-4HWDN-P6VCA" }, "code"),
  accountConfirmPassword: () => identity({ way: "password", problem: { kind: "wrongPassword" } }),
  accountConfirmCode: () => identity({ way: "code", isSent: true, code: "4827" }),
  accountConfirmSend: () => identity({ way: "code" }),

  accountDevices: () => devices(),
  accountDevicesMenu: () => <Press label="iPhone 17">{devices()}</Press>,
  accountDevicesEnded: () => devices({ devices: signedIn.slice(0, 1), ended: 3 }, { saved: "endingOthers" }),
  accountDevicesUnsure: () => devices({}, { trouble: { work: "endingOthers", failure: { kind: "noAnswer" } } }),
  accountDevicesNoAnswer: () => devices({ devices: undefined, failure: { kind: "noAnswer" } }),

  accountMoreStaff: () => {
    const { session } = made(staffPerson(sample.frontDesk));
    session.memory.write("device.shared", "yes");
    return inSalon(session, sample.frontDesk, undefined, "/more");
  },
  accountByPin: () => {
    const { session } = made(staffPerson(sample.owner));
    session.memory.write("device.shared", "yes");
    return inSalon(session, sample.owner, undefined, "/more/account");
  },
  accountPin: () => {
    const { session } = made();
    return inSalon(session, sample.owner, <MyPin session={session} salon={sample.owner} back={t("More")} onBack={nothing} model={new PinModel(session, "b", { hasPin: false, pin: "1234" })} />);
  },
  accountShared: () => sharing(),
  accountSharedNone: () => sharing({ devices: [] }),
  accountShare: () => sharing({ opening: true, name: "Front desk", hasPin: false, pin: "48" }),
  accountChooser: () => chooser(),
  accountEnterPin: () => chooser({ chosen: place.staff[0], pin: "48" }),
  accountWrongPin: () => chooser({ chosen: place.staff[0], problem: { kind: "wrongPin" } }),
  accountLockedPin: () => chooser({ chosen: place.staff[1], problem: { kind: "locked", until: ago(-12 * 60_000) } }),
  accountNoPin: () => chooser({ chosen: place.staff[2] }),
  accountMakePin: () => {
    const { session } = made();
    return <MakePin session={session} salon={sample.owner} model={new PinModel(session, "b", { pin: "4827" })} />;
  },
  accountSharedOffline: () => <Unreachable session={made().session} failure={{ kind: "offline" }} isLeaving />,

  accountLeave: () => leaving({ salons: [{ ...only, isOnlyOwner: false }] }, { leaves: true }),
  accountLeaveOnlyOwner: () => leaving({ salons: [only] }, { leaves: true }),
  accountDelete: () => leaving({ salons: [only, other] }),
  accountHandOver: () => leaving({ salons: [only], people: team(), personId: team()[0]?.id }, { opening: { kind: "handOver", salon: only } }),
  accountClose: () => leaving({ salons: [only], closure, typedName: "Salón" }, { opening: { kind: "close", salon: only } }),
  accountCloseRefused: () => leaving({ salons: [only], closure, typedName: only.businessName }, { opening: { kind: "close", salon: only } }, { trouble: { work: "closing", failure: { kind: "conflict" } } }),
  accountDeleteLast: () => leaving({ salons: [other] }, { isLast: true }),
  accountDeleteUnsure: () => leaving({ salons: [other] }, { isLast: true }, { trouble: { work: "deleting", failure: { kind: "noAnswer" } } }),
  accountGoodbye: () => <Goodbye session={made().session} />,
  accountNoSalonClosed: () => <NoSalon session={made(sample.person({ closedSalons: [{ businessId: "b-7", businessName: "Salón Patitas", erasedAfter: ago(-29 * day) }] })).session} onAccount={nothing} />,
};
