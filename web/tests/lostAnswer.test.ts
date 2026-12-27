import { describe, expect, it } from "vitest";
import { BookingModel, type BookingStart, type TimeChoice } from "@/core/bookingModel";
import { petTrouble } from "@/core/bookingWords";
import type { VisitStatus } from "@/core/salon";
import { at, exact, finished, friday, newBooking, rivera, thursday, window } from "./bookingFixtures";
import { salon as ownersSalon } from "./fixtures";

type Made = Awaited<ReturnType<typeof newBooking>>;
const [max, coco] = rivera.pets as [(typeof rivera.pets)[0], (typeof rivera.pets)[0]];
const forMax = { customerId: "c-1", petId: "p-max" };
const kiara = { id: "m-1", name: "Kiara Vega" };
const sonia = { id: "m-2", name: "Sonia Rosario" };
const atOne: TimeChoice = { groomer: kiara, dropOff: exact(thursday, 13) };
const earlier: TimeChoice = { groomer: kiara, dropOff: exact(thursday, 9, 30) };

/** The same device and the same server, after the page was closed. */
async function reopened(made: Made, start: BookingStart = forMax) {
  const model = new BookingModel(made.session, ownersSalon, { now: made.clock.read, pause: () => Promise.resolve(), ...start });
  await model.load();
  return model;
}

/** Max is booked for Thursday at 13:00. The server saved it, and its answer never came. */
async function lost(start: BookingStart = forMax): Promise<Made & { first: string }> {
  const made = await newBooking(start);
  await made.model.toggleService("p-max", "s-1");
  made.model.chooseTime("p-max", atOne);
  made.booking.loseAnswers(1);
  await made.model.send();
  return { ...made, first: made.booking.bookings[0]!.visit.id };
}

/** The visits of Max that still stand, on every day a test books. */
const standing = async ({ booking }: Made, petId = "p-max") =>
  (await booking.visits(thursday, "2027-03-01")).filter(({ visit }) => visit.petId === petId && visit.status !== "cancelled" && visit.status !== "no_show").map(({ visit }) => visit.id);

describe("After an answer that never came, a changed choice", () => {
  const changes: [string, (model: BookingModel) => unknown][] = [
    ["another time", (model) => model.chooseTime("p-max", earlier)],
    ["another day", (model) => model.chooseDay(friday)],
    ["another service", (model) => model.toggleService("p-max", "s-3")],
  ];
  it.each(changes)("%s still leaves it open whether the pet is booked, and the page says so", async (_, change) => {
    const made = await lost();
    await change(made.model);
    expect(petTrouble(made.model.entry("p-max")!)?.head).toBe("Could not confirm that Max is booked.");
    const entry = (await reopened(made)).entry("p-max")!;
    expect(entry.bookedBefore?.id).toBe(made.first);
    expect(entry.kept).toBeUndefined();
  });

  it("never becomes a second visit, whatever is changed, let go of or reopened while the server cannot say", async () => {
    const made = await lost();
    made.model.chooseTime("p-max", earlier);
    made.booking.fail("booked", { kind: "noAnswer" });
    const model = await reopened(made);
    expect(model.entry("p-max")?.visitId).toBe(made.first);
    await model.useKept("p-max");
    await model.toggle(max);
    await model.toggle(max);
    expect(model.entry("p-max")?.visitId).toBe(made.first);
    await model.toggleService("p-max", "s-1");
    await model.chooseDay(friday);
    model.chooseTime("p-max", { groomer: kiara, dropOff: exact(friday, 13) });
    made.booking.succeed("booked");
    await model.send();
    expect(await standing(made)).toEqual([made.first]);
    expect(model.entry("p-max")).toMatchObject({ wasSavedBefore: true, saved: { visit: { dropOffFrom: at(thursday, 13) } } });
  });

  it("is not forgotten when the pet is let go of before its file is read", async () => {
    const made = await lost();
    const model = await reopened(made, { customerId: "c-1" });
    const release = made.booking.hold("petFile");
    const reading = model.toggle(max);
    await model.toggle(max);
    release();
    await reading;
    await model.toggle(max);
    expect(model.entry("p-max")?.bookedBefore?.id).toBe(made.first);
  });

  it("stays open when the server refuses the next try before it looks at the visit", async () => {
    const made = await lost();
    made.model.chooseTime("p-max", earlier);
    made.booking.fail("book", { kind: "refused", reason: "ownerNeeded" });
    await made.model.send();
    expect(petTrouble(made.model.entry("p-max")!)?.head).toBe("Could not confirm that Max is booked.");
    expect((await reopened(made)).entry("p-max")?.bookedBefore?.id).toBe(made.first);
  });

  it("is a new booking once the server has said no", async () => {
    const made = await newBooking(forMax);
    await made.model.toggleService("p-max", "s-1");
    made.model.chooseTime("p-max", atOne);
    made.booking.refuse("p-max", "petNotBookable");
    await made.model.send();
    expect(petTrouble(made.model.entry("p-max")!)?.head).toBe("Max is not booked.");
    expect(made.model.entry("p-max")?.mayBeSaved).toBe(false);
  });

  it("holds for each of several pets", async () => {
    // Max's answer comes, and the one after it does not.
    const made = await newBooking();
    made.booking.loseAnswers(1, { after: 1 });
    await made.model.choose(rivera);
    for (const pet of [max, coco]) await made.model.toggle(pet);
    await made.model.toggleService("p-max", "s-1");
    await made.model.toggleService("p-coco", "s-1");
    made.model.chooseTime("p-max", atOne);
    made.model.chooseTime("p-coco", { groomer: sonia, dropOff: exact(thursday, 13) });
    await made.model.send();
    expect(made.model.entry("p-max")?.saved).toBeDefined();
    made.model.chooseTime("p-coco", { groomer: sonia, dropOff: exact(thursday, 9, 30) });
    const model = await reopened(made, { customerId: "c-1", petId: "p-coco" });
    expect(model.entry("p-coco")?.bookedBefore?.dropOffFrom).toEqual(at(thursday, 13));
    expect(await standing(made, "p-coco")).toHaveLength(1);
  });

  it("holds for a pet at the counter", async () => {
    const start = { ...forMax, purpose: "walkIn" as const };
    const made = await newBooking(start);
    await made.model.toggleService("p-max", "s-1");
    made.booking.loseAnswers(1);
    await made.model.send();
    await made.model.toggleService("p-max", "s-3");
    const model = await reopened(made, start);
    expect(model.entry("p-max")?.bookedBefore?.id).toBe(made.booking.bookings[0]?.visit.id);
  });

  it("holds for a next visit", async () => {
    const start = { ...forMax, again: { visitId: "a-last" } };
    const made = await newBooking(start, { lastVisits: { "p-max": finished() } });
    await made.model.chooseDate("2027-01-15");
    made.booking.loseAnswers(1);
    await made.model.send();
    await made.model.chooseWeeks(8);
    expect(petTrouble(made.model.entry("p-max")!)?.head).toBe("Could not confirm that Max is booked.");
    expect((await reopened(made, start)).entry("p-max")?.bookedBefore?.dropOffFrom).toEqual(at("2027-01-15", 9, 30));
  });
});

describe("A visit that turned out to be saved and does not stand any more", () => {
  const over: VisitStatus[] = ["cancelled", "no_show"];

  it.each(over)("is not called booked when the page opens again: %s", async (status) => {
    const made = await lost();
    made.booking.setStatus(made.first, status);
    const model = await reopened(made);
    const entry = model.entry("p-max")!;
    expect(entry.bookedBefore).toBeUndefined();
    expect(entry.visitId).not.toBe(made.first);
    // What was chosen is offered again, and becomes a visit of its own.
    expect(entry.kept?.visitId).toBe(entry.visitId);
    await model.useKept("p-max");
    await model.send();
    expect(model.isDone).toBe(true);
    expect(await standing(made)).toEqual([entry.visitId]);
  });

  it.each(over)("is booked anew at the time that was chosen after it: %s", async (status) => {
    const made = await lost();
    made.booking.setStatus(made.first, status);
    made.model.chooseTime("p-max", earlier);
    await made.model.send();
    const entry = made.model.entry("p-max")!;
    expect(made.model.isDone).toBe(true);
    expect(entry.saved?.visit).toMatchObject({ status: "scheduled", dropOffFrom: at(thursday, 9, 30) });
    expect(entry.wasSavedBefore).toBe(false);
    expect(await standing(made)).toEqual([entry.saved?.visit.id]);
    expect(made.saved.map((visit) => visit.status)).toEqual(["scheduled"]);
  });

  it.each(over)("is booked anew by trying again, although the server repeats its first answer: %s", async (status) => {
    const made = await lost();
    made.booking.setStatus(made.first, status);
    await made.model.send();
    expect(made.model.isDone).toBe(true);
    expect(await standing(made)).toEqual([made.model.entry("p-max")?.saved?.visit.id]);
    expect(made.model.entry("p-max")?.saved?.visit.id).not.toBe(made.first);
  });

  it.each<VisitStatus>(["cancelled", "no_show", "scheduled"])("is not called booked while the visit cannot be read, whatever became of it: %s", async (status) => {
    const made = await lost();
    if (status !== "scheduled") made.booking.setStatus(made.first, status);
    made.booking.fail("booked", { kind: "noAnswer" });
    await made.model.send();
    const entry = made.model.entry("p-max")!;
    expect(made.model.isDone).toBe(false);
    expect(entry.saved).toBeUndefined();
    expect(petTrouble(entry)?.head).toBe("Could not confirm that Max is booked.");
    expect(made.saved).toEqual([]);
    // The household cannot be left, and the same try goes again.
    expect([made.model.canLeaveHousehold, entry.visitId, made.model.canSend]).toEqual([false, made.first, true]);
    made.booking.succeed("booked");
    await made.model.send();
    const saved = made.model.entry("p-max")!.saved!.visit;
    expect([made.model.isDone, saved.status, saved.id === made.first]).toEqual([true, "scheduled", status === "scheduled"]);
    expect(await standing(made)).toEqual([saved.id]);
  });

  it("shows where a visit stands now when it was moved meanwhile", async () => {
    const made = await lost();
    await made.booking.change({ kind: "move", serviceDate: friday, dropOff: exact(friday, 13), groomerId: "m-1" }, made.first, "b-1", { key: "their-move", at: at(thursday, 8) });
    await made.model.send();
    expect(made.model.entry("p-max")?.saved?.visit).toMatchObject({ id: made.first, dropOffFrom: at(friday, 13) });
  });

  it("is not called checked in when it was called off after a check-in whose answer was lost", async () => {
    const made = await newBooking({ ...forMax, purpose: "walkIn" });
    await made.model.toggleService("p-max", "s-1");
    made.salon.loseAnswers(1);
    await made.model.send();
    const first = made.booking.bookings[0]!.visit.id;
    made.booking.setStatus(first, "cancelled");
    await made.model.send();
    const saved = made.model.entry("p-max")?.saved?.visit;
    expect([made.model.isDone, saved?.status, saved?.id === first]).toEqual([true, "checked_in", false]);
  });

  it("says why when the new one cannot be booked, and not that it is booked", async () => {
    const made = await lost();
    made.booking.setStatus(made.first, "cancelled");
    made.booking.take("m-1", exact(thursday, 13));
    await made.model.send();
    expect(made.model.isDone).toBe(false);
    expect(petTrouble(made.model.entry("p-max")!)?.head).toBe("Max needs a new time.");
    expect(await standing(made)).toEqual([]);
  });

  it("counts as booked when the pet came and went: the try is not made a second time", async () => {
    const made = await lost();
    made.booking.setStatus(made.first, "completed");
    expect((await reopened(made)).entry("p-max")?.bookedBefore?.id).toBe(made.first);
    made.model.chooseTime("p-max", earlier);
    await made.model.send();
    expect(made.model.entry("p-max")).toMatchObject({ wasSavedBefore: true, saved: { visit: { id: made.first } } });
    expect(await standing(made)).toEqual([made.first]);
  });

  it("is booked again for a pet at the counter, and that one is checked in", async () => {
    const made = await newBooking({ ...forMax, purpose: "walkIn" });
    await made.model.toggleService("p-max", "s-1");
    made.salon.fail("apply", { kind: "offline" });
    await made.model.send();
    const first = made.booking.bookings[0]!.visit.id;
    expect(petTrouble(made.model.entry("p-max")!)?.head).toBe("Max is booked, not checked in.");
    made.booking.setStatus(first, "cancelled");
    made.salon.succeed("apply");
    await made.model.send();
    const saved = made.model.entry("p-max")?.saved?.visit;
    expect(made.model.isDone).toBe(true);
    expect(saved).toMatchObject({ status: "checked_in" });
    expect(saved?.id).not.toBe(first);
    expect(await standing(made)).toEqual([saved?.id]);
  });

  it("goes on for the pet it belonged to, and leaves the others as they are", async () => {
    const made = await newBooking();
    await made.model.choose(rivera);
    for (const pet of [max, coco]) await made.model.toggle(pet);
    await made.model.toggleService("p-max", "s-1");
    await made.model.toggleService("p-coco", "s-1");
    made.model.chooseTime("p-max", atOne);
    made.model.chooseTime("p-coco", { groomer: sonia, dropOff: window(thursday) });
    made.booking.loseAnswers(1);
    await made.model.send();
    made.booking.setStatus(made.booking.bookings[0]!.visit.id, "cancelled");
    await made.model.send();
    expect(made.model.isDone).toBe(true);
    expect([(await standing(made)).length, (await standing(made, "p-coco")).length]).toEqual([1, 1]);
  });
});
