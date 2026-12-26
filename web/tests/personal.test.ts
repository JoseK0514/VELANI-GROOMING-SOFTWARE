import { beforeEach, describe, expect, test } from "vitest";
import { AccountModel } from "@/core/accountModel";
import { accountNotice, codeEndsText } from "@/core/accountWords";
import type { Membership } from "@/core/account";
import { PlainMemory } from "@/core/memory";
import { liveDesk } from "@/core/desk";
import { type AccessScript, ScriptedAccount, ScriptedSalon } from "@/core/scripted";
import { Session } from "@/core/session";
import type { TeamMember } from "@/core/setup";
import * as drafts from "@/core/setupDrafts";
import { SetupModel } from "@/core/setupModel";
import { ScriptedSetup } from "@/core/setupScripted";
import { setupNotice } from "@/core/setupWords";
import { setLanguage } from "@/core/words";
import * as fx from "./fixtures";
import { ids, member, ready as alone, setup } from "./setupFixtures";

const groomer = member("m-2");
const ready = { ...alone, members: [...alone.members, groomer] };

/** What a PIN may not do, what asks an owner who they are, and what a new password does to the emergency code. */

beforeEach(() => setLanguage("en"));

const settled = async () => {
  for (let turn = 0; turn < 30; turn += 1) await Promise.resolve();
};

const place = { businessId: "b-1", businessName: "Salón Patitas", staff: [{ memberId: "m-1", name: "Kiara Vega", hasPin: true }] };

/** The salon's setup, opened with a PIN on a shared device. */
function withPin(as: Membership = fx.salon) {
  const person = fx.person({ salons: [as], email: "", session: { id: "s-2", isStaff: true, businessId: as.businessId } });
  const account = new ScriptedAccount(person, { sharedPlace: place });
  const api = new ScriptedSetup(ready, account);
  const memory = new PlainMemory();
  memory.write("device.shared", "yes");
  const session = new Session(account, new ScriptedSalon(), memory, { kind: "signedIn", person }, { ...liveDesk, setup: api });
  return { account, api, session, model: new SetupModel(session, as, { book: ready, now: () => fx.morning }) };
}

describe("A PIN runs the day and nothing that controls the salon", () => {
  test("An owner's PIN opens no form of the setup, and the page offers their own sign-in", () => {
    const { model } = withPin();
    expect(model.canEdit).toBe(false);
    expect(model.needsOwnSignIn).toBe(true);
    expect(model.canPlanDaysOff).toBe(true);
    expect(model.progress).toBeUndefined();
  });

  test("An owner's own sign-in opens every form at once, and explains nothing", () => {
    const { model } = setup(ready);
    expect([model.canEdit, model.needsOwnSignIn]).toEqual([true, false]);
  });

  test("A groomer's PIN is told nothing about settings that were never theirs", () => {
    const { model } = withPin({ ...fx.salon, roles: { owner: false, frontDesk: true, groomer: false } });
    expect([model.canEdit, model.needsOwnSignIn]).toEqual([false, false]);
  });

  test("Days off are still planned with a PIN", async () => {
    const { model, api } = withPin();
    const day = { id: "t-9", memberId: groomer.id, firstDay: "2026-12-30", lastDay: "2026-12-30", note: undefined };
    expect(await model.save([{ kind: "timeOff", timeOff: day }], "timeOff", groomer.name)).toBe("saved");
    expect(api.received).toHaveLength(1);
  });

  test("The offer ends the PIN's session and opens the sign-in with an email", async () => {
    const { session, account } = withPin();
    await session.signInWithOwnEmail();
    expect(account.calls).toContain("signOut");
    expect(session.person).toBeUndefined();
    expect(session.phase.kind).toBe("signedOut");
    expect(session.isShared).toBe(true);
  });

  test("A PIN changes no name", async () => {
    const { session, account } = withPin();
    const model = new AccountModel(session);
    model.type("name", "Otra Persona");
    expect(model.canSaveName).toBe(false);
    expect(await model.saveName()).toBe(false);
    expect(account.calls).not.toContain("setName");
  });
});

describe("Owners are changed only by somebody who just proved who they are", () => {
  const partner: TeamMember = { ...groomer, id: "m-7", name: "Luz Santiago", email: "luz@patitas.example", roles: { owner: true, frontDesk: false, groomer: false }, shifts: [], serviceIds: [], version: 1 };
  const open = (book = { ...ready, members: [...ready.members, partner] }) => {
    const all = setup(book);
    all.account.asksIdentity = true;
    all.account.script.password = "tres perros azules";
    return all;
  };
  const confirm = async (model: SetupModel) => {
    model.gate.typePassword("tres perros azules");
    await model.gate.act();
  };

  test("Inviting an owner asks who it is, and then goes on with what was typed", async () => {
    const { model, api } = open(ready);
    const plan = drafts.invitePlan({ ...drafts.inviteDraft(model.locations[0]!, ids()), name: "Luz Santiago", email: "luz@patitas.example", roles: partner.roles }, model.book!);
    const saving = model.save(plan, "invite", "Luz Santiago");
    await settled();
    expect(model.gate.isOpen).toBe(true);
    expect(model.working).toBeUndefined();
    await confirm(model);
    expect(await saving).toBe("saved");
    expect(api.received.map((one) => one.change.kind)).toEqual(["invite", "invitation"]);
    expect(model.book?.members.at(-1)).toMatchObject({ name: "Luz Santiago", status: "invited" });
  });

  test("Sending an owner's invitation again asks too", async () => {
    const { model } = open({ ...ready, members: [...ready.members, { ...partner, status: "invited" }] });
    const saving = model.save([{ kind: "invitation", memberId: partner.id }], "invitation", partner.name);
    await settled();
    expect(model.gate.isOpen).toBe(true);
    await confirm(model);
    expect(await saving).toBe("saved");
  });

  test("Giving the owner role asks, and closing the question changes nothing and calls nothing a failure", async () => {
    const { model, api } = open();
    const plan = [{ kind: "member" as const, member: { ...groomer, roles: { ...groomer.roles, owner: true } } }];
    const saving = model.save(plan, "roles", groomer.name);
    await settled();
    expect(model.gate.isOpen).toBe(true);
    model.gate.cancel();
    expect(await saving).toBe("notSaved");
    expect(model.trouble).toBeUndefined();
    expect(model.working).toBeUndefined();
    expect(api.received).toEqual([]);
  });

  test("Removing an owner asks, and the same try goes on", async () => {
    const { model } = open();
    const removing = model.remove(partner);
    await settled();
    expect(model.gate.isOpen).toBe(true);
    await confirm(model);
    expect(await removing).toBe("saved");
    expect(model.book?.members.find((one) => one.id === partner.id)?.status).toBe("removed");
  });

  test("Everyone else on the team changes without a question", async () => {
    const { model } = open();
    expect(await model.save([{ kind: "member", member: { ...groomer, name: "Sonia R." } }], "roles", groomer.name)).toBe("saved");
    expect(model.gate.isOpen).toBe(false);
  });

  test("Closing the question halfway says what is saved and what is not", () => {
    const notice = setupNotice({ work: "roles", failure: { kind: "account", reason: "identityNeeded" }, isPartly: true });
    expect(notice).toEqual({ head: "Partly saved.", detail: "The rest needs you to confirm it is you. Save again to send the rest." });
  });

  test("A second save waits for the question", async () => {
    const { model, api } = open();
    const first = model.remove(partner);
    await settled();
    expect(await model.save([{ kind: "member", member: { ...groomer, name: "Sonia R." } }], "roles")).toBe("notSaved");
    expect(api.received).toEqual([]);
    model.gate.cancel();
    await first;
  });
});

describe("A new password ends the emergency code", () => {
  const made = new Date("2026-12-01T15:00:00Z");
  const open = (script: AccessScript) => {
    const account = new ScriptedAccount(fx.person({ salons: [fx.salon] }), script);
    const { session } = fx.session(account);
    return { account, model: new AccountModel(session) };
  };

  test("Whoever has a code reads it before saving, and whoever has none does not", () => {
    expect(codeEndsText({ hasPassword: true, recoveryCodeAt: made })).toBe("Your other devices are signed out and your emergency code stops working.");
    expect(codeEndsText({ hasPassword: false, recoveryCodeAt: made })).toBe("Your emergency code stops working when you save it.");
    expect(codeEndsText({ hasPassword: true })).toBe("Your other devices are signed out when it changes.");
    expect(codeEndsText({ hasPassword: false })).toBe("It is quicker than waiting for a code. Codes keep working.");
    expect(codeEndsText(undefined)).toBe("It is quicker than waiting for a code. Codes keep working.");
  });

  test("After saving, the account shows no code and offers a new one", async () => {
    const { model } = open({ password: "la de antes ya", recoveryCode: "x", recoveryCodeAt: made });
    await model.load();
    model.type("password", "tres perros azules");
    expect(await model.savePassword()).toBe(true);
    expect(model.security?.recoveryCodeAt).toBeUndefined();
    expect(model.endedCode).toBe(true);
    await model.makeRecoveryCode();
    expect(model.endedCode).toBe(false);
    expect(model.security?.recoveryCodeAt).toBeDefined();
  });

  test("Nobody is offered a code in place of one they never had", async () => {
    const { model } = open({});
    await model.load();
    model.type("password", "tres perros azules");
    await model.savePassword();
    expect(model.endedCode).toBe(false);
  });

  test("The code is known to have ended even when the page had not read it before", async () => {
    const { model } = open({ recoveryCode: "x", recoveryCodeAt: made });
    model.type("password", "tres perros azules");
    await model.savePassword();
    expect(model.endedCode).toBe(true);
  });

  test("A lost answer is still told apart: the next try says that the code ended", async () => {
    const { account, model } = open({ password: "la de antes ya", recoveryCode: "x", recoveryCodeAt: made });
    await model.load();
    account.loseAnswer("setPassword");
    model.type("password", "tres perros azules");
    expect(await model.savePassword()).toBe(false);
    expect(model.endedCode).toBe(false);
    expect(await model.savePassword()).toBe(true);
    expect(model.endedCode).toBe(true);
  });

  test("Too many changes in an hour says how long to wait", async () => {
    const { account, model } = open({});
    account.fail("setPassword", { kind: "wait", seconds: 1800 });
    model.type("password", "tres perros azules");
    await model.savePassword();
    expect(accountNotice(model.trouble!)).toEqual({ head: "Too many tries.", detail: "Try again in 30 minutes." });
  });
});
