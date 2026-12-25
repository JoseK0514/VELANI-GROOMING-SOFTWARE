import { describe, expect, it } from "vitest";
import { addDays, addMonths, monthOf, weekOf } from "@/core/bookingDates";
import { type CalendarVisit, gapsOf } from "@/core/booking";
import { CalendarModel } from "@/core/calendarModel";
import { calendar, friday, kiaraBooks, place, rules, thursday } from "./bookingFixtures";
import { frontDesk, groomer, salon, visit } from "./fixtures";

const saturday = "2026-12-26";

describe("Calendar", () => {
  const some = {
    visits: [
      { serviceDate: thursday, visit: visit("a-2", "scheduled", { minutes: 60, petName: "Coco" }) },
      { serviceDate: thursday, visit: visit("a-1", "scheduled", { petName: "Max" }) },
      { serviceDate: thursday, visit: visit("a-3", "cancelled", { petName: "Nala" }) },
      { serviceDate: friday, visit: visit("a-4", "no_show", { petName: "Rocky" }) },
      { serviceDate: saturday, visit: visit("a-5", "scheduled", { petName: "Luna" }) },
    ],
    places: { holdingPlaces: 8, plannedPlaces: 2 },
  };

  it("opens on this week and asks for its visits once", async () => {
    const made = calendar(some);
    const model = new CalendarModel(made.session, salon, made.memory, { now: made.clock.read });
    await model.load();
    expect(model.span).toBe("week");
    expect(model.day).toBe(thursday);
    expect(model.days[0]).toBe("2026-12-20");
    expect(made.booking.ranges).toEqual(["2026-12-20/2026-12-26"]);
    expect(made.booking.calls.filter((call) => call === "places")).toHaveLength(1);
  });

  it("counts the pets booked on a day, without cancelled visits and no-shows", async () => {
    const made = calendar(some);
    const model = new CalendarModel(made.session, salon, made.memory, { now: made.clock.read });
    expect(model.countOn(thursday)).toBeUndefined();
    await model.load();
    expect(model.countOn(thursday)).toBe(2);
    expect(model.countOn(friday)).toBe(0);
    expect(model.booked.map((one) => one.petName)).toEqual(["Max", "Coco"]);
    expect(model.notComing.map((one) => one.petName)).toEqual(["Nala"]);
    expect(model.places).toEqual({ holdingPlaces: 8, plannedPlaces: 2 });
  });

  it("reads another day of the same week without asking for the week again", async () => {
    const made = calendar(some);
    const model = new CalendarModel(made.session, salon, made.memory, { now: made.clock.read });
    await model.load();
    await model.choose(saturday);
    expect(model.booked.map((one) => one.petName)).toEqual(["Luna"]);
    expect(made.booking.ranges).toHaveLength(1);
    await model.move(1);
    expect(model.day).toBe("2027-01-02");
    expect(made.booking.ranges.at(-1)).toBe("2026-12-27/2027-01-02");
    expect(model.showsToday).toBe(false);
  });

  it("shows a month in one question", async () => {
    const made = calendar(some);
    const model = new CalendarModel(made.session, salon, made.memory, { now: made.clock.read });
    await model.load();
    await model.show("month");
    expect(model.days).toHaveLength(31);
    expect(made.booking.ranges.at(-1)).toBe("2026-12-01/2026-12-31");
  });

  it("keeps the week on screen when reading it again fails", async () => {
    const made = calendar(some);
    const model = new CalendarModel(made.session, salon, made.memory, { now: made.clock.read });
    await model.load();
    made.booking.fail("visits", { kind: "offline" });
    await model.load();
    expect(model.failure).toEqual({ kind: "offline" });
    expect(model.countOn(thursday)).toBe(2);
    made.booking.succeed("visits");
    await model.load();
    expect(model.failure).toBeUndefined();
  });

  it("ignores the answer for a week that is no longer on screen", async () => {
    const made = calendar(some);
    const model = new CalendarModel(made.session, salon, made.memory, { now: made.clock.read });
    await model.load();
    const release = made.booking.hold("visits");
    const first = model.move(1);
    const second = model.move(1);
    release();
    await Promise.all([first, second]);
    expect(model.days[0]).toBe("2027-01-03");
    expect(model.isLoading).toBe(false);
  });

  it("keeps the newer answer when a slow one for the same week comes after it", async () => {
    const made = calendar(some);
    const model = new CalendarModel(made.session, salon, made.memory, { now: made.clock.read });
    await model.load();
    // The calendar reads itself again on a slow connection while a booking is made.
    const slow = [...some.visits!];
    let answer: ((visits: CalendarVisit[]) => void) | undefined;
    const live = made.booking.visits.bind(made.booking);
    made.booking.visits = () => new Promise((resolve) => (answer = resolve));
    const first = model.load();
    made.booking.visits = live;
    made.booking.script = { ...made.booking.script, visits: [...slow, { serviceDate: thursday, visit: visit("a-6", "scheduled", { petName: "Toby" }) }] };
    await model.savedAt(visit("a-6", "scheduled").dropOffFrom);
    expect(model.countOn(thursday)).toBe(3);
    answer?.(slow);
    await first;
    expect(model.countOn(thursday)).toBe(3);
  });

  it("knows the days the salon is closed", async () => {
    const made = calendar();
    const model = new CalendarModel(made.session, salon, made.memory, { now: made.clock.read });
    await model.load();
    expect(model.isClosed("2026-12-20")).toBe(true);
    expect(model.isClosed(thursday)).toBe(false);
  });

  it("offers booking to owners and front desk, not to a groomer", () => {
    const made = calendar();
    expect(new CalendarModel(made.session, salon, made.memory).canBook).toBe(true);
    expect(new CalendarModel(made.session, frontDesk, made.memory).canBook).toBe(true);
    expect(new CalendarModel(made.session, groomer, made.memory).canBook).toBe(false);
  });

  it("names what a salon still has to set up", () => {
    expect(gapsOf(rules, place)).toEqual([]);
    const empty = { ...rules, offersExactTimes: false, services: [], groomers: [] };
    expect(gapsOf(empty, { ...place, hours: [], dropOffWindows: [] })).toEqual(["hours", "dropOffTimes", "services", "groomers"]);
    const idle = { ...rules, services: rules.services.map((service) => ({ ...service, prices: {} })), groomers: [{ ...kiaraBooks, serviceIds: [], shifts: [] }] };
    expect(gapsOf(idle, place)).toEqual(["prices", "groomerServices", "shifts"]);
  });

  it("counts what was set up meanwhile, without opening the calendar again", async () => {
    const made = calendar({ rules: { ...rules, locations: [{ ...place, hours: [] }] } });
    const model = new CalendarModel(made.session, salon, made.memory, { now: made.clock.read });
    await model.load();
    expect(model.gaps).toEqual(["hours"]);
    made.booking.script = { ...made.booking.script, rules };
    await model.load();
    expect(model.gaps).toEqual([]);
    // Once nothing is missing, the rules are read again only when the calendar comes back on screen.
    const reads = () => made.booking.calls.filter((call) => call === "rules").length;
    await model.load();
    expect(reads()).toBe(2);
    made.booking.script = { ...made.booking.script, rules: { ...rules, locations: [{ ...place, hours: place.hours.filter((one) => one.weekday !== 4) }] } };
    await model.refresh();
    expect(reads()).toBe(3);
    expect(model.isClosed(thursday)).toBe(true);
  });

  it("signs out when the session has ended", async () => {
    const made = calendar();
    made.booking.fail("rules", { kind: "signedOut" });
    await new CalendarModel(made.session, salon, made.memory).load();
    expect(made.session.phase.kind).toBe("signedOut");
  });
});

describe("Calendar dates", () => {
  it("counts days, weeks and months on the salon's calendar", () => {
    expect(addDays("2026-12-31", 1)).toBe("2027-01-01");
    expect(weekOf(thursday)).toHaveLength(7);
    expect(weekOf("2026-12-20")[0]).toBe("2026-12-20");
    expect(monthOf("2028-02-10")).toHaveLength(29);
    expect(addMonths("2027-01-31", 1)).toBe("2027-02-28");
    expect(addMonths("2027-01-15", -1)).toBe("2026-12-15");
  });
});
