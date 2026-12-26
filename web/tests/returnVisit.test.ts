import { describe, expect, it, vi } from "vitest";
import { BookingDrafts } from "@/core/bookingDrafts";
import { BookingModel, type BookingStart } from "@/core/bookingModel";
import { keptNotice, lastGroomerText, noDates, petTrouble, sendTitle, sinceLastText } from "@/core/bookingWords";
import { PlainMemory } from "@/core/memory";
import { usualChoice, weekChoices } from "@/core/returnVisit";
import { setLanguage } from "@/core/words";
import type { BookingScript } from "@/core/scriptedBooking";
import { at, calendar, exact, finished, friday, groom, kiaraBooks, newBooking, ortiz, rivera, rules, soniaBooks, thursday, window } from "./bookingFixtures";
import { salon as ownersSalon } from "./fixtures";

const plain = (text: string) => text.replace(/\s/g, " ");
const [max, coco] = rivera.pets as [(typeof rivera.pets)[0], (typeof rivera.pets)[0]];
const lastOfMax = finished();
const lastOfCoco = finished({ id: "a-coco", petId: "p-coco", petName: "Coco", groomer: { id: "m-2", name: "Sonia Rosario" }, services: [{ id: "s-2", name: rules.services[1]!.name, fromCents: 3000, toCents: 3500, isAddOn: false }] });
/** Six weeks after December 3. */
const thursdayInJanuary = "2027-01-14";

const next = (script: Partial<BookingScript> = {}, start: BookingStart = {}) =>
  newBooking({ customerId: "c-1", petId: "p-max", again: { visitId: "a-last" }, ...start }, { lastVisits: { "p-max": lastOfMax, "p-coco": lastOfCoco }, ...script });

describe("The weeks after the last visit", () => {
  it.each([
    ["2026-12-24", "2026-12-24", [4, 6, 8]],
    ["2026-11-26", "2026-12-24", ["soon", 6, 8]],
    ["2026-11-10", "2026-12-24", ["soon", 8]],
    ["2026-06-01", "2026-12-24", ["soon"]],
  ])("from %s, on %s", (last, today, choices) => expect(weekChoices(last, today)).toEqual(choices));

  it("starts at how often the pet comes, and at six weeks when nobody noted it", () => {
    expect(usualChoice([4, 6, 8], undefined)).toBe(6);
    expect(usualChoice([4, 6, 8], 3)).toBe(4);
    expect(usualChoice([4, 6, 8], 5)).toBe(6);
    expect(usualChoice([4, 6, 8], 12)).toBe(8);
    expect(usualChoice(["soon", 8], 4)).toBe("soon");
  });
});

describe("The next visit", () => {
  it("starts with the services, the groomer and the weeks, and books nothing by itself", async () => {
    const { model, booking } = await next();
    expect(model.pets.map((entry) => [entry.pet.name, entry.services])).toEqual([["Max", ["s-1", "s-3"]]]);
    expect(model.isSameAsLast(model.entry("p-max")!)).toBe(true);
    expect([model.weekChoices, model.weeks]).toEqual([[4, 6, 8], 6]);
    expect(booking.dayQuestions).toEqual([
      { locationId: "l-1", from: thursdayInJanuary, pets: [{ petId: "p-max", serviceIds: ["s-1", "s-3"], groomerId: "m-1", near: { time: "09:00", isWindow: false } }] },
    ]);
    expect(model.suitable?.days.map((day) => day.serviceDate)).toEqual(["2027-01-14", "2027-01-15", "2027-01-16"]);
    expect(model.chosenDate).toBeUndefined();
    expect(model.canSend).toBe(false);
    expect(booking.bookings).toEqual([]);
  });

  it("sends only what the next visit needs, and nothing that belonged to the last one", async () => {
    const { model, booking } = await next();
    await model.chooseDate("2027-01-15");
    expect(model.canSend).toBe(true);
    await model.send();
    const { id, ...sent } = booking.bookings[0]!.visit;
    expect(id).not.toBe("a-last");
    expect(sent).toEqual({ locationId: "l-1", petId: "p-max", serviceIds: ["s-1", "s-3"], groomerId: "m-1", serviceDate: "2027-01-15", dropOff: exact("2027-01-15", 9, 30) });
    // The confirmation reads what the server saved.
    expect(model.isDone).toBe(true);
    expect(model.entry("p-max")?.saved?.visit.dropOffFrom).toEqual(at("2027-01-15", 9, 30));
  });

  it("leaves the completed visit as it was", async () => {
    const { model, booking } = await next();
    const before = structuredClone(await booking.booked("a-last"));
    await model.chooseDate("2027-01-15");
    model.chooseTime("p-max", { groomer: { id: "m-2", name: "Sonia Rosario" }, dropOff: exact("2027-01-15", 13) });
    await model.send();
    expect(await booking.booked("a-last")).toEqual(before);
    expect(booking.changes).toEqual([]);
  });

  it("looks again when the weeks change, and an older answer does not count", async () => {
    const { model, booking } = await next();
    const release = booking.hold("suitableDays");
    const four = model.chooseWeeks(4);
    expect(model.isFindingDays).toBe(true);
    const eight = model.chooseWeeks(8);
    release();
    await Promise.all([four, eight]);
    expect(model.weeks).toBe(8);
    expect(model.suitable?.from).toBe("2027-01-28");
    expect(model.isFindingDays).toBe(false);
  });

  it("looks from tomorrow when all of the weeks have gone by", async () => {
    const { model, booking } = await next({ lastVisits: { "p-max": finished({ day: "2026-06-04" }) } });
    expect([model.weekChoices, model.weeks]).toEqual([["soon"], "soon"]);
    expect(booking.dayQuestions[0]?.from).toBe(friday);
  });

  it("shows every time of the chosen date, and any other day", async () => {
    const { model, booking } = await next();
    await model.chooseDate("2027-01-15");
    await model.showTimes();
    expect(booking.questions.at(-1)).toMatchObject({ serviceDate: "2027-01-15", serviceIds: ["s-1", "s-3"] });
    // The groomer of the last visit comes first, although Max usually sees Sonia.
    expect(model.entry("p-max")?.open?.groomers.map((one) => one.groomer.id)).toEqual(["m-1", "m-2"]);
    expect(model.firstGroomer(model.entry("p-max")!)).toEqual({ id: "m-1", isUsual: false });
    model.chooseTime("p-max", { groomer: { id: "m-2", name: "Sonia Rosario" }, dropOff: exact("2027-01-15", 13) });
    expect(model.placeOn(model.suitable!.days[1]!, "p-max")?.dropOff).toEqual(exact("2027-01-15", 13));

    await model.lookForDay();
    expect([model.suggestsDates, model.day]).toEqual([false, "2027-01-15"]);
    await model.chooseDay("2027-02-02");
    expect(booking.questions.at(-1)?.serviceDate).toBe("2027-02-02");
    await model.showDates();
    expect([model.suggestsDates, model.chosenDate]).toEqual([true, undefined]);
  });

  it("says when the salon stopped offering a service, and leaves it out", async () => {
    const { model } = await next({ rules: { ...rules, services: rules.services.slice(0, 2) } });
    const entry = model.entry("p-max")!;
    expect(entry.services).toEqual(["s-1"]);
    expect(model.sinceLast(entry).map(sinceLastText)).toEqual(["The salon no longer offers Nail trim. You can choose another service."]);
  });

  it("says when a service has no price for the pet's size, and leaves it out", async () => {
    const { model } = await next({ lastVisits: { "p-coco": finished({ id: "a-coco", petId: "p-coco", petName: "Coco" }) } }, { petId: "p-coco", again: {} });
    const entry = model.entry("p-coco")!;
    expect(entry.services).toEqual(["s-1"]);
    expect(model.sinceLast(entry).map(sinceLastText)).toEqual(["Nail trim has no price for a pet this size. You can choose another service."]);
  });

  it("takes the price of today, and says that it changed", async () => {
    const dearer = { ...groom, prices: { small: { fromCents: 5000, toCents: 5000 } } };
    const { model } = await next({ rules: { ...rules, services: [dearer, ...rules.services.slice(1)] } });
    const entry = model.entry("p-max")!;
    expect(model.sinceLast(entry).map(sinceLastText).map(plain)).toEqual([expect.stringMatching(/^Full groom was \$45\.00.+\$60\.00 and is now \$50\.00\.$/)]);
    expect(entry.quote?.price).toEqual({ fromCents: 6000, toCents: 6000 });
    setLanguage("es");
    expect(plain(sinceLastText(model.sinceLast(entry)[0]!))).toBe("Grooming completo costaba de $45.00 a $60.00 y ahora cuesta $50.00.");
    setLanguage("en");
  });

  it.each([
    ["left the salon", [soniaBooks], "Kiara Vega no longer works here. These dates are with another groomer."],
    ["stopped doing a service", [{ ...kiaraBooks, serviceIds: ["s-1"] }, soniaBooks], "Kiara Vega does not do all of these services. These dates are with another groomer."],
  ])("offers another groomer when the last one %s, and says so", async (_, groomers, words) => {
    const { model, booking } = await next({ rules: { ...rules, groomers } });
    expect(lastGroomerText(model.groomerOfLast(model.entry("p-max")!)!)).toBe(words);
    expect(booking.dayQuestions[0]?.pets[0]).not.toHaveProperty("groomerId");
    expect(model.suitable?.days[0]?.places[0]?.groomer.id).toBe("m-2");
  });

  it("says who has no time and until when it looked, and looks with any groomer", async () => {
    const { model, booking } = await next({ rules: { ...rules, groomers: [{ ...kiaraBooks, shifts: [] }, soniaBooks] } });
    expect(model.suitable?.days).toEqual([]);
    expect(noDates(model)).toBe("Kiara Vega has no open time from Thursday, January 14 to Wednesday, February 10.");
    await model.chooseAnyGroomer(true);
    expect(booking.dayQuestions.at(-1)?.pets[0]).not.toHaveProperty("groomerId");
    expect(model.suitable?.days).toHaveLength(3);
  });

  it("books two pets again together on one day, or one alone", async () => {
    const { model, booking } = await next();
    await model.toggle(coco);
    expect(model.entry("p-coco")).toMatchObject({ isAgain: true, services: ["s-2"] });
    expect(booking.dayQuestions.at(-1)?.pets.map((pet) => [pet.petId, pet.groomerId])).toEqual([
      ["p-max", "m-1"],
      ["p-coco", "m-2"],
    ]);
    await model.chooseDate("2027-01-14");
    expect(sendTitle(model)).toBe("Book 2 pets");
    await model.send();
    expect(booking.bookings.map((one) => [one.visit.petId, one.visit.serviceDate, one.visit.groomerId])).toEqual([
      ["p-max", "2027-01-14", "m-1"],
      ["p-coco", "2027-01-14", "m-2"],
    ]);
    expect(new Set(booking.bookings.map((one) => one.visit.groupId)).size).toBe(1);
  });

  it("says that the last visit could not be read, and reads it again", async () => {
    const made = calendar({ lastVisits: { "p-max": lastOfMax } });
    made.booking.fail("booked", { kind: "offline" });
    const model = new BookingModel(made.session, ownersSalon, { now: made.clock.read, customerId: "c-1", petId: "p-max", again: { visitId: "a-last" } });
    await model.load();
    expect(model.entry("p-max")?.readFailure).toEqual({ kind: "offline" });
    made.booking.succeed("booked");
    await model.readTimes("p-max");
    expect(model.entry("p-max")).toMatchObject({ isAgain: true, services: ["s-1", "s-3"] });
  });

  it("says so and looks for others when the groomer leaves the salon while the page is open", async () => {
    const { model, booking } = await next();
    booking.script = { ...booking.script, rules: { ...rules, groomers: rules.groomers.filter((one) => one.id !== "m-1") } };
    await model.chooseWeeks(8);
    expect(booking.dayQuestions.slice(-2).map((question) => question.pets[0]!.groomerId)).toEqual(["m-1", undefined]);
    expect(lastGroomerText(model.groomerOfLast(model.entry("p-max")!)!)).toBe("Kiara Vega no longer works here. These dates are with another groomer.");
    expect(model.suitable?.days[0]?.places[0]?.groomer.id).toBe("m-2");
    expect(model.daysFailure).toBeUndefined();
    expect(model.isFindingDays).toBe(false);
  });

  it("says why no date could be read, with the services as they are offered now", async () => {
    const { model, booking } = await next();
    booking.fail("suitableDays", { kind: "booking", reason: "serviceRetired" });
    await model.chooseWeeks(4);
    expect(model.daysFailure).toEqual({ kind: "booking", reason: "serviceRetired" });
    booking.succeed("suitableDays");
    booking.script = { ...booking.script, rules: { ...rules, services: rules.services.slice(0, 2) } };
    await model.tryDaysAgain();
    expect(model.entry("p-max")?.services).toEqual(["s-1"]);
    expect(model.suitable?.days).toHaveLength(3);
  });
});

describe("The services of a next visit", () => {
  it("are let go of all at once, and the page goes on with its dates", async () => {
    const { model, booking } = await next();
    await model.chooseDate("2027-01-15");
    await model.toggleAgain("p-max");
    expect(model.entry("p-max")).toMatchObject({ services: [], isAgain: true, choice: undefined });
    expect([model.suggestsDates, model.weeks, model.suitable, model.canSend]).toEqual([true, 6, undefined, false]);
    await model.toggleAgain("p-max");
    expect(model.entry("p-max")?.services).toEqual(["s-1", "s-3"]);
    expect(model.suitable?.days).toHaveLength(3);
    expect(booking.bookings).toEqual([]);
  });

  it("change the other times of the day that is chosen, and not the date", async () => {
    const { model, booking } = await next();
    await model.chooseDate("2027-01-15");
    await model.showTimes();
    await model.toggleService("p-max", "s-3");
    expect([model.chosenDate, model.showsTimes]).toEqual(["2027-01-15", true]);
    expect(booking.questions.at(-1)).toMatchObject({ serviceDate: "2027-01-15", serviceIds: ["s-1"] });
  });
});

describe("Same as last time, in a new appointment", () => {
  it("is offered for a pet with a completed visit, and changes nothing until it is pressed", async () => {
    const { model, booking } = await newBooking({}, { lastVisits: { "p-max": lastOfMax } });
    await model.choose(rivera);
    await model.toggle(max);
    expect(model.entry("p-max")).toMatchObject({ services: [], last: { serviceDate: "2026-12-03" } });
    expect(booking.dayQuestions).toEqual([]);
    await model.toggleAgain("p-max");
    expect(model.entry("p-max")?.services).toEqual(["s-1", "s-3"]);
    expect(model.suggestsDates).toBe(true);
    // Let go of again, the services stay and the day comes back.
    await model.toggleAgain("p-max");
    expect(model.entry("p-max")?.services).toEqual(["s-1", "s-3"]);
    expect([model.suggestsDates, model.day]).toEqual([false, thursday]);
  });

  it("does without when the last visit cannot be read", async () => {
    const made = calendar({ lastVisits: { "p-nala": lastOfMax } });
    made.booking.fail("lastVisit", { kind: "offline" });
    const model = new BookingModel(made.session, ownersSalon, { now: made.clock.read });
    await model.load();
    await model.choose(ortiz);
    expect(model.entry("p-nala")).toMatchObject({ last: undefined, readFailure: undefined });
    expect(model.servicesFor("p-nala")).toHaveLength(3);
  });

  it("keeps the day that was chosen for another pet", async () => {
    const { model } = await newBooking({}, { lastVisits: { "p-coco": lastOfCoco } });
    await model.choose(rivera);
    await model.toggle(max);
    await model.toggleService("p-max", "s-1");
    model.chooseTime("p-max", { groomer: { id: "m-1", name: "Kiara Vega" }, dropOff: exact(thursday, 13) });
    await model.toggle(coco);
    await model.toggleAgain("p-coco");
    expect(model.suggestsDates).toBe(false);
    expect(model.entry("p-max")?.choice?.dropOff).toEqual(exact(thursday, 13));
    expect(model.entry("p-coco")?.open).toBeDefined();
  });

  it("only fills in the services of a pet that is already here", async () => {
    const { model, booking } = await newBooking({ purpose: "walkIn" }, { lastVisits: { "p-max": lastOfMax } });
    await model.choose(rivera);
    await model.toggle(max);
    await model.toggleAgain("p-max");
    expect(model.entry("p-max")?.services).toEqual(["s-1", "s-3"]);
    expect(booking.dayQuestions).toEqual([]);
    expect(model.day).toBe(thursday);
  });
});

describe("A booking that was left", () => {
  const luna = { customerId: "c-1", petId: "p-max" };
  /** The same device and the same server, after the page was closed. */
  async function reopened(made: Awaited<ReturnType<typeof newBooking>>, start: BookingStart = luna) {
    const model = new BookingModel(made.session, ownersSalon, { now: made.clock.read, pause: () => Promise.resolve(), ...start });
    await model.load();
    return model;
  }

  it("is offered again and not used silently", async () => {
    const made = await newBooking(luna);
    await made.model.toggleService("p-max", "s-1");
    await made.model.chooseDay(friday);
    made.model.chooseTime("p-max", { groomer: { id: "m-1", name: "Kiara Vega" }, dropOff: exact(friday, 13) });

    const model = await reopened(made);
    expect(model.entry("p-max")?.services).toEqual([]);
    expect(model.entry("p-max")?.choice).toBeUndefined();
    expect(plain(Object.values(keptNotice(model.entry("p-max")!, model)!).join(" "))).toBe("You left an appointment for Max unfinished. Friday, December 25, 1:00 PM with Kiara Vega");
    await model.useKept("p-max");
    expect(model.day).toBe(friday);
    expect(model.entry("p-max")).toMatchObject({ services: ["s-1"], kept: undefined, choice: { groomer: { id: "m-1" }, dropOff: exact(friday, 13) } });
    await model.send();
    expect(model.isDone).toBe(true);
    // Once it is booked there is nothing to go on with.
    expect((await reopened(made)).entry("p-max")?.kept).toBeUndefined();
  });

  /** Max with a groom on Friday at 13:00, chosen and not sent. */
  async function chosen() {
    const made = await newBooking(luna);
    await made.model.toggleService("p-max", "s-1");
    await made.model.chooseDay(friday);
    made.model.chooseTime("p-max", { groomer: { id: "m-1", name: "Kiara Vega" }, dropOff: exact(friday, 13) });
    return made;
  }

  it("is what was chosen last: another day, without the time of the day before", async () => {
    const made = await chosen();
    await made.model.chooseDay(thursday);
    const model = await reopened(made);
    expect(plain(Object.values(keptNotice(model.entry("p-max")!, model)!).join(" "))).toBe("You left an appointment for Max unfinished. Thursday, December 24");
    await model.useKept("p-max");
    expect(model.day).toBe(thursday);
    expect(model.entry("p-max")).toMatchObject({ services: ["s-1"], choice: undefined });
  });

  it("is what was chosen last: other services, with the time only when it still holds", async () => {
    const made = await chosen();
    await made.model.toggleService("p-max", "s-3");
    const held = await reopened(made);
    await held.useKept("p-max");
    expect(held.entry("p-max")).toMatchObject({ services: ["s-1", "s-3"], choice: { dropOff: exact(friday, 13) } });

    const other = await chosen();
    other.booking.take("m-1", exact(friday, 13));
    await other.model.toggleService("p-max", "s-3");
    const model = await reopened(other);
    const kept = model.entry("p-max")?.kept;
    expect([kept?.services, kept?.day, kept?.time]).toEqual([["s-1", "s-3"], friday, undefined]);
    await model.useKept("p-max");
    expect([model.day, model.entry("p-max")?.choice]).toEqual([friday, undefined]);
  });

  it("does not keep the earlier time when it was closed before the server answered", async () => {
    const made = await chosen();
    const release = made.booking.hold("openTimes");
    const reading = made.model.toggleService("p-max", "s-3");
    const kept = (await reopened(made)).entry("p-max")?.kept;
    expect([kept?.services, kept?.day, kept?.time]).toEqual([["s-1", "s-3"], friday, undefined]);
    release();
    await reading;
  });

  it("is gone when every service was let go of", async () => {
    const made = await chosen();
    await made.model.toggleService("p-max", "s-1");
    expect((await reopened(made)).entry("p-max")?.kept).toBeUndefined();
  });

  it("goes on with a next visit and its weeks", async () => {
    const script = { lastVisits: { "p-max": lastOfMax } };
    const made = await newBooking({ ...luna, again: {} }, script);
    await made.model.chooseWeeks(8);
    const model = await reopened(made, { ...luna, again: {} });
    expect(model.weeks).toBe(6);
    await model.useKept("p-max");
    expect([model.weeks, model.suitable?.from]).toEqual([8, "2027-01-28"]);
  });

  it("says when its time is no longer open", async () => {
    const made = await newBooking(luna);
    await made.model.toggleService("p-max", "s-1");
    made.model.chooseTime("p-max", { groomer: { id: "m-1", name: "Kiara Vega" }, dropOff: exact(thursday, 13) });
    made.booking.take("m-1", exact(thursday, 13));
    const model = await reopened(made);
    await model.useKept("p-max");
    expect(model.entry("p-max")?.choice).toBeUndefined();
    expect(petTrouble(model.entry("p-max")!)?.detail).toBe("That time just filled. Choose another time.");
  });

  it("says that a try with a lost answer was saved, and a new booking is a new one", async () => {
    const made = await newBooking(luna);
    await made.model.toggleService("p-max", "s-1");
    made.model.chooseTime("p-max", { groomer: { id: "m-1", name: "Kiara Vega" }, dropOff: exact(thursday, 13) });
    made.booking.loseAnswers(1);
    await made.model.send();
    expect(petTrouble(made.model.entry("p-max")!)?.head).toBe("Not sure Max is booked.");

    const model = await reopened(made);
    const entry = model.entry("p-max")!;
    expect(entry.bookedBefore?.dropOffFrom).toEqual(at(thursday, 13));
    expect(entry.kept).toBeUndefined();
    expect(entry.visitId).not.toBe(made.model.entry("p-max")?.visitId);
  });

  it("can never book twice when nobody can say what became of the first try", async () => {
    const made = await newBooking(luna);
    await made.model.toggleService("p-max", "s-1");
    made.model.chooseTime("p-max", { groomer: { id: "m-1", name: "Kiara Vega" }, dropOff: exact(thursday, 13) });
    made.booking.loseAnswers(1);
    await made.model.send();
    made.booking.fail("booked", { kind: "noAnswer" });
    const model = await reopened(made);
    expect(model.entry("p-max")?.visitId).toBe(made.model.entry("p-max")?.visitId);
    made.booking.succeed("booked");
    // The person does not take up the old one, and chooses another time.
    await model.toggleService("p-max", "s-1");
    model.chooseTime("p-max", { groomer: { id: "m-2", name: "Sonia Rosario" }, dropOff: window(thursday) });
    await model.send();
    expect(model.entry("p-max")?.wasSavedBefore).toBe(true);
    expect(model.entry("p-max")?.saved?.visit.dropOffFrom).toEqual(at(thursday, 13));
    expect((await made.booking.visits(thursday, thursday)).filter((one) => one.visit.petId === "p-max")).toHaveLength(1);
  });

  it("keeps one that was sent, however many were left after it", () => {
    const drafts = new BookingDrafts(new PlainMemory(), "b-1", "m-1", () => at(thursday, 9));
    drafts.keep("p-sent", { visitId: "v-sent", isSent: true, services: [], isAgain: false });
    for (let count = 0; count < 30; count += 1) drafts.keep(`p-${count}`, { visitId: `v-${count}`, isSent: false, services: [], isAgain: false });
    expect(drafts.read("p-sent")?.visitId).toBe("v-sent");
    expect([drafts.read("p-9"), drafts.read("p-29")?.visitId]).toEqual([undefined, "v-29"]);
  });

  it("belongs to one person at one salon, lasts a week and names nobody", () => {
    const memory = new PlainMemory();
    const write = vi.spyOn(memory, "write");
    let now = at(thursday, 9);
    const mine = new BookingDrafts(memory, "b-1", "m-1", () => now);
    mine.keep("p-max", { visitId: "v-1", isSent: false, services: ["s-1"], isAgain: false, time: { locationId: "l-1", serviceDate: friday, groomerId: "m-1", dropOff: window(friday) } });
    expect(write.mock.calls[0]?.[1]).not.toMatch(/Max|Rivera|Kiara/);
    expect(mine.read("p-max")?.time?.dropOff).toEqual(window(friday));
    expect(new BookingDrafts(memory, "b-1", "m-2", () => now).read("p-max")).toBeUndefined();
    expect(new BookingDrafts(memory, "b-2", "m-1", () => now).read("p-max")).toBeUndefined();
    now = at("2027-01-01", 9);
    expect(mine.read("p-max")).toBeUndefined();
    memory.write("bookingDrafts.b-1.m-1", "{ not a draft");
    expect(mine.read("p-max")).toBeUndefined();
  });
});
