import { describe, expect, it } from "vitest";
import * as drafts from "@/core/setupDrafts";
import * as fx from "./fixtures";
import { fresh, groom, ids, member, ready, setup } from "./setupFixtures";
import { invitationText, savedNotice, setupNotice, weekLines } from "@/core/setupWords";

/** What the line in the button's place says once the save is confirmed. */
const said = (model: ReturnType<typeof setup>["model"]) => Object.values(savedNotice(model.saved!.work, model.saved!.about, model.saved!.opensBookings)).join(" ");

const retired = { kind: "service" as const, service: { ...groom, isRetired: true } };

describe("saving the setup", () => {
  it("an owner who works alone finishes the steps and the salon can take bookings", async () => {
    const { model } = setup(fresh);
    const at = () => model.locations[0]!;
    expect(await model.save(drafts.openingPlan(drafts.openingDraft(model.book!, at(), ids("o")), model.book!), "hours")).toBe("saved");
    expect(model.saved?.opensBookings).toBe(false);
    const service = { ...drafts.newServiceDraft(model.book!, drafts.serviceIdeas[0], ids("s")), prices: [{ size: "small" as const, from: "45", to: "" }] };
    expect(await model.save(drafts.servicePlan(service, model.book!), "service", "Full groom")).toBe("saved");
    expect(model.progress?.isDone).toBe(false);
    expect(await model.save(drafts.groomerPlan(drafts.groomerDraft(model.me!, model.book!, at(), ids("g")), model.book!), "groomer", "Sonia")).toBe("saved");
    expect(model.progress?.isDone).toBe(true);
    expect(model.saved).toMatchObject({ work: "groomer", opensBookings: true });
    expect(said(model)).toBe("Saved. The salon can take bookings now.");
  });

  it("the last step is shown done to someone who saw it unfinished, and then the steps go", async () => {
    const { model } = setup({ ...ready, members: fresh.members });
    expect(model.steps?.isDone).toBe(false);
    model.sawSteps();
    model.closeSteps();
    expect(model.steps?.isDone).toBe(false);
    await model.save(drafts.groomerPlan(drafts.groomerDraft(model.me!, model.book!, model.locations[0]!, ids()), model.book!), "groomer");
    expect(model.steps?.isDone).toBe(true);
    model.closeSteps();
    expect(model.steps).toBeUndefined();
  });

  it("a salon that is ready when Today opens never shows the steps", () => {
    const { model } = setup(ready);
    model.sawSteps();
    expect(model.steps).toBeUndefined();
  });

  it("only the save of the last step may open bookings", async () => {
    const { model } = setup({ ...ready, members: fresh.members });
    const last = model.save(drafts.groomerPlan(drafts.groomerDraft(model.me!, model.book!, model.locations[0]!, ids()), model.book!), "groomer");
    expect(model.mayOpenBookings).toBe(true);
    await last;
    const other = model.save([{ kind: "salon", salon: model.book!.salon }], "salon");
    expect(model.mayOpenBookings).toBe(false);
    await other;
    const first = setup(fresh).model;
    const hours = first.save(drafts.openingPlan(drafts.openingDraft(first.book!, first.locations[0]!, ids("o")), first.book!), "hours");
    expect(first.mayOpenBookings).toBe(false);
    await hours;
  });

  it("saved is said only after the server confirms, and once for each save", async () => {
    const { model } = setup(ready);
    const saving = model.save([retired], "serviceRetired", "Full groom");
    expect([model.working, model.saved]).toEqual(["serviceRetired", undefined]);
    await saving;
    expect(model.working).toBeUndefined();
    expect(model.saved).toMatchObject({ work: "serviceRetired", about: "Full groom", count: 1 });
    expect(model.book?.services[0]).toMatchObject({ isRetired: true, version: 2 });
    model.settle();
    expect(model.saved).toBeUndefined();
  });

  it("a second press while the first is on its way does nothing", async () => {
    const { model, api } = setup(ready);
    const first = model.save([retired], "serviceRetired");
    expect(await model.save([retired], "serviceRetired")).toBe("notSaved");
    await first;
    expect(api.received).toHaveLength(1);
  });

  it("a lost answer is sent again as the same try", async () => {
    const { model, api } = setup(ready);
    api.loseAnswer("service");
    expect(await model.save([retired], "serviceRetired")).toBe("notSaved");
    expect(model.trouble).toEqual({ work: "serviceRetired", failure: { kind: "noAnswer" }, isPartly: false });
    expect(setupNotice(model.trouble!)).toEqual({ head: "Not confirmed.", detail: "The server did not answer. Trying again cannot save it twice." });
    expect(await model.save([retired], "serviceRetired")).toBe("saved");
    expect(api.received.map((one) => one.key)).toEqual([api.received[0]?.key, api.received[0]?.key]);
    expect(model.book?.services[0]?.version).toBe(2);
  });

  it("a form about something someone else took away does not open", () => {
    const { model } = setup(ready);
    expect(model.has({ kind: "service", id: ready.services[0]!.id })).toBe(true);
    expect(model.has({ kind: "service" })).toBe(true);
    expect(model.has({ kind: "roles", memberId: ready.members[0]!.id })).toBe(true);
    expect(model.has({ kind: "hours" })).toBe(true);
    for (const kind of ["service", "charge", "agreement"]) expect(model.has({ kind, id: "gone" })).toBe(false);
    expect(model.has({ kind: "pay", memberId: "gone" })).toBe(false);
  });

  it("a save that stops halfway says so and sends only the rest", async () => {
    const { model, api } = setup({ ...ready, members: fresh.members });
    const draft = drafts.groomerDraft(model.me!, model.book!, model.locations[0]!, ids());
    api.fail("shifts", { kind: "offline" });
    expect(await model.save(drafts.groomerPlan(draft, model.book!), "groomer")).toBe("notSaved");
    expect(model.trouble).toMatchObject({ isPartly: true, failure: { kind: "offline" } });
    expect(setupNotice(model.trouble!).head).toBe("Partly saved.");
    api.succeed("shifts");
    expect(drafts.groomerPlan(draft, model.book!).map((change) => change.kind)).toEqual(["shifts", "performs"]);
    expect(await model.save(drafts.groomerPlan(draft, model.book!), "groomer")).toBe("saved");
    expect(api.received.map((one) => one.change.kind)).toEqual(["member", "shifts", "performs"]);
  });

  it("a change someone else made first is shown, not overwritten", async () => {
    const { model, api } = setup(ready);
    api.book_ = { ...ready, services: [{ ...groom, bathMinutes: 30, version: 2 }] };
    expect(await model.save([retired], "serviceRetired")).toBe("overtaken");
    expect(model.book?.services[0]).toMatchObject({ bathMinutes: 30, isRetired: false });
    expect(setupNotice(model.trouble!).head).toBe("Already changed.");
  });

  it("a week someone else saved first is shown, not overwritten", async () => {
    const { model, api } = setup(ready);
    const at = ready.locations[0]!;
    const theirs = at.hours.slice(0, 3);
    api.book_ = { ...ready, locations: [{ ...at, hours: theirs, version: 2 }] };
    const draft = drafts.hoursDraft(ready, at, ids());
    const mine = { ...draft, week: drafts.toggleDay(draft.week, 6) };
    expect(await model.save(drafts.hoursPlan(mine, model.book!), "hours")).toBe("overtaken");
    expect(model.book?.locations[0]?.hours).toEqual(theirs);
    expect(setupNotice(model.trouble!).head).toBe("Already changed.");
  });

  it("each step of a save names the version the step before it left", async () => {
    const { model, api } = setup({ ...ready, members: fresh.members });
    const draft = drafts.groomerDraft(model.me!, model.book!, model.locations[0]!, ids());
    expect(await model.save(drafts.groomerPlan(draft, model.book!), "groomer")).toBe("saved");
    expect(api.received.map(({ change }) => ("version" in change ? change.version : undefined))).toEqual([undefined, 2, 3]);
    expect(model.me?.version).toBe(4);
  });

  it("a session that ended goes back to sign-in", async () => {
    const { model, api, session } = setup(ready);
    api.fail("service", { kind: "signedOut" });
    await model.save([retired], "serviceRetired");
    expect(session.phase.kind).toBe("signedOut");
  });

  it("a new salon name reaches the rest of the app", async () => {
    const { model, session } = setup(ready);
    await model.save([{ kind: "salon", salon: { ...ready.salon, name: "Patitas Felices" } }], "salon");
    expect(session.person?.salons[0]?.businessName).toBe("Patitas Felices");
  });

  it("an owner who gives up the role can no longer change things", async () => {
    const second = member("m-2", { roles: fx.roles({ owner: true }) });
    const { model } = setup({ ...ready, members: [...ready.members, second] });
    expect(model.canEdit).toBe(true);
    await model.save(drafts.rolesPlan({ ...drafts.rolesDraft(model.me!), roles: fx.roles({ groomer: true }) }, model.book!), "roles");
    expect([model.canEdit, model.progress]).toEqual([false, undefined]);
  });
});

describe("inviting a person", () => {
  const invite = (model: ReturnType<typeof setup>["model"]) => {
    const draft = { ...drafts.inviteDraft(ready.locations[0]!, ids()), name: "Kiara Vega", email: "kiara@patitas.example" };
    return () => model.save(drafts.invitePlan(draft, model.book!), "invite", "Kiara Vega");
  };

  it("the email goes out last, once everything else is saved", async () => {
    const { model, api } = setup(ready);
    expect(await invite(model)()).toBe("saved");
    expect(api.received.map((one) => one.change.kind)).toEqual(["invite", "shifts", "performs", "invitation"]);
    expect(said(model)).toBe("Saved. An email tells Kiara Vega how to join.");
    expect(invitationText(model.team[1]!, model.zone)).toBe("Invited on Dec 24, 2026, has not joined yet");
  });

  it("when the email fails the person stays invited, and only the email is sent again", async () => {
    const { model, api } = setup(ready);
    const save = invite(model);
    api.fail("invitation", { kind: "unexpected", status: 503 });
    expect(await save()).toBe("notSaved");
    expect(model.trouble?.work).toBe("invitation");
    expect(setupNotice(model.trouble!)).toEqual({ head: "The email was not sent.", detail: "The invitation is saved. Try again in a moment." });
    expect(model.team[1]).toMatchObject({ name: "Kiara Vega", status: "invited", invitationSentAt: undefined });
    expect(invitationText(model.team[1]!, model.zone)).toBe("Invited, but no email was sent");
    api.succeed("invitation");
    expect(await save()).toBe("saved");
    expect(api.received.map((one) => one.change.kind)).toEqual(["invite", "shifts", "performs", "invitation"]);
  });

  it("a lost answer never claims the email failed, and trying again is the same try", async () => {
    const { model, api } = setup({ ...ready, members: [...ready.members, member("m-2", { status: "invited" })] });
    const send = () => model.save([{ kind: "invitation", memberId: "m-2" }], "invitation", "Kiara Vega");
    api.loseAnswer("invitation");
    expect(await send()).toBe("notSaved");
    expect(setupNotice(model.trouble!).head).toBe("Not confirmed.");
    expect(await send()).toBe("saved");
    expect(said(model)).toBe("Sent. An email tells Kiara Vega how to join.");
    expect(new Set(api.received.map((one) => one.key)).size).toBe(1);
  });

  it("someone who joined meanwhile is shown as joined", async () => {
    const { model, api } = setup({ ...ready, members: [...ready.members, member("m-2", { status: "invited" })] });
    api.book_ = { ...ready, members: [...ready.members, member("m-2")] };
    expect(await model.save([{ kind: "invitation", memberId: "m-2" }], "invitation", "Kiara Vega")).toBe("overtaken");
    expect(model.team[1]?.status).toBe("active");
  });
});

describe("removing a person", () => {
  it("coming visits keep a person on the team, with how many and when", async () => {
    const kiara = member("m-2");
    const { model, api } = setup({ ...ready, members: [...ready.members, kiara] });
    api.visits.set("m-2", { count: 3, nextDay: "2026-12-28" });
    expect(await model.remove(kiara)).toBe("notSaved");
    expect(setupNotice(model.trouble!)).toEqual({
      head: "Not removed.",
      detail: "Visits still to come: 3, the first on Dec 28, 2026. Give them to another groomer first.",
    });
    expect(model.team).toHaveLength(2);
  });

  it("a person without visits leaves the team", async () => {
    const kiara = member("m-2");
    const { model } = setup({ ...ready, members: [...ready.members, kiara] });
    expect(await model.remove(kiara)).toBe("saved");
    expect(model.team.map((one) => one.id)).toEqual(["m-1"]);
  });
});

describe("who sees what", () => {
  it("only an owner has the steps, and front desk keeps days off", () => {
    expect(setup(fresh).model.progress).toBeDefined();
    const desk = setup(fresh, fx.frontDesk).model;
    expect([desk.progress, desk.canEdit, desk.canPlanDaysOff]).toEqual([undefined, false, true]);
    expect(setup(fresh, fx.groomer).model.canPlanDaysOff).toBe(false);
  });

  it("a failed read keeps what was on screen", async () => {
    const { model, api } = setup(ready);
    api.fail("book", { kind: "offline" });
    await model.load();
    expect(model.failure).toEqual({ kind: "offline" });
    expect(model.book).toBe(ready);
  });

  it("days in a row with the same times share a line", () => {
    const day = (weekday: number, to = "17:00") => ({ weekday, from: "09:00", to });
    const lines = weekLines([1, 2, 3, 4, 5].map((weekday) => day(weekday)).concat(day(6, "13:00")));
    // The browser's formatter puts narrow spaces around the dash.
    expect(lines.map((line) => ({ ...line, times: line.times.replaceAll(/\s/g, " ") }))).toEqual([
      { days: "Monday to Friday", times: "9:00 AM – 5:00 PM" },
      { days: "Saturday", times: "9:00 AM – 1:00 PM" },
      { days: "Sunday", times: "Closed" },
    ]);
  });
});
