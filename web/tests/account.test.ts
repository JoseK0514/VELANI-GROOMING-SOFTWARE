import { beforeEach, describe, expect, test } from "vitest";
import { CreateSalonModel } from "@/core/createSalonModel";
import { InvitationModel } from "@/core/invitationModel";
import { PlainMemory } from "@/core/memory";
import { ScriptedAccount, ScriptedSalon } from "@/core/scripted";
import { Session } from "@/core/session";
import { looksLikeEmail, SignInModel, signInProblem } from "@/core/signInModel";
import { setLanguage } from "@/core/words";
import * as fx from "./fixtures";

beforeEach(() => setLanguage("en"));

describe("The session", () => {
  const open = (account: ScriptedAccount, memory = new PlainMemory()) => new Session(account, new ScriptedSalon(), memory);

  test("A browser the server knows opens signed in", async () => {
    const account = new ScriptedAccount(fx.person({ salons: [fx.salon] }));
    const session = open(account);
    expect(session.phase).toEqual({ kind: "starting" });
    await session.start();
    expect(session.person).toEqual(account.person);
    expect(session.place).toEqual({ kind: "salon", salon: fx.salon });
  });

  test("A browser the server does not know opens signed out", async () => {
    const account = new ScriptedAccount(fx.person());
    account.fail("me", { kind: "signedOut" });
    const memory = new PlainMemory();
    memory.write("chosenSalonId", "b-2");
    const session = open(account, memory);
    await session.start();
    expect(session.phase).toEqual({ kind: "signedOut" });
    expect(memory.read("chosenSalonId")).toBeUndefined();
  });

  test("With no connection the app says so, and trying again signs in", async () => {
    const account = new ScriptedAccount(fx.person({ salons: [fx.salon] }));
    account.fail("me", { kind: "offline" });
    const session = open(account);
    await session.start();
    expect(session.phase).toEqual({ kind: "unreachable", failure: { kind: "offline" } });
    account.succeed("me");
    await session.start();
    expect(session.phase.kind).toBe("signedIn");
  });

  test("Signing out signs this browser out even when the server cannot be told", async () => {
    const account = new ScriptedAccount(fx.person({ salons: [fx.salon, fx.secondSalon] }));
    account.fail("signOut", { kind: "offline" });
    const { session, memory } = fx.session(account);
    session.choose(fx.secondSalon);
    await session.signOut();
    expect(session.phase).toEqual({ kind: "signedOut" });
    expect(memory.read("chosenSalonId")).toBeUndefined();
  });

  test("An invitation comes before anything else", () => {
    const { session } = fx.session(new ScriptedAccount(fx.person({ salons: [fx.salon], invitations: [fx.invitation] })));
    expect(session.place).toEqual({ kind: "invitation", invitation: fx.invitation });
  });

  test("A person with no salon and no invitation is told so", () => {
    expect(fx.session(new ScriptedAccount(fx.person())).session.place).toEqual({ kind: "noSalon" });
  });

  test("A person in several salons picks one, and the browser remembers it", () => {
    const account = new ScriptedAccount(fx.person({ salons: [fx.salon, fx.secondSalon] }));
    const { session, memory } = fx.session(account);
    expect(session.place).toEqual({ kind: "chooseSalon", salons: [fx.salon, fx.secondSalon] });
    session.choose(fx.secondSalon);
    expect(session.place).toEqual({ kind: "salon", salon: fx.secondSalon });

    const again = new Session(account, new ScriptedSalon(), memory, { kind: "signedIn", person: account.person });
    expect(again.place).toEqual({ kind: "salon", salon: fx.secondSalon });
    again.leaveSalon();
    expect(again.place?.kind).toBe("chooseSalon");
  });

  test("A remembered salon the person no longer works in is not opened", () => {
    const memory = new PlainMemory();
    memory.write("chosenSalonId", "b-gone");
    const account = new ScriptedAccount(fx.person({ salons: [fx.salon, fx.secondSalon] }));
    const session = new Session(account, new ScriptedSalon(), memory, { kind: "signedIn", person: account.person });
    expect(session.place?.kind).toBe("chooseSalon");
  });
});

describe("Signing in", () => {
  const make = (person = fx.person({ salons: [fx.salon] })) => {
    const account = new ScriptedAccount(person);
    const { session } = fx.session(account, new ScriptedSalon(), false);
    return { account, session, model: new SignInModel(session, "es") };
  };

  test.each([
    ["kiara@patitas.com", true],
    ["  kiara@patitas.com ", true],
    ["kiara@patitas", false],
    ["kiara", false],
    ["@patitas.com", false],
    ["kiara vega@patitas.com", false],
    ["kiara@patitas..com", false],
    ["", false],
  ])("What counts as an email worth sending: %j", (text, expected) => {
    expect(looksLikeEmail(text.trim())).toBe(expected);
  });

  test("Sending the code moves to the code step", async () => {
    const { model, account } = make();
    model.typeEmail(" kiara@patitas.example ");
    expect(model.canSendCode).toBe(true);
    await model.sendCode();
    expect(model.step).toBe("code");
    expect(model.resent).toBe(false);
    expect(account.calls).toEqual(["sendCode"]);
    await model.sendNewCode();
    expect(model.resent).toBe(true);
  });

  test("With no connection the person stays on the email step and is told why", async () => {
    const { model, account } = make();
    account.fail("sendCode", { kind: "offline" });
    model.typeEmail("kiara@patitas.example");
    await model.sendCode();
    expect(model.step).toBe("email");
    expect(model.problem).toEqual({ kind: "offline" });
    expect(model.failed).toBe("sendingCode");
  });

  test("A field that reports the same text again leaves the problem on screen", async () => {
    const { model, account } = make();
    account.fail("sendCode", { kind: "offline" });
    model.typeEmail("kiara@patitas.example");
    await model.sendCode();
    model.typeEmail("kiara@patitas.example");
    expect(model.problem).toEqual({ kind: "offline" });
    model.typeEmail("kiara@patitas.exampl");
    expect(model.problem).toBeUndefined();
  });

  test("The code field keeps eight digits and nothing else", () => {
    const { model } = make();
    model.typeCode("12 34-56a78 90");
    expect(model.code).toBe("12345678");
    expect(model.canSignIn).toBe(true);
    model.typeCode("1234");
    expect(model.canSignIn).toBe(false);
  });

  test("The right code signs in", async () => {
    const { model, session, account } = make();
    model.typeEmail("kiara@patitas.example");
    await model.sendCode();
    model.typeCode("12345678");
    await model.signIn();
    expect(session.person).toEqual(account.person);
    expect(model.problem).toBeUndefined();
  });

  test("A wrong code clears the field and says so", async () => {
    const { model, account, session } = make();
    account.fail("signIn", { kind: "wrongCode" });
    model.typeEmail("kiara@patitas.example");
    await model.sendCode();
    model.typeCode("12345678");
    await model.signIn();
    expect(model.code).toBe("");
    expect(model.problem).toEqual({ kind: "wrongCode" });
    expect(session.phase).toEqual({ kind: "signedOut" });
    model.typeCode("1");
    expect(model.problem).toBeUndefined();
  });

  test("After too many tries only a new code lets the person go on", async () => {
    const { model, account } = make();
    account.fail("signIn", { kind: "tooManyTries" });
    model.typeEmail("kiara@patitas.example");
    await model.sendCode();
    model.typeCode("12345678");
    await model.signIn();
    model.typeCode("87654321");
    expect(model.problem).toEqual({ kind: "tooManyTries" });
    expect(model.canSignIn).toBe(false);
    await model.sendNewCode();
    expect(model.problem).toBeUndefined();
    model.typeCode("87654321");
    expect(model.canSignIn).toBe(true);
  });

  test.each([
    [30, 1],
    [60, 1],
    [61, 2],
    [3600, 60],
  ])("A wait from the server is shown in whole minutes, rounded up: %i seconds", (seconds, minutes) => {
    expect(signInProblem({ kind: "wait", seconds })).toEqual({ kind: "wait", minutes });
    expect(signInProblem({ kind: "wait" })).toEqual({ kind: "wait", minutes: undefined });
  });

  test("Going back to the email step forgets the code", async () => {
    const { model } = make();
    model.typeEmail("kiara@patitas.example");
    await model.sendCode();
    model.typeCode("1234");
    model.useDifferentEmail();
    expect(model.step).toBe("email");
    expect(model.code).toBe("");
    expect(model.email).toBe("kiara@patitas.example");
  });
});

describe("Joining or creating a salon", () => {
  test("Accepting joins the salon", async () => {
    const { session } = fx.session(new ScriptedAccount(fx.person({ invitations: [fx.invitation] })));
    await new InvitationModel(session).accept(fx.invitation);
    expect(session.place?.kind).toBe("salon");
    expect(session.person?.salons[0]?.businessId).toBe("b-9");
  });

  test("Declining leaves no salon and remembers who invited", async () => {
    const { session } = fx.session(new ScriptedAccount(fx.person({ invitations: [fx.invitation] })));
    await new InvitationModel(session).decline(fx.invitation);
    expect(session.place).toEqual({ kind: "noSalon" });
    expect(session.declined).toEqual(fx.invitation);
  });

  test("With no connection nothing changes and the person is told what failed", async () => {
    const account = new ScriptedAccount(fx.person({ invitations: [fx.invitation] }));
    account.fail("accept", { kind: "offline" });
    const { session } = fx.session(account);
    const model = new InvitationModel(session);
    await model.accept(fx.invitation);
    expect(model.problem).toBe("offline");
    expect(model.failed).toBe("joining");
    expect(session.place?.kind).toBe("invitation");
  });

  test("An invitation the salon withdrew disappears", async () => {
    const account = new ScriptedAccount(fx.person({ invitations: [fx.invitation] }));
    account.fail("accept", { kind: "notFound" });
    const { session } = fx.session(account);
    account.person = fx.person();
    const model = new InvitationModel(session);
    await model.accept(fx.invitation);
    expect(session.place).toEqual({ kind: "noSalon" });
    expect(model.problem).toBeUndefined();
  });

  test("A session that stopped working signs the browser out", async () => {
    const account = new ScriptedAccount(fx.person({ invitations: [fx.invitation] }));
    account.fail("decline", { kind: "signedOut" });
    const { session } = fx.session(account);
    await new InvitationModel(session).decline(fx.invitation);
    expect(session.phase).toEqual({ kind: "signedOut" });
  });

  test("A person with no name gives one first", async () => {
    const account = new ScriptedAccount(fx.person({ name: "" }));
    const { session } = fx.session(account);
    const model = new CreateSalonModel(session, "es", "America/Puerto_Rico");
    expect(model.needsName).toBe(true);
    model.set("salonName", " Salón Patitas ");
    expect(model.canCreate).toBe(false);
    // One letter is a name, here as on the server.
    model.set("yourName", "K");
    expect(model.canCreate).toBe(true);
    model.set("yourName", " ");
    expect(model.canCreate).toBe(false);
    model.set("yourName", "Kiara Vega");
    model.setPlaces(80);
    expect(model.places).toBe(50);
    model.setPlaces(6);
    await model.create();
    expect(account.calls).toEqual(["setName", "createSalon", "me"]);
    expect(account.sentDrafts[0]).toMatchObject({ name: "Salón Patitas", language: "es", timeZone: "America/Puerto_Rico", places: 6 });
    expect(session.place?.kind).toBe("salon");
  });

  test("A person who has a name is not asked again", async () => {
    const account = new ScriptedAccount(fx.person());
    const { session } = fx.session(account);
    const model = new CreateSalonModel(session, "en", "America/New_York");
    expect(model.needsName).toBe(false);
    model.set("salonName", "Happy Paws");
    await model.create();
    expect(account.calls).toEqual(["createSalon", "me"]);
  });

  test("When the answer was lost and the salon exists, trying again does not make a second one", async () => {
    const account = new ScriptedAccount(fx.person());
    const { session } = fx.session(account);
    const model = new CreateSalonModel(session, "en", "America/New_York");
    model.set("salonName", "Happy Paws");
    account.fail("me", { kind: "noAnswer" });
    await model.create();
    expect(model.problem).toBe("noAnswer");
    account.succeed("me");
    await model.create();
    expect(account.sentDrafts).toHaveLength(1);
    expect(session.place?.kind).toBe("salon");
  });

  test("When the request never arrived, trying again sends a new one", async () => {
    const account = new ScriptedAccount(fx.person());
    const { session } = fx.session(account);
    const model = new CreateSalonModel(session, "en", "America/New_York");
    model.set("salonName", "Happy Paws");
    account.fail("createSalon", { kind: "offline" });
    await model.create();
    expect(model.problem).toBe("offline");
    account.succeed("createSalon");
    await model.create();
    expect(account.sentDrafts).toHaveLength(2);
    expect(session.person?.salons).toHaveLength(1);
  });
});
