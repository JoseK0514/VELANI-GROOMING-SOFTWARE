import { describe, expect, it, vi } from "vitest";
import type { DropOff } from "@/core/booking";
import { duration, sendTitle, timeOf } from "@/core/bookingWords";
import { setLanguage } from "@/core/words";
import { at, exact, friday, newBooking, ortiz, rivera, rules, thursday, window } from "./bookingFixtures";
import { after, frontDesk, groomer } from "./fixtures";

const kiara = { id: "m-1", name: "Kiara Vega" };
const sonia = { id: "m-2", name: "Sonia Rosario" };
const [max, coco] = rivera.pets as [(typeof rivera.pets)[0], (typeof rivera.pets)[0]];

/** Times are written with spaces that do not break. */
const plain = (text: string) => text.replace(/\s/g, " ");

/** Max and Coco, each with a service and the same window with a groomer of their own. */
async function both(...start: Parameters<typeof newBooking>) {
  const made = await newBooking(...start);
  const { model } = made;
  await model.choose(rivera);
  await model.toggle(max);
  await model.toggle(coco);
  await model.toggleService(max.id, "s-1");
  await model.toggleService(coco.id, "s-1");
  model.chooseTime(max.id, { groomer: sonia, dropOff: window(thursday) });
  model.chooseTime(coco.id, { groomer: kiara, dropOff: window(thursday) });
  return made;
}

describe("New booking", () => {
  it("lists households, and searches as the person types", async () => {
    const { model, booking } = await newBooking();
    await Promise.resolve();
    await model.find("");
    expect(model.households?.map((one) => one.name)).toEqual(["Rivera", "Ortiz"]);
    const first = model.find("na");
    const second = model.find("nala");
    await Promise.all([first, second]);
    expect(booking.searches).not.toContain("na");
    expect(model.households?.map((one) => one.name)).toEqual(["Ortiz"]);
  });

  it("keeps what the person typed while the salon's rules were read", async () => {
    const { model } = await newBooking();
    const reading = model.load();
    const typing = model.find("nala");
    await Promise.all([reading, typing]);
    await vi.waitFor(() => expect(model.isSearching).toBe(false));
    expect(model.search).toBe("nala");
    expect(model.households?.map((one) => one.name)).toEqual(["Ortiz"]);
  });

  it("chooses the only pet of a household, and none of several", async () => {
    const { model } = await newBooking();
    await model.choose(ortiz);
    expect(model.pets.map((entry) => entry.pet.name)).toEqual(["Nala"]);
    await model.choose(rivera);
    expect(model.pets).toEqual([]);
    expect(model.bookable.map((pet) => pet.name)).toEqual(["Max", "Coco"]);
  });

  it("starts from a household and a pet", async () => {
    const { model } = await newBooking({ customerId: "c-1", petId: "p-coco", day: friday });
    expect(model.household?.name).toBe("Rivera");
    expect(model.pets.map((entry) => entry.pet.name)).toEqual(["Coco"]);
    expect(model.day).toBe(friday);
  });

  it("takes a client that was just added, with its pet chosen, and reads the list again later", async () => {
    const { model } = await newBooking();
    await model.find("");
    await model.chooseNew({ id: "c-new", name: "Elena Cruz", pets: [{ id: "p-new", name: "Toby", size: "small", isActive: true }] });
    expect(model.pets.map((entry) => entry.pet.name)).toEqual(["Toby"]);
    model.leaveHousehold();
    expect(model.households).toBeUndefined();
    await vi.waitFor(() => expect(model.households?.map((one) => one.name)).toEqual(["Rivera", "Ortiz"]));
  });

  it("adds a new pet to the booking and keeps what was chosen for the others", async () => {
    const { model } = await newBooking();
    await model.choose(rivera);
    await model.toggle(max);
    await model.toggleService(max.id, "s-1");
    const kira = { id: "p-new", name: "Kira", size: "small" as const, isActive: true };
    await model.addNew(kira);
    await model.addNew(kira);
    expect(model.bookable.map((pet) => pet.name)).toEqual(["Max", "Coco", "Kira"]);
    expect(model.pets.map((entry) => [entry.pet.name, entry.services])).toEqual([["Max", ["s-1"]], ["Kira", []]]);
  });

  it("reads what the household owes without waiting for it, and never for a groomer", async () => {
    const owed = [{ id: "a-7", serviceDate: "2026-12-14", petName: "Nala", dueCents: 4500 }];
    const households = [rivera, { ...ortiz, unpaid: owed }];
    const { model, booking } = await newBooking({}, { households });
    await model.find("");
    const release = booking.hold("household");
    await model.choose(model.households!.find((one) => one.id === ortiz.id)!);
    expect(model.pets.map((entry) => entry.pet.name)).toEqual(["Nala"]);
    expect(model.household?.unpaid).toBeUndefined();
    release();
    await vi.waitFor(() => expect(model.household?.unpaid).toEqual(owed));

    const forGroomer = await newBooking({}, { households }, groomer);
    await forGroomer.model.choose(ortiz);
    expect(forGroomer.booking.calls).not.toContain("household");
  });

  it("says what an earlier household owes only beside that household, and books without the answer", async () => {
    const owed = [{ id: "a-7", serviceDate: "2026-12-14", petName: "Nala", dueCents: 4500 }];
    const { model, booking } = await newBooking({}, { households: [rivera, { ...ortiz, unpaid: owed }] });
    const release = booking.hold("household");
    await model.choose(ortiz);
    model.leaveHousehold();
    await model.choose(rivera);
    release();
    await vi.waitFor(() => expect(booking.calls.filter((call) => call === "household")).toHaveLength(2));
    expect(model.household?.id).toBe(rivera.id);
    expect(model.household?.unpaid ?? []).toEqual([]);

    booking.fail("household", { kind: "offline" });
    await model.choose(ortiz);
    expect(model.failure).toBeUndefined();
    expect(model.household?.name).toBe("Ortiz");
  });

  it("tells no balance from one that could not be read, and tries again", async () => {
    const owed = [{ id: "a-7", serviceDate: "2026-12-14", petName: "Nala", dueCents: 4500 }];
    const { model, booking } = await newBooking({}, { households: [{ ...rivera, unpaid: [] }, { ...ortiz, unpaid: owed }] });
    expect(model.balance).toBe("hidden");
    const release = booking.hold("household");
    void model.choose(rivera);
    expect(model.balance).toBe("checking");
    release();
    await vi.waitFor(() => expect(model.balance).toBe("clear"));
    booking.fail("household", { kind: "offline" });
    await model.choose(ortiz);
    await vi.waitFor(() => expect(model.balance).toBe("unread"));
    booking.succeed("household");
    await model.readUnpaid({ again: true });
    expect(model.balance).toBe("owed");
    // Coming back while the server does not answer keeps what is known, and says it could not be checked.
    booking.fail("household", { kind: "noAnswer" });
    await model.readUnpaid();
    expect([model.balance, model.household?.unpaid]).toEqual(["unread", owed]);
  });

  it("an earlier answer never counts, not even for the same household chosen again", async () => {
    const owed = [{ id: "a-7", serviceDate: "2026-12-14", petName: "Nala", dueCents: 4500 }];
    const { model, booking } = await newBooking({}, { households: [{ ...rivera, unpaid: [] }, { ...ortiz, unpaid: owed }] });
    const first = booking.hold("household");
    void model.choose(ortiz);
    model.leaveHousehold();
    void model.choose(rivera);
    model.leaveHousehold();
    booking.script = { ...booking.script, households: [{ ...rivera, unpaid: [] }, { ...ortiz, unpaid: [] }] };
    void model.choose(ortiz);
    first();
    await vi.waitFor(() => expect(booking.calls.filter((call) => call === "household")).toHaveLength(3));
    await vi.waitFor(() => expect(model.balance).toBe("clear"));
    expect(model.household?.id).toBe(ortiz.id);
  });

  it("says nothing about a balance to a groomer, or for a client that was just added", async () => {
    const forGroomer = await newBooking({}, {}, groomer);
    await forGroomer.model.choose(ortiz);
    expect(forGroomer.model.balance).toBe("hidden");
    const { model, booking } = await newBooking();
    await model.chooseNew({ id: "c-new", name: "Elena Cruz", pets: [{ id: "p-new", name: "Toby", size: "small", isActive: true }] });
    await model.readUnpaid();
    expect(model.balance).toBe("hidden");
    expect(booking.calls).not.toContain("household");
  });

  it("offers the services that have a price for the pet, with the price agreed for it", async () => {
    const { model } = await newBooking();
    await model.choose(rivera);
    await model.toggle(max);
    await model.toggle(coco);
    expect(model.servicesFor(max.id).map((offer) => offer.price.fromCents)).toEqual([4500, 2500, 1000]);
    // No price for nails on a large dog, so it is not offered.
    expect(model.servicesFor(coco.id).map((offer) => offer.service.id)).toEqual(["s-1", "s-2"]);
  });

  it("chooses the only main service", async () => {
    const [groom, , nails] = rules.services;
    const { model } = await newBooking({}, { rules: { ...rules, services: [groom!, nails!] } });
    await model.choose(ortiz);
    expect(model.pets[0]?.services).toEqual(["s-1"]);
    expect(model.pets[0]?.open?.price).toEqual({ fromCents: 4500, toCents: 6000 });
  });

  it("shows every open time with the pet's usual groomer first", async () => {
    const { model, booking } = await newBooking();
    booking.take("m-1", window(thursday));
    await model.choose(rivera);
    await model.toggle(max);
    await model.toggleService(max.id, "s-1");
    const groomers = model.entry(max.id)?.open?.groomers;
    expect(groomers?.map((entry) => entry.groomer.name)).toEqual(["Sonia Rosario", "Kiara Vega"]);
    expect(groomers?.map((entry) => entry.times.length)).toEqual([3, 2]);
  });

  it("asks for the times again when the day changes, and forgets the time chosen", async () => {
    const { model, booking } = await both();
    await model.chooseDay(friday);
    expect(model.pets.every((entry) => entry.choice === undefined)).toBe(true);
    expect(model.canSend).toBe(false);
    expect(booking.questions.at(-1)?.serviceDate).toBe(friday);
  });

  it("does not go to a day that has passed", async () => {
    const { model } = await newBooking({ day: "2026-12-01" });
    expect(model.day).toBe(thursday);
    await model.chooseDay("2026-12-23");
    expect(model.day).toBe(thursday);
  });

  it("books each pet as its own visit, joined as one booking", async () => {
    const { model, booking, saved } = await both();
    expect(model.canSend).toBe(true);
    await model.send();
    expect(model.isDone).toBe(true);
    expect(booking.bookings.map((sent) => sent.visit.petId)).toEqual(["p-max", "p-coco"]);
    const [first, second] = booking.bookings;
    expect(first?.visit.groupId).toBeTruthy();
    expect(first?.visit.groupId).toBe(second?.visit.groupId);
    expect(first?.visit.id).not.toBe(second?.visit.id);
    expect(saved.map((visit) => visit.petName)).toEqual(["Max", "Coco"]);
  });

  it("sends no group for one pet", async () => {
    const { model, booking } = await newBooking();
    await model.choose(ortiz);
    await model.toggleService("p-nala", "s-1");
    model.chooseTime("p-nala", { groomer: kiara, dropOff: exact(thursday, 13) });
    await model.send();
    expect(booking.bookings[0]?.visit.groupId).toBeUndefined();
    expect(booking.bookings[0]?.visit.dropOff).toEqual(exact(thursday, 13));
  });

  it("says which pet is booked and which is not, and books only the one that is left", async () => {
    const { model, booking } = await both();
    booking.take("m-1", window(thursday));
    await model.send();
    expect(model.entry(max.id)?.saved?.visit.petName).toBe("Max");
    expect(model.entry(coco.id)?.saved).toBeUndefined();
    expect(model.entry(coco.id)?.trouble).toEqual({ kind: "booking", reason: "full" });
    expect(model.entry(coco.id)?.choice).toBeUndefined();
    expect(model.isDone).toBe(false);
    // The times of that day are read again, and the button names the pet that is left.
    expect(model.entry(coco.id)?.open).toBeDefined();
    expect(sendTitle(model)).toBe("Book Coco");
    model.chooseTime(coco.id, { groomer: kiara, dropOff: exact(thursday, 13) });
    await model.send();
    expect(model.isDone).toBe(true);
    expect(booking.bookings.map((sent) => sent.visit.petId)).toEqual(["p-max", "p-coco", "p-coco"]);
  });

  it("sends the same try again when no answer came, so the pet is booked once", async () => {
    const { model, booking } = await both();
    booking.loseAnswers(1);
    await model.send();
    expect(model.entry(max.id)?.trouble).toEqual({ kind: "noAnswer" });
    // The one after it is not tried while the server does not answer.
    expect(booking.bookings).toHaveLength(1);
    expect(model.canDrop(max.id)).toBe(false);
    expect(model.canLeaveHousehold).toBe(false);
    await model.send();
    expect(model.isDone).toBe(true);
    expect(booking.bookings[1]?.attempt.key).toBe(booking.bookings[0]?.attempt.key);
    expect(await booking.visits(thursday, thursday)).toHaveLength(2);
  });

  it("finds the visit an unanswered try had saved, instead of booking the pet again at another time", async () => {
    const { model, booking } = await both();
    booking.loseAnswers(1);
    await model.send();
    model.chooseTime(max.id, { groomer: sonia, dropOff: exact(thursday, 13) });
    await model.send();
    expect(model.isDone).toBe(true);
    expect(model.entry(max.id)?.wasSavedBefore).toBe(true);
    expect(model.entry(max.id)?.saved?.visit.dropOffFrom).toEqual(at(thursday, 9));
    expect(await booking.visits(thursday, thursday)).toHaveLength(2);
  });

  it("asks front desk for a deposit when the household needs one", async () => {
    const { model, booking } = await both({}, {}, frontDesk);
    booking.refuse("p-max", "depositNeeded");
    await model.send();
    expect(model.needsDeposit).toBe(true);
    expect(model.canSend).toBe(false);
    // The time chosen stays: only the deposit is missing.
    expect(model.entry(max.id)?.choice).toBeDefined();
    booking.accept("p-max");
    model.setDeposit(2000);
    await model.send();
    expect(model.isDone).toBe(true);
    expect(booking.bookings.at(-1)?.visit.depositCents).toBe(2000);
  });

  it("drops a service the salon stopped offering", async () => {
    const { model, booking } = await both();
    booking.refuse("p-max", "serviceRetired");
    booking.script = { ...booking.script, rules: { ...rules, services: rules.services.slice(1) } };
    await model.send();
    expect(model.entry(max.id)?.trouble).toEqual({ kind: "booking", reason: "serviceRetired" });
    expect(model.entry(max.id)?.services).toEqual([]);
    expect(model.entry(max.id)?.choice).toBeUndefined();
  });

  it("does nothing more on a second press while it is saving", async () => {
    const { model, booking } = await both();
    await Promise.all([model.send(), model.send()]);
    expect(booking.bookings).toHaveLength(2);
  });
});

describe("Walk-in", () => {
  const walkIn = { purpose: "walkIn" as const };

  async function maxIsHere(script: Parameters<typeof newBooking>[1] = {}, minutes = 7) {
    const made = await newBooking(walkIn, script);
    made.clock.now = after(minutes);
    await made.model.choose(rivera);
    await made.model.toggle(max);
    await made.model.toggleService(max.id, "s-1");
    return made;
  }

  it("books for this minute and checks the pet in, as two saves", async () => {
    const { model, booking, salon, saved } = await maxIsHere();
    expect(model.entry(max.id)?.choice?.groomer.name).toBe("Sonia Rosario");
    await model.send();
    expect(booking.bookings[0]?.visit.dropOff).toEqual(exact(thursday, 9, 7));
    expect(salon.received).toHaveLength(1);
    expect(model.isDone).toBe(true);
    expect(saved.map((visit) => visit.status)).toEqual(["scheduled", "checked_in"]);
  });

  it("takes the open window when the salon gives no exact times", async () => {
    const { model, booking } = await maxIsHere({ rules: { ...rules, offersExactTimes: false }, dropOffs: (day) => [window(day)] });
    await model.send();
    expect(booking.bookings[0]?.visit.dropOff).toEqual(window(thursday));
  });

  it("offers the next times today when nobody is free, the nearest first and at most five", async () => {
    const { model } = await maxIsHere({ dropOffs: (day) => [window(day), exact(day, 15), exact(day, 13), exact(day, 14)] }, 150);
    const open = model.entry(max.id)!.open!;
    expect(model.hereNow(open)).toEqual([]);
    expect(model.entry(max.id)?.choice).toBeUndefined();
    expect(model.canSend).toBe(false);
    expect(model.needsAnotherDay).toBe(false);
    expect(model.laterToday(open).map((one) => plain(`${one.groomer.name} ${timeOf(one.dropOff, model.zone)}`))).toEqual([
      "Sonia Rosario 1:00 PM",
      "Kiara Vega 1:00 PM",
      "Sonia Rosario 2:00 PM",
      "Kiara Vega 2:00 PM",
      "Sonia Rosario 3:00 PM",
    ]);
  });

  it("a window that opens hours from now is for later, not for now", async () => {
    const afternoon = (day: string): DropOff => ({ kind: "window", id: "w-2", from: at(day, 13), to: at(day, 15) });
    const { model } = await maxIsHere({ dropOffs: (day) => [afternoon(day)] });
    const open = model.entry(max.id)!.open!;
    expect(model.hereNow(open)).toEqual([]);
    expect(model.laterToday(open).map((one) => one.dropOff)).toEqual([afternoon(thursday), afternoon(thursday)]);
  });

  it("books a later time today and does not check the pet in, even when it is sent close to that time", async () => {
    const { model, booking, salon, clock } = await maxIsHere({ dropOffs: (day) => [exact(day, 13)] });
    expect(sendTitle(model)).toBe("Book");
    model.chooseTime(max.id, model.laterToday(model.entry(max.id)!.open!)[0]!);
    expect(plain(sendTitle(model))).toBe("Book for 1:00 PM");
    clock.now = at(thursday, 12, 45);
    await model.send();
    expect(booking.bookings[0]?.visit).toMatchObject({ serviceDate: thursday, dropOff: exact(thursday, 13) });
    expect(salon.received).toEqual([]);
    expect(model.isDone).toBe(true);
    expect(model.entry(max.id)?.saved?.visit.status).toBe("scheduled");
  });

  it("with one pet that stays and one that comes back, says so and checks in only the first", async () => {
    const { model, salon } = await maxIsHere();
    await model.toggle(coco);
    await model.toggleService(coco.id, "s-1");
    model.chooseTime(coco.id, { groomer: { id: "m-1", name: "Kiara Vega" }, dropOff: exact(thursday, 13), isLater: true });
    expect(sendTitle(model)).toBe("Book 2 pets, check in 1");
    await model.send();
    expect(salon.received.map((one) => one.visitId)).toEqual([model.entry(max.id)?.visitId]);
    expect(model.isDone).toBe(true);
  });

  it("with no time left today, goes on to the next open day and keeps what was chosen", async () => {
    const { model, booking } = await maxIsHere({ dropOffs: (day) => (day === thursday ? [] : [exact(day, 9, 30)]) });
    expect(model.needsAnotherDay).toBe(true);
    await model.chooseAnotherDay();
    expect(model).toMatchObject({ purpose: "appointment", day: friday, needsAnotherDay: false, household: { id: rivera.id } });
    expect(model.entry(max.id)).toMatchObject({ services: ["s-1"], choice: undefined });
    model.chooseTime(max.id, { groomer: { id: "m-1", name: "Kiara Vega" }, dropOff: exact(friday, 9, 30) });
    expect(sendTitle(model)).toBe("Book");
    await model.send();
    expect(booking.bookings[0]?.visit).toMatchObject({ serviceDate: friday, dropOff: exact(friday, 9, 30) });
    expect(model.isDone).toBe(true);
  });

  it("on a closed day, goes on to the next day the salon opens", async () => {
    // Sunday. The salon opens again on Tuesday.
    const { model, clock } = await newBooking(walkIn);
    clock.now = at("2026-12-27", 10);
    await model.load();
    await model.choose(rivera);
    await model.toggle(max);
    await model.toggleService(max.id, "s-1");
    expect(model.needsAnotherDay).toBe(true);
    await model.chooseAnotherDay();
    expect(model.day).toBe("2026-12-29");
  });

  it("a pet whose check-in failed is still checked in after another one moves to another day", async () => {
    const { model, salon } = await maxIsHere();
    salon.fail("apply", { kind: "offline" });
    await model.send();
    salon.succeed("apply");
    await model.chooseAnotherDay();
    expect(sendTitle(model)).toBe("Check in");
    await model.send();
    expect(model.entry(max.id)?.saved?.visit.status).toBe("checked_in");
  });

  it("says the pet is booked when the check-in fails, and sends only the check-in again", async () => {
    const { model, booking, salon } = await maxIsHere();
    salon.fail("apply", { kind: "offline" });
    await model.send();
    const entry = model.entry(max.id);
    expect(entry?.saved?.visit.status).toBe("scheduled");
    expect(entry?.trouble).toEqual({ kind: "offline" });
    expect(model.isDone).toBe(false);
    salon.succeed("apply");
    await model.send();
    expect(model.isDone).toBe(true);
    expect(booking.bookings).toHaveLength(1);
  });

  it("accepts that someone else checked the pet in first", async () => {
    const { model, booking, salon } = await maxIsHere();
    salon.fail("apply", { kind: "offline" });
    await model.send();
    salon.succeed("apply");
    salon.fail("apply", { kind: "moved", conflict: { status: "checked_in" } });
    const entry = model.entry(max.id)!;
    booking.setStatus(entry.visitId, "checked_in");
    await model.send();
    expect(model.isDone).toBe(true);
    expect(model.entry(max.id)?.wasSavedBefore).toBe(false);
  });
});

describe("How long it takes", () => {
  it.each([
    [30, "About 30 minutes"],
    [44, "About 45 minutes"],
    [60, "About 1 hour"],
    [90, "About 1 hour 30 minutes"],
    [100, "About 1 hour 45 minutes"],
    [120, "About 2 hours"],
    [150, "About 2 hours 30 minutes"],
  ])("%d minutes", (minutes, words) => expect(duration(minutes)).toBe(words));

  it("says it in Spanish", () => {
    setLanguage("es");
    expect([45, 60, 90, 120].map(duration)).toEqual(["Cerca de 45 minutos", "Cerca de 1 hora", "Cerca de 1 hora y 30 minutos", "Cerca de 2 horas"]);
    setLanguage("en");
  });
});

describe("While the estimate changes", () => {
  /** Max with a groom on Thursday at 13:00, ready to book. */
  async function ready() {
    const made = await newBooking({ customerId: "c-1", petId: "p-max" });
    await made.model.toggleService("p-max", "s-1");
    made.model.chooseTime("p-max", { groomer: { id: "m-1", name: "Kiara Vega" }, dropOff: exact(thursday, 13) });
    expect(made.model.canSend).toBe(true);
    return made;
  }

  it("nothing is booked until the price and the times are those of the services chosen now", async () => {
    const { model, booking } = await ready();
    const release = booking.hold("openTimes");
    const reading = model.toggleService("p-max", "s-3");
    expect(model.canSend).toBe(false);
    await model.send();
    expect(booking.bookings).toEqual([]);
    release();
    await reading;
    // The time still holds, so it stays chosen.
    expect([model.canSend, model.entry("p-max")?.choice?.dropOff]).toEqual([true, exact(thursday, 13)]);
    await model.send();
    expect(booking.bookings).toHaveLength(1);
  });

  it("an answer to the choice before does not open the button", async () => {
    const { model, booking } = await ready();
    const releaseFirst = booking.hold("openTimes");
    const first = model.toggleService("p-max", "s-3");
    await Promise.resolve();
    await Promise.resolve();
    const releaseSecond = booking.hold("openTimes");
    const second = model.toggleService("p-max", "s-3");
    releaseFirst();
    await first;
    expect(model.canSend).toBe(false);
    releaseSecond();
    await second;
    expect([model.canSend, model.entry("p-max")?.services]).toEqual([true, ["s-1"]]);
  });

  it("a time that no longer holds is let go of, and so is one that could not be checked", async () => {
    const taken = await ready();
    taken.booking.take("m-1", exact(thursday, 13));
    await taken.model.toggleService("p-max", "s-3");
    expect([taken.model.canSend, taken.model.entry("p-max")?.choice]).toEqual([false, undefined]);
    const failed = await ready();
    failed.booking.fail("openTimes", { kind: "noAnswer" });
    await failed.model.toggleService("p-max", "s-3");
    expect([failed.model.canSend, failed.model.entry("p-max")?.choice]).toEqual([false, undefined]);
  });

  it("one pet that is being read again holds back the whole household", async () => {
    const made = await newBooking();
    await made.model.choose(rivera);
    for (const pet of [max, coco]) await made.model.toggle(pet);
    for (const pet of [max, coco]) await made.model.toggleService(pet.id, "s-1");
    made.model.chooseTime(max.id, { groomer: { id: "m-1", name: "Kiara Vega" }, dropOff: exact(thursday, 13) });
    made.model.chooseTime(coco.id, { groomer: { id: "m-2", name: "Sonia Rosario" }, dropOff: exact(thursday, 13) });
    expect(made.model.canSend).toBe(true);
    const release = made.booking.hold("openTimes");
    const reading = made.model.toggleService(coco.id, "s-3");
    expect(made.model.canSend).toBe(false);
    release();
    await reading;
  });
});
