import { describe, expect, it } from "vitest";
import * as drafts from "@/core/setupDrafts";
import * as fx from "./fixtures";
import { fresh, groom, ids, member, ready, setup } from "./setupFixtures";
import { savedNotice, setupNotice, weekLines } from "@/core/setupWords";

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
    expect(savedNotice(model.saved!).detail).toBe("The salon can take bookings now.");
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
    expect(await model.save([retired], "serviceRetired")).toBe("saved");
    expect(api.received.map((one) => one.key)).toEqual([api.received[0]?.key, api.received[0]?.key]);
    expect(model.book?.services[0]?.version).toBe(2);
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
