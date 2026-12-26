import { beforeEach, describe, expect, test, vi } from "vitest";
import type { SharedPlace, SignedInDevice } from "@/core/access";
import { browserName } from "@/core/access";
import { AccountModel, DevicesModel, isEasyPin, PinModel, SharingModel } from "@/core/accountModel";
import { accountNotice, calendarDay, endedNotice, lastUsed, namedVisits } from "@/core/accountWords";
import { ChooserModel } from "@/core/chooserModel";
import { failureFrom } from "@/core/http";
import { InvitationModel } from "@/core/invitationModel";
import { LeavingModel } from "@/core/leavingModel";
import { PlainMemory } from "@/core/memory";
import { facesOf } from "@/core/petFaces";
import { type AccessScript, ScriptedAccount, ScriptedSalon } from "@/core/scripted";
import { idleSeconds, Session } from "@/core/session";
import type { SetupBook } from "@/core/setup";
import { setupOf } from "@/core/setupModel";
import { ScriptedSetup } from "@/core/setupScripted";
import { SignInModel } from "@/core/signInModel";
import { refusalText } from "@/core/stepWords";
import { unfinishedKey } from "@/core/unfinished";
import { setLanguage } from "@/core/words";
import { Router } from "@/ui/router";
import * as fx from "./fixtures";

beforeEach(() => setLanguage("en"));

const settled = async () => {
  for (let turn = 0; turn < 30; turn += 1) await Promise.resolve();
};

const place: SharedPlace = {
  businessId: "b-1",
  businessName: "Salón Patitas",
  staff: [
    { memberId: "m-1", name: "Kiara Vega", hasPin: true },
    { memberId: "m-2", name: "Sonia Rosario", hasPin: false },
  ],
};
const sonia = () => fx.person({ id: "p-2", name: "Sonia Rosario", email: "sonia@patitas.example", salons: [{ ...fx.salon, memberId: "m-2" }], session: { id: "s-2", isStaff: true, businessId: "b-1" } });

function open(person = fx.person({ salons: [fx.salon] }), script: AccessScript = {}, isShared = false) {
  const account = new ScriptedAccount(person, script);
  const memory = new PlainMemory();
  if (isShared) memory.write("device.shared", "yes");
  const clock = new fx.TestClock(fx.morning);
  const session = new Session(account, new ScriptedSalon(), memory, { kind: "signedIn", person }, undefined, clock.read);
  if (isShared) session.touched();
  return { account, memory, clock, session };
}

function signedOut(script: AccessScript = {}, person = fx.person({ salons: [fx.salon] })) {
  const account = new ScriptedAccount(person, script);
  const { session, memory } = fx.session(account, new ScriptedSalon(), false);
  return { account, session, memory, model: new SignInModel(session, "es") };
}

describe("Ways in", () => {
  test("The email and the password sign in", async () => {
    const { account, session, model } = signedOut({ password: "tres perros azules" });
    model.typeEmail(" kiara@patitas.example ");
    expect(model.canUsePassword).toBe(false);
    model.type("password", "tres perros azules");
    model.setStays(true);
    await model.signInWithPassword();
    expect(session.place?.kind).toBe("salon");
    expect(account.given).toContainEqual({ call: "signInWithPassword", with: ["kiara@patitas.example", "tres perros azules", true] });
    expect(model.password).toBe("");
  });

  test("On this computer nobody stays signed in unless they ask for it", async () => {
    const { account, model } = signedOut({ password: "tres perros azules" });
    model.typeEmail("kiara@patitas.example");
    model.type("password", "tres perros azules");
    await model.signInWithPassword();
    expect(account.given.at(-1)?.with[2]).toBe(false);
  });

  test("A wrong password empties its field, keeps the email and never says which of the two was wrong", async () => {
    const { session, model } = signedOut({ password: "tres perros azules" });
    model.typeEmail("kiara@patitas.example");
    model.type("password", "otra cosa");
    await model.signInWithPassword();
    expect(model.password).toBe("");
    expect(model.email).toBe("kiara@patitas.example");
    expect(model.problem).toEqual({ kind: "wrongPassword" });
    expect(model.cleared).toBe(1);
    expect(session.phase.kind).toBe("signedOut");
  });

  test("Asking for a code without an email says to write it, and sends nothing", async () => {
    const { account, model } = signedOut();
    await model.sendCode();
    expect(model.problem).toEqual({ kind: "emailMissing" });
    model.typeEmail("kiara");
    await model.sendCode();
    expect(model.problem).toEqual({ kind: "emailRefused" });
    expect(account.calls).toEqual([]);
  });

  test("Somebody who only uses codes is one press from the code page", async () => {
    const { model } = signedOut();
    model.typeEmail("kiara@patitas.example");
    await model.sendCode();
    expect(model.step).toBe("code");
  });

  test("A code pasted with spaces or words around it is taken", () => {
    const { model } = signedOut();
    model.typeCode("Su código: 4827 1936");
    expect(model.code).toBe("48271936");
  });

  test("Forgetting the password: a code, a new password, and signed in", async () => {
    const { account, session, model } = signedOut();
    model.typeEmail("kiara@patitas.example");
    model.turnTo("forgot");
    expect(model.email).toBe("kiara@patitas.example");
    await model.sendCode();
    expect(account.calls).toEqual(["sendPasswordCode"]);
    expect(model.step).toBe("newPassword");
    model.typeCode("48271936");
    model.type("newPassword", "corta");
    expect(model.canSaveNewPassword).toBe(false);
    model.type("newPassword", "tres perros azules");
    await model.saveNewPassword();
    expect(session.place).toEqual({ kind: "arrival", arrival: "passwordChanged" });
    session.arrived();
    expect(session.place?.kind).toBe("salon");
  });

  test("A password that is easy to guess keeps the code, because the server did not use it up", async () => {
    const { account, model } = signedOut();
    account.fail("resetPassword", { kind: "account", reason: "tooCommon" });
    Object.assign(model, { step: "newPassword", email: "kiara@patitas.example" });
    model.typeCode("48271936");
    model.type("newPassword", "password123");
    await model.saveNewPassword();
    expect(model.problem).toEqual({ kind: "tooCommon" });
    expect(model.code).toBe("48271936");
  });

  test("When the answer to a new password was lost, trying again signs in with it instead of using the code twice", async () => {
    const { account, session, model } = signedOut();
    account.loseAnswer("resetPassword");
    Object.assign(model, { step: "newPassword", email: "kiara@patitas.example" });
    model.typeCode("48271936");
    model.type("newPassword", "tres perros azules");
    await model.saveNewPassword();
    expect(model.problem).toEqual({ kind: "noAnswer" });
    await model.saveNewPassword();
    expect(account.calls).toEqual(["resetPassword", "signInWithPassword"]);
    expect(session.person).toBeDefined();
  });

  test("The emergency code is taken with or without its dashes, and leads to making new ways in", async () => {
    const { session, model } = signedOut();
    model.typeEmail("kiara@patitas.example");
    model.turnTo("recovery");
    model.type("recoveryCode", "k7qm2 9xtrb 4hwdn p6vc");
    expect(model.canUseRecovery).toBe(false);
    model.type("recoveryCode", "k7qm2 9xtrb 4hwdn p6vca");
    await model.useRecoveryCode();
    expect(session.place).toEqual({ kind: "arrival", arrival: "recovered" });
  });
});

describe("The one offer of a password", () => {
  const byCode = async (script: AccessScript, person = fx.person({ salons: [fx.salon] }), memory?: PlainMemory) => {
    const made = signedOut(script, person);
    if (memory) Object.assign(made.session, { memory });
    made.model.typeEmail("kiara@patitas.example");
    await made.model.sendCode();
    made.model.typeCode("48271936");
    await made.model.signIn();
    return made;
  };

  test("It comes after signing in with a code, and not again on this device", async () => {
    const { session, memory } = await byCode({});
    expect(session.place).toEqual({ kind: "arrival", arrival: "offerPassword" });
    session.arrived();
    expect(session.place?.kind).toBe("salon");
    expect((await byCode({}, undefined, memory)).session.place?.kind).toBe("salon");
  });

  test("Nobody who has a password is asked", async () => {
    expect((await byCode({ password: "tres perros azules" })).session.place?.kind).toBe("salon");
  });

  test("Nobody is asked when the server does not say whether they have one", async () => {
    const made = signedOut();
    made.account.fail("security", { kind: "noAnswer" });
    made.model.typeEmail("kiara@patitas.example");
    await made.model.sendCode();
    made.model.typeCode("48271936");
    await made.model.signIn();
    expect(made.session.place?.kind).toBe("salon");
  });

  test("Somebody new joins a salon first and is asked then", async () => {
    const { session, account } = await byCode({}, fx.person({ invitations: [fx.invitation] }));
    expect(session.place?.kind).toBe("invitation");
    await new InvitationModel(session).accept(fx.invitation);
    expect(account.person.salons).toHaveLength(1);
    expect(session.place).toEqual({ kind: "arrival", arrival: "offerPassword" });
  });
});

describe("Confirming it is you", () => {
  test("A sensitive change asks, and then carries on with what was typed", async () => {
    const { account, session } = open(undefined, { password: "la de antes ya" });
    account.asksIdentity = true;
    const model = new AccountModel(session);
    model.type("password", "tres perros azules");
    const saving = model.savePassword();
    await settled();
    expect(model.gate.isOpen).toBe(true);
    expect(model.working).toBeUndefined();
    model.gate.typePassword("no es esta");
    await model.gate.act();
    expect(model.gate.problem).toEqual({ kind: "wrongPassword" });
    expect(model.gate.password).toBe("");
    model.gate.typePassword("la de antes ya");
    await model.gate.act();
    expect(await saving).toBe(true);
    expect(account.script.password).toBe("tres perros azules");
    expect(model.saved).toBe("savingPassword");
  });

  test("Somebody without a password gets a code", async () => {
    const { account, session } = open();
    account.asksIdentity = true;
    const model = new AccountModel(session);
    const making = model.makeRecoveryCode();
    await settled();
    expect(model.gate.way).toBe("code");
    await model.gate.act();
    expect(account.calls).toContain("sendIdentityCode");
    model.gate.typeCode("48271936");
    await model.gate.act();
    expect(await making).toBe(true);
    expect(model.recoveryCode).toBe("K7QM2-9XTRB-4HWDN-P6VCA");
  });

  test("Closing the question changes nothing, and nothing is called a failure", async () => {
    const { account, session } = open();
    account.asksIdentity = true;
    const model = new AccountModel(session);
    model.type("password", "tres perros azules");
    const saving = model.savePassword();
    await settled();
    model.gate.cancel();
    expect(await saving).toBe(false);
    expect(model.trouble).toBeUndefined();
    expect(model.password).toBe("tres perros azules");
    expect(account.script.password).toBeUndefined();
  });
});

describe("The account", () => {
  test("The emergency code leaves memory when its dialog closes", async () => {
    const { session } = open();
    const model = new AccountModel(session);
    await model.makeRecoveryCode();
    model.reset();
    expect(model.recoveryCode).toBeUndefined();
    expect(model.security?.recoveryCodeAt).toBeDefined();
  });

  test("The email changes with a code sent to the new address", async () => {
    const { account, session } = open();
    const model = new AccountModel(session);
    model.type("email", "KIARA@patitas.example");
    expect(model.canSendEmailCode).toBe(false);
    model.type("email", "kiara.vega@patitas.example");
    await model.sendEmailCode();
    expect(model.isCodeSent).toBe(true);
    account.fail("changeEmail", { kind: "wrongCode" });
    model.typeCode("11111111");
    await model.changeEmail();
    expect(model.code).toBe("");
    expect(session.person?.email).toBe("kiara@patitas.example");
    account.succeed("changeEmail");
    model.typeCode("48271936");
    expect(await model.changeEmail()).toBe(true);
    expect(session.person?.email).toBe("kiara.vega@patitas.example");
  });

  test("When the answer to a new email was lost, trying again asks the server first", async () => {
    const { account, session } = open();
    const model = new AccountModel(session);
    model.type("email", "kiara.vega@patitas.example");
    await model.sendEmailCode();
    model.typeCode("48271936");
    account.loseAnswer("changeEmail");
    await model.changeEmail();
    expect(accountNotice(model.trouble!).head).toBe("Not confirmed.");
    expect(await model.changeEmail()).toBe(true);
    expect(account.calls.filter((call) => call === "changeEmail")).toHaveLength(1);
  });

  test("The name sent twice after a lost answer is one try", async () => {
    const { account, session } = open();
    const model = new AccountModel(session);
    model.type("name", "Kiara V.");
    account.fail("setName", { kind: "noAnswer" });
    await model.saveName();
    await model.saveName();
    const keys = account.given.filter((one) => one.call === "setName").map((one) => one.with[2]);
    expect(keys).toHaveLength(2);
    expect(new Set(keys).size).toBe(1);
  });
});

describe("Where the person is signed in", () => {
  const device = (id: string, some: Partial<SignedInDevice> = {}): SignedInDevice => ({ id, kind: "browser", name: id, signedInAt: fx.morning, lastUsedAt: fx.morning, isCurrent: false, isShared: false, ...some });
  const script = () => ({ devices: [device("here", { isCurrent: true }), device("phone"), device("desk", { isShared: true })] });

  test("Signing out everywhere else shows the server's own number", async () => {
    const { session } = open(undefined, script());
    const model = new DevicesModel(session);
    await model.load();
    expect(model.others).toHaveLength(2);
    await model.signOutOthers();
    expect(model.ended).toBe(2);
    expect(endedNotice(2).detail).toBe("2 sessions ended.");
    expect(endedNotice(1).detail).toBe("1 session ended.");
    expect(model.devices?.map((one) => one.id)).toEqual(["here"]);
  });

  test("A lost answer claims nothing, and reading the list again says how it stands", async () => {
    const { account, session } = open(undefined, script());
    const model = new DevicesModel(session);
    await model.load();
    account.loseAnswer("signOutOthers");
    await model.signOutOthers();
    expect(model.ended).toBeUndefined();
    expect(accountNotice(model.trouble!)).toEqual({ head: "Not confirmed.", detail: "The server did not answer. Check the list to see who is still signed in." });
    expect(model.devices).toHaveLength(3);
    await model.load();
    expect(model.trouble).toBeUndefined();
    expect(model.devices).toHaveLength(1);
  });

  test("Ending one leaves the others", async () => {
    const { session } = open(undefined, script());
    const model = new DevicesModel(session);
    await model.load();
    await model.signOut("phone");
    expect(model.devices?.map((one) => one.id)).toEqual(["here", "desk"]);
  });

  test.each([
    [30, "Used a short while ago"],
    [5 * 60, "Used today"],
    [24 * 60, "Used yesterday"],
    [10 * 24 * 60, "Last used on December 14"],
    [400 * 24 * 60, "Last used on November 19, 2025"],
  ])("Last used, %i minutes ago", (minutes, words) => {
    const evening = fx.after(9 * 60);
    expect(lastUsed(new Date(evening.getTime() - minutes * 60_000), evening, "America/Puerto_Rico")).toBe(words);
  });

  test.each([
    ["Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0 Safari/537.36", "Chrome on Windows"],
    ["Mozilla/5.0 (Windows NT 10.0) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0 Safari/537.36 Edg/140.0", "Edge on Windows"],
    ["Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/19.0 Safari/605.1.15", "Safari on Mac"],
    ["Mozilla/5.0 (iPhone; CPU iPhone OS 19_0 like Mac OS X) AppleWebKit/605.1.15 CriOS/140.0 Mobile Safari/604.1", "Chrome on iPhone"],
    ["", "Web"],
  ])("The browser gives itself a name a person knows: %#", (agent, name) => {
    expect(browserName(agent)).toBe(name);
  });
});

describe("Signing out", () => {
  test("Without a connection the page says the server does not know, and tells it later", async () => {
    const { account, memory, session } = open();
    account.fail("signOut", { kind: "offline" });
    await session.signOut();
    expect(session.phase).toEqual({ kind: "signedOut" });
    expect(session.note).toBe("notTold");
    account.succeed("signOut");
    await session.settleLeaving();
    expect(session.note).toBeUndefined();
    expect(memory.read("device.leaving")).toBeUndefined();
  });

  test("The next person signs in before the server was told: they stay, and the last one is still ended", async () => {
    const { account, memory, session } = open();
    account.fail("signOut", { kind: "unexpected", status: 503 });
    account.fail("endLeft", { kind: "unexpected", status: 503 });
    await session.signOut();
    expect(session.note).toBe("notTold");
    await session.beforeSigningIn();
    session.signedIn(fx.person({ id: "p-3", name: "Ana Cruz", email: "ana@patitas.example", salons: [fx.salon] }));
    await settled();
    // The server still does not know, so it is not forgotten, and nothing here is said about it.
    expect(memory.read("device.leaving")).toBeDefined();
    const again = new Session(account, new ScriptedSalon(), memory);
    const before = account.calls.filter((call) => call === "signOut").length;
    await again.start();
    expect(again.phase.kind).toBe("signedIn");
    account.succeed("endLeft");
    await again.settleLeaving();
    expect(memory.read("device.leaving")).toBeUndefined();
    expect(again.phase.kind).toBe("signedIn");
    // Never by the way that would end the session of whoever is here now.
    expect(account.calls.filter((call) => call === "signOut")).toHaveLength(before);
  });

  test("A page opened again before the server was told does not bring the person back", async () => {
    const { account, memory, session } = open();
    account.fail("signOut", { kind: "offline" });
    await session.signOut();
    const again = new Session(account, new ScriptedSalon(), memory);
    await again.start();
    expect(again.phase).toMatchObject({ kind: "unreachable", isLeaving: true });
    expect(account.calls).not.toContain("me");
    account.succeed("signOut");
    account.fail("me", { kind: "signedOut" });
    await again.start();
    expect(again.phase.kind).toBe("signedOut");
  });

  test("Somebody who signs in while the last sign-out is on its way waits for it, so it cannot end theirs", async () => {
    const { account, session } = open(undefined, { password: "tres perros azules" });
    const release = account.hold();
    const leaving = session.signOut();
    const model = new SignInModel(session);
    model.typeEmail("kiara@patitas.example");
    model.type("password", "tres perros azules");
    const entering = model.signInWithPassword();
    await settled();
    expect(account.calls).toEqual(["signOut"]);
    release();
    await Promise.all([leaving, entering]);
    expect(account.calls).toEqual(["signOut", "signInWithPassword"]);
    expect(session.person).toBeDefined();
    expect(session.note).toBeUndefined();
  });
});

describe("A shared device", () => {
  test("Sharing it ends the owner's own sign-in here and shows the names", async () => {
    const { account, session } = open(undefined, { pins: { "m-1": "4826" }, sharedPlace: place });
    const model = new SharingModel(session, fx.salon);
    await model.load();
    await settled();
    expect(model.needsPin).toBe(false);
    model.typeName(" Front desk ");
    await model.share();
    expect(account.given.find((one) => one.call === "shareThisDevice")?.with[2]).toBe("Front desk");
    expect(account.calls.slice(-3)).toEqual(["shareThisDevice", "signOut", "sharedPlace"]);
    expect(session.phase).toEqual({ kind: "choosing", place });
    expect(session.isShared).toBe(true);
  });

  test("An owner without a PIN makes one in the same step", async () => {
    const { account, session } = open(undefined, { sharedPlace: place });
    const model = new SharingModel(session, fx.salon);
    await model.load();
    await settled();
    model.typeName("Front desk");
    expect(model.canShare).toBe(false);
    model.pin.type("4826");
    await model.share();
    expect(account.script.pins).toEqual({ "m-1": "4826" });
    expect(session.phase.kind).toBe("choosing");
  });

  test("Sharing again after a lost answer is the same device", async () => {
    const { account, session } = open(undefined, { pins: { "m-1": "4826" }, sharedPlace: place });
    const model = new SharingModel(session, fx.salon);
    await model.load();
    await settled();
    model.typeName("Front desk");
    account.loseAnswer("shareThisDevice");
    await model.share();
    expect(session.person).toBeDefined();
    await model.share();
    expect(account.script.sharedDevices).toHaveLength(1);
  });

  test("Tapping a name and writing the PIN opens that person's day", async () => {
    const { account, session } = open(undefined, { pins: { "m-1": "4826" }, sharedPlace: place }, true);
    await session.switchPerson();
    const chooser = new ChooserModel(session, place);
    chooser.choose(place.staff[0]!);
    chooser.type("48");
    chooser.type("4826");
    await settled();
    expect(account.calls).toContain("signInWithPin");
    expect(session.person?.session.isStaff).toBe(true);
    expect(session.place).toEqual({ kind: "salon", salon: fx.salon });
  });

  test("A wrong PIN empties the field, and after five the server's wait is shown as a time", async () => {
    const { account, session } = open(undefined, { pins: { "m-1": "4826" }, sharedPlace: place }, true);
    await session.switchPerson();
    const chooser = new ChooserModel(session, place, () => fx.morning);
    chooser.choose(place.staff[0]!);
    chooser.type("1111");
    await settled();
    expect(chooser.pin).toBe("");
    expect(chooser.problem).toEqual({ kind: "wrongPin" });
    account.fail("signInWithPin", { kind: "wait", seconds: 900 });
    chooser.type("2222");
    await settled();
    expect(chooser.problem).toEqual({ kind: "locked", until: fx.after(15) });
    chooser.type("4826");
    expect(chooser.pin).toBe("");
  });

  test("Somebody without a PIN signs in with their email, makes one and is let in with it", async () => {
    const person = fx.person({ id: "p-2", salons: [{ ...fx.salon, memberId: "m-2" }] });
    const { account, session } = open(person, { password: "tres perros azules", sharedPlace: place }, true);
    await session.switchPerson();
    const chooser = new ChooserModel(session, place);
    chooser.choose(place.staff[1]!);
    chooser.makePin();
    expect(session.phase.kind).toBe("signedOut");
    const signIn = new SignInModel(session);
    expect(signIn.canStay).toBe(false);
    signIn.typeEmail("sonia@patitas.example");
    signIn.type("password", "tres perros azules");
    await signIn.signInWithPassword();
    expect(session.place).toEqual({ kind: "arrival", arrival: "makePin" });
    const pin = new PinModel(session, "b-1");
    pin.type("4826");
    expect(await pin.save()).toBe(true);
    await session.enterWithPin("m-2", pin.pin);
    expect(account.calls.slice(-3)).toEqual(["setPin", "signOut", "signInWithPin"]);
    expect(session.person?.session.isStaff).toBe(true);
  });

  test("An owner took the device off the list: it forgets the salon and says why", async () => {
    const { session } = open(sonia(), {}, true);
    session.expire();
    await settled();
    expect(session.phase).toEqual({ kind: "signedOut" });
    expect(session.note).toBe("notShared");
    expect(session.isShared).toBe(false);
  });

  test("A staff session shows its own salon alone, whatever else the person belongs to", () => {
    const { session } = open(fx.person({ salons: [fx.secondSalon, fx.salon], invitations: [fx.invitation], session: { id: "s", isStaff: true, businessId: "b-1" } }));
    expect(session.place).toEqual({ kind: "salon", salon: fx.salon });
  });

  test.each([
    ["1111", true],
    ["1234", true],
    ["9876", true],
    ["1357", false],
    ["4826", false],
    ["123", false],
  ])("PINs anybody would try first are named before they are sent: %s", (pin, isEasy) => {
    expect(isEasyPin(pin)).toBe(isEasy);
  });
});

describe("From one person to the next", () => {
  test("Everything of the first is gone before the names show, and their session ends on the server", async () => {
    const { account, memory, session } = open(fx.person({ salons: [fx.salon], session: { id: "s-1", isStaff: true, businessId: "b-1" } }), { sharedPlace: place }, true);
    memory.write("chosenSalonId", "b-1");
    memory.write("todayLocation.b-1", "l-2");
    const history = { state: null, pushState: vi.fn(), replaceState: vi.fn() };
    const router = new Router("/clients/c-9", history as unknown as History);
    session.onLeaving(() => router.reset());
    memory.write(unfinishedKey, "{}");
    const firstSetup = setupOf(session, fx.salon);
    const firstFaces = facesOf(session.desk.clients, fx.salon.businessId);
    const phases: string[] = [];
    let release = () => {};
    session.subscribe(() => phases.push(session.phase.kind));
    release = account.hold();
    const switching = session.switchPerson();
    // The server has not answered yet, and nothing of the person is left.
    expect(session.person).toBeUndefined();
    expect(session.place).toBeUndefined();
    expect(router.route).toEqual({ place: "today" });
    expect(memory.read("chosenSalonId")).toBeUndefined();
    expect(memory.read("todayLocation.b-1")).toBeUndefined();
    expect(memory.read(unfinishedKey)).toBeUndefined();
    expect(setupOf(session, fx.salon)).not.toBe(firstSetup);
    expect(facesOf(session.desk.clients, fx.salon.businessId)).not.toBe(firstFaces);
    await settled();
    expect(phases).not.toContain("choosing");
    release();
    await switching;
    expect(account.calls).toEqual(["signOut", "sharedPlace"]);
    expect(session.phase.kind).toBe("choosing");
  });

  test("The back button does not open what the first person had open", () => {
    const history = { state: null as unknown, pushState: vi.fn((state: unknown) => (history.state = state)), replaceState: vi.fn((state: unknown) => (history.state = state)) };
    const router = new Router("/today", history as unknown as History);
    router.go({ place: "clients", rest: ["c-9"] });
    const theirs = history.state;
    router.reset();
    router.moved("/clients/c-9", theirs);
    expect(router.route).toEqual({ place: "today" });
    router.go({ place: "clients", rest: ["c-2"] });
    router.moved("/clients/c-2", history.state);
    expect(router.route).toEqual({ place: "clients", rest: ["c-2"] });
  });

  test("An answer about the first person that comes late is let go", async () => {
    const { session } = open(sonia(), { sharedPlace: place }, true);
    session.update(fx.person({ salons: [fx.secondSalon] }));
    expect(session.person?.id).toBe("p-2");
    await session.switchPerson();
    session.update(sonia());
    expect(session.person).toBeUndefined();
  });

  test("Without a connection the first person is gone all the same, and a page opened again finishes it", async () => {
    const { account, session } = open(sonia(), { sharedPlace: place }, true);
    account.fail("signOut", { kind: "offline" });
    account.fail("sharedPlace", { kind: "offline" });
    await session.switchPerson();
    expect(session.phase).toEqual({ kind: "unreachable", failure: { kind: "offline" }, isLeaving: true });
    account.succeed("signOut");
    account.succeed("sharedPlace");
    account.fail("me", { kind: "signedOut" });
    await session.start();
    expect(session.phase.kind).toBe("choosing");
  });

  test("After five minutes without a touch the device is left alone, and a page opened again knows it", async () => {
    const { account, clock, memory, session } = open(sonia(), { sharedPlace: place }, true);
    clock.now = new Date(fx.morning.getTime() + (idleSeconds - 1) * 1000);
    expect(session.isLeftAlone).toBe(false);
    session.touched();
    clock.now = new Date(clock.now.getTime() + idleSeconds * 1000);
    expect(session.isLeftAlone).toBe(true);
    const again = new Session(account, new ScriptedSalon(), memory, { kind: "starting" }, undefined, clock.read);
    await again.start();
    expect(again.phase.kind).toBe("choosing");
  });

  test("Another tab of the same browser lets go too, and tells the server nothing", () => {
    const { account, session } = open();
    session.leftElsewhere();
    expect(session.phase).toEqual({ kind: "starting" });
    expect(account.calls).toEqual([]);
  });
});

describe("Leaving", () => {
  const only = { businessId: "b-1", businessName: "Salón Patitas", isOwner: true, isOnlyOwner: true, otherMembers: 1, openAppointments: 2, nextDay: "2026-12-28" };
  const member = (id: string, some = {}) => ({ id, name: id, email: `${id}@patitas.example`, status: "active", invitationSentAt: undefined, roles: fx.roles({ groomer: true }), version: 3, shifts: [], serviceIds: [], ...some });
  const book = () => ({ locations: [], services: [], charges: [], agreements: [], timeOff: [], members: [member("m-1", { roles: fx.roles({ owner: true }) }), member("m-2"), member("m-3", { status: "invited" })] }) as unknown as SetupBook;

  const start = (deletion = [only]) => {
    const account = new ScriptedAccount(fx.person({ salons: [fx.salon] }), { deletion });
    const setup = new ScriptedSetup(book());
    const { session } = fx.session(account, undefined, true, { setup });
    return { account, setup, session, model: new LeavingModel(session, () => fx.morning) };
  };

  test("The only owner decides first, and cannot delete the account before", async () => {
    const { account, model } = start();
    await model.load();
    expect(model.undecided).toHaveLength(1);
    expect(model.canDelete).toBe(false);
    await model.deleteAccount();
    expect(account.calls).toEqual(["deletionPreview"]);
  });

  test("Somebody active can be made an owner, in place", async () => {
    const { account, model, setup } = start();
    await model.load();
    await model.readPeople("b-1");
    expect(model.people?.map((one) => one.id)).toEqual(["m-2"]);
    expect(model.personId).toBe("m-2");
    account.script.deletion = [{ ...only, isOnlyOwner: false }];
    expect(await model.makeOwner("b-1")).toBe(true);
    expect(setup.received[0]?.change).toMatchObject({ kind: "member", member: { id: "m-2", version: 3, roles: { owner: true, groomer: true } } });
    expect(model.canDelete).toBe(true);
  });

  test("Closing takes the salon's name, whatever its capitals, and a lost answer is the same try", async () => {
    const { account, model } = start();
    await model.load();
    model.typeName("Salón Patita");
    expect(await model.close("b-1", "Salón Patitas")).toBe(false);
    model.typeName("  salón  PATITAS ");
    account.loseAnswer("closeSalon");
    expect(await model.close("b-1", "Salón Patitas")).toBe(false);
    expect(accountNotice(model.trouble!).head).toBe("Not confirmed.");
    expect(await model.close("b-1", "Salón Patitas")).toBe(true);
    const keys = account.given.filter((one) => one.call === "closeSalon").map((one) => one.with[2]);
    expect(new Set(keys).size).toBe(1);
    expect(model.canDelete).toBe(true);
  });

  test("A salon with a pet inside stays open and says why", async () => {
    const { account, model } = start();
    account.fail("closeSalon", { kind: "conflict" });
    model.typeName("Salón Patitas");
    await model.close("b-1", "Salón Patitas");
    expect(accountNotice(model.trouble!)).toEqual({ head: "Not closed.", detail: "A pet is still in the salon. Finish that visit first." });
  });

  test("Deleting twice after a lost answer is one try, and leaves nothing here", async () => {
    const { account, session, model } = start([]);
    session.memory.write("chosenSalonId", "b-1");
    await model.load();
    account.loseAnswer("deleteAccount");
    await model.deleteAccount();
    expect(session.person).toBeDefined();
    await model.deleteAccount();
    const keys = account.given.filter((one) => one.call === "deleteAccount").map((one) => one.with[0]);
    expect(keys).toHaveLength(2);
    expect(new Set(keys).size).toBe(1);
    expect(session.phase).toEqual({ kind: "goodbye" });
    expect(session.memory.read("chosenSalonId")).toBeUndefined();
    session.sayGoodbye();
    expect(session.phase).toEqual({ kind: "signedOut" });
  });

  test("Two presses send one deletion", async () => {
    const { account, model } = start([]);
    await model.load();
    await Promise.all([model.deleteAccount(), model.deleteAccount()]);
    expect(account.calls.filter((call) => call === "deleteAccount")).toHaveLength(1);
  });

  test("Leaving one salon keeps the account", async () => {
    const { session, model } = start([{ ...only, isOnlyOwner: false }]);
    await model.load();
    expect(await model.leave("b-1")).toBe(true);
    expect(session.place).toEqual({ kind: "noSalon" });
  });

  test("A closed salon opens again for whoever owned it", async () => {
    const { session } = open(fx.person({ closedSalons: [{ businessId: "b-7", businessName: "Salón Viejo", erasedAfter: fx.after(60) }] }));
    const model = new AccountModel(session);
    await model.reopen("b-7");
    expect(session.place).toMatchObject({ kind: "salon", salon: { businessId: "b-7" } });
  });

  test("Whoever is inside when the salon closes is told so and sees what they have now", async () => {
    const { account, session } = open();
    account.person = fx.person();
    await session.salonClosed();
    expect(session.place).toEqual({ kind: "noSalon" });
    expect(session.closedName).toBe("Salón Patitas");
  });

  test("The visits that name the person are counted in their words", () => {
    expect(namedVisits(only, fx.morning)).toBe("2 appointments name you, the first on December 28. They stay, and the salon chooses who takes them.");
    expect(namedVisits({ ...only, openAppointments: 1 }, fx.morning)).toBe("1 appointment names you, on December 28. It stays, and the salon chooses who takes it.");
    expect(namedVisits({ ...only, openAppointments: 0 }, fx.morning)).toBeUndefined();
    setLanguage("es");
    expect(calendarDay("2026-12-28", fx.morning)).toBe("28 de diciembre");
  });
});

describe("What the server refuses", () => {
  const read = (code: string, status = 403, fields?: { path: string; code: string }[]) => failureFrom({ code, status, fields } as Parameters<typeof failureFrom>[0], status);

  test("None of the new answers signs anybody out by mistake", () => {
    expect(read("invalid_credentials", 401)).toEqual({ kind: "account", reason: "wrongPassword" });
    expect(read("invalid_recovery_code", 401)).toEqual({ kind: "account", reason: "wrongRecoveryCode" });
    expect(read("invalid_pin", 401)).toEqual({ kind: "account", reason: "wrongPin" });
    expect(read("device_not_authorized", 401)).toEqual({ kind: "account", reason: "deviceNotShared" });
    expect(read("identity_required")).toEqual({ kind: "account", reason: "identityNeeded" });
    expect(read("only_owner", 409)).toEqual({ kind: "account", reason: "onlyOwner" });
    expect(read("validation_failed", 422, [{ path: "newPassword", code: "too_common" }])).toEqual({ kind: "account", reason: "tooCommon" });
    expect(read("validation_failed", 422, [{ path: "email", code: "taken" }])).toEqual({ kind: "account", reason: "emailTaken" });
    expect(read("unauthorized", 401)).toEqual({ kind: "signedOut" });
  });

  test("A closed salon and a PIN's limits have words on every screen", () => {
    expect(read("salon_closed")).toEqual({ kind: "refused", reason: "salonClosed" });
    expect(refusalText("salonClosed")).toBe("This salon is closed. Nothing was saved.");
    expect(read("personal_sign_in_required")).toEqual({ kind: "refused", reason: "personalNeeded" });
    expect(refusalText("personalNeeded")).toMatch(/your own sign-in/);
  });
});

describe("Coming back into an account ends its PINs", () => {
  /** Kiara's salon shares this computer, and she lost her way in. */
  async function atTheNames(names: SharedPlace) {
    const { account, session } = open(undefined, { sharedPlace: names, pins: names.staff[0]!.hasPin ? { "m-1": "4826" } : {}, recoveryCode: "K7QM2-9XTRB-4HWDN-P6VCA" }, true);
    await session.switchPerson();
    session.openSignIn(false);
    return { account, session };
  }
  const reset = (session: Session) => session.account.resetPassword("kiara@patitas.example", "48271936", "tres perros azules", false).then((person) => session.signedIn(person, "passwordChanged"));
  const recover = (session: Session) => session.account.signInWithRecoveryCode("kiara@patitas.example", "K7QM2-9XTRB-4HWDN-P6VCA", false).then((person) => session.signedIn(person, "recovered"));

  test.each([["a password chosen with a code", reset], ["the emergency code", recover]])("After %s, whoever had a PIN reads that it is gone, and the names show none yet", async (_, comeBack) => {
    const { session } = await atTheNames(place);
    await comeBack(session);
    expect(session.lostPin).toBe(true);
    session.arrived();
    expect(session.lostPin).toBe(false);
    await session.switchPerson();
    expect(session.phase.kind === "choosing" && session.phase.place.staff[0]?.hasPin).toBe(false);
  });

  test("Whoever had no PIN reads nothing about one", async () => {
    const { session } = await atTheNames({ ...place, staff: [{ memberId: "m-1", name: "Kiara Vega", hasPin: false }] });
    await reset(session);
    expect(session.lostPin).toBe(false);
  });

  test("A sign-in with the password keeps the PIN and says nothing", async () => {
    const { account, session } = await atTheNames(place);
    session.signedIn(await account.me());
    expect(session.lostPin).toBe(false);
  });

  test("On their own computer nobody knows of a PIN, so nothing is claimed", async () => {
    const { session } = signedOut({ pins: { "m-1": "4826" } });
    await reset(session);
    expect(session.lostPin).toBe(false);
  });
});
