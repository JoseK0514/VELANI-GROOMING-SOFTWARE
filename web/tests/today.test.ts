import { beforeEach, describe, expect, test, vi } from "vitest";
import type { Membership, Roles } from "@/core/account";
import * as words from "@/core/dayWords";
import { PlainMemory } from "@/core/memory";
import { alertNote, type AttentionItem, criticalAlerts, type DayVisit, inUrgency, occupancyLevel, type PetAlert, type StaffMember } from "@/core/salon";
import { ScriptedAccount, ScriptedSalon } from "@/core/scripted";
import { everyoneHasGone, noon, showsCount, TodayModel } from "@/core/todayModel";
import { VisitModel } from "@/core/visitModel";
import { setLanguage } from "@/core/words";
import * as fx from "./fixtures";

function make(salon: ScriptedSalon, membership: Membership = fx.salon, memory = new PlainMemory(), clock = new fx.TestClock(fx.morning)) {
  const { session } = fx.session(new ScriptedAccount(fx.person({ salons: [membership] })), salon);
  return { model: new TodayModel(session, membership, memory, { now: clock.read }), session, clock };
}

const plain = (text: string) => text.replace(/[\u202f\u00a0]/g, " ");

beforeEach(() => setLanguage("en"));

describe("Today", () => {
  test("The first load reads the location, the staff and the day", async () => {
    const salon = new ScriptedSalon({ locations: [fx.sanJuan], staff: [fx.kiara], day: fx.day([fx.visit("a-1")], 1) });
    const { model } = make(salon);
    await model.load();
    expect(salon.calls).toEqual(["locations", "staff", "day"]);
    expect(model.location).toEqual(fx.sanJuan);
    expect(model.day?.visits.map((visit) => visit.id)).toEqual(["a-1"]);
    expect(model.loadedAt).toEqual(fx.morning);
    expect(model.failure).toBeUndefined();
    expect(salon.askedDays).toEqual(["l-1/2026-12-24"]);
  });

  test("A reload asks for the day and nothing else", async () => {
    const salon = new ScriptedSalon({ locations: [fx.sanJuan], staff: [fx.kiara], day: fx.day([]) });
    const { model } = make(salon);
    await model.load();
    await model.load();
    expect(salon.calls).toEqual(["locations", "staff", "day", "day"]);
  });

  test("Coming back to Today reads the staff and the locations again, so a new groomer can be chosen for a tip", async () => {
    const script = { locations: [fx.sanJuan], staff: [fx.kiara], day: fx.day([fx.visit("a-1")]) };
    const salon = new ScriptedSalon(script);
    const { model } = make(salon);
    await model.refresh();
    expect(salon.calls).toEqual(["locations", "staff", "day"]);
    const marta = { id: "m-9", name: "Marta Cruz", isGroomer: true };
    salon.setSalon({ locations: [{ ...fx.sanJuan, name: "San Juan Centro" }], staff: [fx.kiara, marta] });
    await model.load();
    expect(model.staff).toEqual([fx.kiara]);
    await model.refresh();
    expect(model.staff).toEqual([fx.kiara, marta]);
    expect(model.location?.name).toBe("San Juan Centro");
    expect(model.day?.visits.map((visit) => visit.id)).toEqual(["a-1"]);
  });

  test.each([
    // 03:30 UTC on December 25 is still the evening of the 24th in San Juan.
    ["America/Puerto_Rico", 1_798_169_400, "2026-12-24"],
    ["America/Puerto_Rico", 1_798_171_200, "2026-12-25"],
    ["America/Los_Angeles", 1_798_171_200, "2026-12-24"],
    ["Europe/Madrid", 1_798_150_000, "2026-12-24"],
    ["Europe/Madrid", 1_798_160_400, "2026-12-25"],
  ])("The date is the salon's, wherever the browser is: %s at %i", (zone, seconds, expected) => {
    expect(words.serviceDate(new Date(seconds * 1000), zone)).toBe(expected);
  });

  test("After midnight in the salon, a reload asks for the new date", async () => {
    const salon = new ScriptedSalon({ locations: [fx.sanJuan], day: fx.day([]) });
    const { model, clock } = make(salon);
    await model.load();
    clock.now = fx.after(16 * 60);
    await model.load();
    expect(salon.askedDays).toEqual(["l-1/2026-12-24", "l-1/2026-12-25"]);
  });

  test("The day is sorted into groups, in the order of the day, and empty groups are left out", async () => {
    const salon = new ScriptedSalon({
      locations: [fx.sanJuan],
      day: fx.day([
        fx.visit("a-1", "completed"),
        fx.visit("a-2", "scheduled"),
        fx.visit("a-3", "in_progress"),
        fx.visit("a-4", "checked_in"),
        fx.visit("a-5", "cancelled"),
      ]),
    });
    const { model } = make(salon);
    await model.load();
    expect(model.sections.map((section) => section.group)).toEqual(["arriving", "inSalon", "done", "cancelled"]);
    expect(model.sections[1]?.visits.map((visit) => visit.id)).toEqual(["a-3", "a-4"]);
  });

  test("What needs attention is grouped by kind, most urgent first, each visit once", async () => {
    const salon = new ScriptedSalon({
      locations: [fx.sanJuan],
      day: fx.day([fx.visit("a-1"), fx.visit("a-2", "scheduled", { petName: "Luna" }), fx.visit("a-3", "ready", { petName: "Coco" })], 0, [
        { kind: "notConfirmed", visitId: "a-2" },
        { kind: "notConfirmed", visitId: "a-1" },
        { kind: "messageNotSent", visitId: "a-3" },
        { kind: "messageNotSent", visitId: "a-3" },
        { kind: "changeToReview" },
      ]),
    });
    const { model } = make(salon);
    await model.load();
    expect(model.attention.map((item) => item.kind)).toEqual(["messageNotSent", "changeToReview", "notConfirmed"]);
    expect(model.attention[0]?.count).toBe(2);
    expect(model.attention[0]?.visits.map((visit) => visit.id)).toEqual(["a-3"]);
    expect(model.attention[1]?.visits).toEqual([]);
    expect(model.attention[2]?.visits.map((visit) => visit.id)).toEqual(["a-1", "a-2"]);
  });

  const cases: [Partial<Roles>, StaffMember[], boolean][] = [
    [{ owner: true }, [fx.kiara, fx.sonia], true],
    [{ frontDesk: true }, [fx.kiara, fx.sonia, fx.deskOnly], true],
    [{ owner: true }, [fx.kiara, fx.deskOnly], false],
    [{ groomer: true }, [fx.kiara, fx.sonia], false],
  ];
  test.each(cases)("Rows name the groomer only for owners and front desk in a salon with several groomers: %o", async (some, staff, expected) => {
    const salon = new ScriptedSalon({ locations: [fx.sanJuan], staff, day: fx.day([]) });
    const { model } = make(salon, { ...fx.salon, roles: fx.roles(some) });
    await model.load();
    expect(model.showsGroomers).toBe(expected);
  });

  test("A failed first load shows the reason and no list", async () => {
    const salon = new ScriptedSalon({ locations: [fx.sanJuan], day: fx.day([]) });
    salon.fail("day", { kind: "offline" });
    const { model } = make(salon);
    await model.load();
    expect(model.day).toBeUndefined();
    expect(model.failure).toEqual({ kind: "offline" });
    expect(model.loadedAt).toBeUndefined();
  });

  test("A failed reload keeps the list and the time it was read", async () => {
    const salon = new ScriptedSalon({ locations: [fx.sanJuan], day: fx.day([fx.visit("a-1")]) });
    const { model, clock } = make(salon);
    await model.load();
    salon.fail("day", { kind: "noAnswer" });
    clock.now = fx.after(5);
    await model.load();
    expect(model.day?.visits).toHaveLength(1);
    expect(model.loadedAt).toEqual(fx.morning);
    expect(model.failure).toEqual({ kind: "noAnswer" });
    salon.succeed("day");
    await model.load();
    expect(model.failure).toBeUndefined();
    expect(model.loadedAt).toEqual(fx.after(5));
  });

  test("A session the server no longer accepts signs the browser out", async () => {
    const salon = new ScriptedSalon({ locations: [fx.sanJuan] });
    salon.fail("locations", { kind: "signedOut" });
    const { model, session } = make(salon);
    await model.load();
    expect(session.phase).toEqual({ kind: "signedOut" });
    expect(model.failure).toBeUndefined();
  });

  test("A salon with no location in use says so instead of waiting forever", async () => {
    const { model } = make(new ScriptedSalon({ locations: [] }));
    await model.load();
    expect(model.failure).toEqual({ kind: "notFound" });
    expect(model.isLoading).toBe(false);
  });

  test("Choosing another location reads its day, and the browser remembers the choice", async () => {
    const memory = new PlainMemory();
    const salon = new ScriptedSalon({ locations: [fx.sanJuan, fx.bayamon] });
    salon.setDay(fx.day([fx.visit("a-1")]), "l-1");
    salon.setDay(fx.day([fx.visit("b-1"), fx.visit("b-2")]), "l-2");
    const { model } = make(salon, fx.salon, memory);
    await model.load();
    expect(model.location).toEqual(fx.sanJuan);
    expect(model.hasSeveralLocations).toBe(true);

    await model.choose(fx.bayamon);
    expect(model.location).toEqual(fx.bayamon);
    expect(model.day?.visits.map((visit) => visit.id)).toEqual(["b-1", "b-2"]);

    const again = make(salon, fx.salon, memory).model;
    await again.load();
    expect(again.location).toEqual(fx.bayamon);
  });

  test("A visit that moved is in the list at once, and the day is read again for the count and the list of what needs attention", async () => {
    const late: AttentionItem = { kind: "notConfirmed", visitId: "a-2" };
    const salon = new ScriptedSalon({ locations: [fx.sanJuan], day: fx.day([fx.visit("a-1"), fx.visit("a-2")], 0, [late]) });
    const { model } = make(salon);
    await model.load();
    expect(model.day?.attention).toEqual([late]);

    // The salon's own answer after the check-in: one place taken, nothing left to confirm.
    salon.setDay(fx.day([fx.visit("a-1"), fx.visit("a-2", "checked_in")], 1));
    model.took(fx.visit("a-2", "checked_in"));
    expect(model.sections.map((section) => section.group)).toEqual(["arriving", "inSalon"]);
    expect(model.day?.occupancy.occupiedPlaces).toBe(0);

    await vi.waitFor(() => expect(model.day?.occupancy.occupiedPlaces).toBe(1));
    expect(model.day?.attention).toEqual([]);
    expect(salon.calls.filter((call) => call === "day")).toHaveLength(2);

    // A visit that is not on this day changes nothing and reads nothing.
    model.took(fx.visit("z-9", "ready"));
    expect(model.day?.visits).toHaveLength(2);
    expect(salon.calls.filter((call) => call === "day")).toHaveLength(2);
  });

  test("A visit whose groomer left is listed even when it is on a later day", async () => {
    const [here, later] = [fx.visit("a-1"), fx.visit("z-1")];
    const attention: AttentionItem[] = [here, later].map((visit) => ({ kind: "groomerLeft", visitId: visit.id, visit }));
    const { model } = make(new ScriptedSalon({ locations: [fx.sanJuan], day: fx.day([here], 0, attention) }));
    await model.load();
    expect(model.attention).toEqual([{ kind: "groomerLeft", count: 2, visits: [here, later] }]);
  });

  test("How full the salon is has three levels", () => {
    expect(occupancyLevel({ holdingPlaces: 8, occupiedPlaces: 3 })).toBe("room");
    expect(occupancyLevel({ holdingPlaces: 8, occupiedPlaces: 8 })).toBe("full");
    expect(occupancyLevel({ holdingPlaces: 8, occupiedPlaces: 9 })).toBe("over");
    expect(words.places({ holdingPlaces: 8, occupiedPlaces: 3 })).toEqual({ text: "Places taken: 3\u00a0of\u00a08", tone: "quiet" });
    expect(words.places({ holdingPlaces: 8, occupiedPlaces: 9 }).tone).toBe("bad");
  });

  test("The visit opens with what the row knew, then shows the full visit", async () => {
    const known = fx.visit("a-1", "checked_in");
    const full = { visit: known, contacts: [], events: [], missingAgreements: [], missingDocuments: [], services: [] };
    const salon = new ScriptedSalon({ locations: [fx.sanJuan], visits: [full] });
    const { session } = fx.session(new ScriptedAccount(fx.person({ salons: [fx.salon] })), salon);
    const model = new VisitModel(session, fx.salon, "a-1", { known });
    expect(model.visit).toEqual(known);
    expect(model.detail).toBeUndefined();
    await model.load();
    expect(model.detail).toEqual(full);
  });

  test("A visit that cannot be read keeps what the row knew and says why", async () => {
    const known = fx.visit("a-1");
    const salon = new ScriptedSalon({ locations: [fx.sanJuan] });
    salon.fail("visit", { kind: "offline" });
    const { session } = fx.session(new ScriptedAccount(fx.person({ salons: [fx.salon] })), salon);
    const model = new VisitModel(session, fx.salon, "a-1", { known });
    await model.load();
    expect(model.visit).toEqual(known);
    expect(model.failure).toEqual({ kind: "offline" });
  });
});

describe("The moments on Today", () => {
  /** Today with the list open, as a screen has it. `moves` counts the times a row was asked to travel. */
  async function open(visits: DayVisit[], taken = visits.filter((visit) => ["checked_in", "in_progress", "ready"].includes(visit.status)).length) {
    const salon = new ScriptedSalon({ locations: [fx.sanJuan, fx.bayamon], day: fx.day(visits, taken) });
    const made = make(salon);
    const seen = { moves: 0 };
    const move = (change: () => void) => {
      seen.moves += 1;
      change();
    };
    made.model.uncover(move);
    await made.model.load();
    return { ...made, salon, seen, move };
  }
  const groups = (model: TodayModel) => model.sections.map((section) => section.group);
  const combed = (model: TodayModel) => [...model.justReady];
  /** The read that follows a change. */
  const settled = (salon: ScriptedSalon, reads: number) => vi.waitFor(() => expect(salon.calls.filter((call) => call === "day")).toHaveLength(reads));

  test("A first look moves nothing and combs nothing, even with a pet that is ready", async () => {
    const s = await open([fx.visit("a-1", "ready"), fx.visit("a-2", "completed")]);
    expect(s.seen.moves).toBe(0);
    expect(combed(s.model)).toEqual([]);
    expect(s.model.sawLastLeave).toBe(false);
  });

  test("A pet that becomes ready moves its row once and gets its line combed once", async () => {
    const s = await open([fx.visit("a-1", "in_progress"), fx.visit("a-2", "ready")]);
    s.salon.setDay(fx.day([fx.visit("a-1", "ready"), fx.visit("a-2", "ready")], 2));
    s.model.took(fx.visit("a-1", "ready"));
    expect(groups(s.model)).toEqual(["ready"]);
    expect(s.seen.moves).toBe(1);
    expect(combed(s.model)).toEqual(["a-1"]);
    await settled(s.salon, 2);
    s.model.took(fx.visit("a-1", "ready"));
    await settled(s.salon, 3);
    expect(s.seen.moves).toBe(1);
    s.model.endCombing();
    await s.model.load();
    expect(combed(s.model)).toEqual([]);
  });

  test("A pet that someone else marked ready gets the same when the list reads itself again", async () => {
    const s = await open([fx.visit("a-1", "in_progress")]);
    s.salon.setDay(fx.day([fx.visit("a-1", "ready")], 1));
    await s.model.load();
    expect(s.seen.moves).toBe(1);
    expect(combed(s.model)).toEqual(["a-1"]);
  });

  test("A list that reads itself again and finds every pet where it was moves nothing", async () => {
    const s = await open([fx.visit("a-1", "in_progress"), fx.visit("a-2", "ready")]);
    s.salon.setDay(fx.day([fx.visit("a-1", "in_progress"), fx.visit("a-2", "ready", { dueCents: 5500 }), fx.visit("a-3")], 2));
    await s.model.load();
    expect(s.model.shown?.visits).toHaveLength(3);
    expect(s.seen.moves).toBe(0);
    expect(combed(s.model)).toEqual([]);
  });

  test("A pet that moves anywhere else travels, and no line is combed", async () => {
    const s = await open([fx.visit("a-1"), fx.visit("a-2", "ready")]);
    s.model.took(fx.visit("a-1", "checked_in"));
    expect(s.seen.moves).toBe(1);
    expect(combed(s.model)).toEqual([]);
  });

  test("An answer that left before a visit moved does not send its row back", async () => {
    const s = await open([fx.visit("a-1", "in_progress")]);
    const release = s.salon.hold();
    s.salon.answerNext(fx.day([fx.visit("a-1", "in_progress")], 1));
    s.salon.setDay(fx.day([fx.visit("a-1", "ready")], 1));
    const late = s.model.load();
    s.model.took(fx.visit("a-1", "ready"));
    release();
    await late;
    expect(groups(s.model)).toEqual(["ready"]);
    await settled(s.salon, 3);
    expect(groups(s.model)).toEqual(["ready"]);
    expect(s.seen.moves).toBe(1);
  });

  test("While a visit covers the list nothing moves, and the move shows once when the person comes back", async () => {
    const s = await open([fx.visit("a-1", "in_progress")]);
    s.model.cover();
    s.salon.setDay(fx.day([fx.visit("a-1", "ready")], 1));
    s.model.took(fx.visit("a-1", "ready"));
    await settled(s.salon, 2);
    expect(groups(s.model)).toEqual(["inSalon"]);
    expect(s.model.day?.visits[0]?.status).toBe("ready");
    expect(s.seen.moves).toBe(0);

    s.model.uncover(s.move);
    expect(groups(s.model)).toEqual(["ready"]);
    expect(s.seen.moves).toBe(1);
    expect(combed(s.model)).toEqual(["a-1"]);

    s.model.cover();
    s.model.uncover(s.move);
    expect(s.seen.moves).toBe(1);
    expect(combed(s.model)).toEqual([]);
  });

  test("A pet that goes back to grooming and is ready again moves its row, and its line is not combed again", async () => {
    const s = await open([fx.visit("a-1", "in_progress")]);
    s.model.took(fx.visit("a-1", "ready"));
    s.model.endCombing();
    s.model.took(fx.visit("a-1", "in_progress"));
    s.model.took(fx.visit("a-1", "ready"));
    expect(s.seen.moves).toBe(3);
    expect(combed(s.model)).toEqual([]);
  });

  test("Another location, another day and a list read after a long break are in their place at once", async () => {
    const s = await open([fx.visit("a-1", "in_progress")]);
    const ready = fx.day([fx.visit("a-1", "ready")], 1);
    s.salon.setDay(ready);
    await s.model.choose(fx.bayamon);
    expect(groups(s.model)).toEqual(["ready"]);

    s.salon.setDay(fx.day([fx.visit("a-1", "in_progress")], 1));
    s.clock.now = fx.after(16 * 60);
    await s.model.load();
    s.salon.setDay(ready);
    s.clock.now = fx.after(16 * 60 + 5);
    await s.model.load();
    expect(groups(s.model)).toEqual(["ready"]);
    expect(s.seen.moves).toBe(0);
    expect(combed(s.model)).toEqual([]);
  });

  test("The pet that goes home is seen only by a person who had the list open when the last one left", async () => {
    const gone = fx.day([fx.visit("a-1", "completed"), fx.visit("a-2", "completed")], 0);
    const s = await open([fx.visit("a-1", "ready"), fx.visit("a-2", "completed")]);
    s.salon.setDay(gone);
    s.model.took(fx.visit("a-1", "completed"));
    // The places are the server's to say, so the words wait for its answer.
    expect(everyoneHasGone(s.model.shown!)).toBe(false);
    await vi.waitFor(() => expect(everyoneHasGone(s.model.shown!)).toBe(true));
    expect(s.model.sawLastLeave).toBe(true);

    const later = await open([fx.visit("a-1", "completed"), fx.visit("a-2", "completed")]);
    expect(everyoneHasGone(later.model.shown!)).toBe(true);
    expect(later.model.sawLastLeave).toBe(false);
  });

  test("Everyone has gone home only when a pet came, none is still to come and no place is taken", () => {
    const left = fx.visit("a-1", "completed");
    expect(everyoneHasGone(fx.day([left, fx.visit("a-2", "cancelled"), fx.visit("a-3", "no_show")]))).toBe(true);
    expect(everyoneHasGone(fx.day([]))).toBe(false);
    expect(everyoneHasGone(fx.day([fx.visit("a-2", "cancelled")]))).toBe(false);
    for (const status of ["scheduled", "checked_in", "in_progress", "ready"] as const) {
      expect(everyoneHasGone(fx.day([left, fx.visit("a-2", status)]))).toBe(false);
    }
    // A groomer sees their own pets. Another groomer's pet is still here.
    expect(everyoneHasGone(fx.day([left], 1))).toBe(false);
  });

  test("A last visit that is cancelled brings the words and sends no pet home", async () => {
    const s = await open([fx.visit("a-1", "completed"), fx.visit("a-2")]);
    s.model.took(fx.visit("a-2", "cancelled"));
    expect(everyoneHasGone(s.model.shown!)).toBe(true);
    expect(s.model.sawLastLeave).toBe(false);
  });
});

describe("The words of a day", () => {
  const zone = fx.sanJuan.timeZone;

  test("Times are the salon's, not the browser's", () => {
    // 13:00 UTC is 9:00 in San Juan.
    expect(plain(words.time(fx.morning, zone))).toBe("9:00 AM");
    expect(plain(words.time(fx.morning, "Europe/Madrid"))).toBe("2:00 PM");
  });

  test("A drop-off window shows both ends, an exact time shows one", () => {
    const window = words.timeWindow(fx.morning, fx.after(30), zone);
    expect(window).toContain("9:00");
    expect(window).toContain("9:30");
    expect(plain(words.timeWindow(fx.morning, fx.morning, zone))).toBe("9:00 AM");
  });

  test("A time stays whole at the end of a line", () => {
    for (const language of ["en", "es"] as const) {
      setLanguage(language);
      expect(words.time(fx.morning, zone)).not.toMatch(/[ \u202f\u2009]/);
      expect(words.clock(fx.morning, zone)).not.toMatch(/[ \u202f\u2009]/);
      // Two times have one place to break: between them.
      expect(words.timeWindow(fx.morning, fx.after(30), zone).split(" ")).toHaveLength(2);
      expect(words.moment(fx.after(-4 * 24 * 60), fx.morning, zone)).toMatch(/\d\u00a0(AM|a\.\u00a0m\.)$/);
    }
  });

  test("The date line starts with a capital in both languages", () => {
    expect(words.dateLine(fx.morning, zone)).toBe("Thursday, December 24");
    setLanguage("es");
    expect(words.dateLine(fx.morning, zone)).toBe("Jueves, 24 de diciembre");
    expect(words.dayInSentence(fx.morning, zone)).toBe("jueves, 24 de diciembre");
  });

  test("History shows the time for the day of the visit and the date for other days", () => {
    expect(plain(words.moment(fx.after(5), fx.morning, zone))).toBe("9:05 AM");
    expect(words.moment(fx.after(-4 * 24 * 60), fx.morning, zone)).toContain("Dec 20");
  });

  test("A phone number from Puerto Rico or the mainland reads the usual way, and any other stays as saved", () => {
    expect(words.phone("+17875550163")).toBe("(787) 555-0163");
    expect(words.phone("+13055550142")).toBe("(305) 555-0142");
    expect(words.phone("(787) 555-0163")).toBe("(787) 555-0163");
    expect(words.phone("+34911234567")).toBe("+34911234567");
    expect(words.phone("555-0163")).toBe("555-0163");
  });

  test("Money is dollars and cents", () => {
    expect(words.money(5500)).toBe("$55.00");
    expect(words.money(4505)).toBe("$45.05");
    expect(words.money(0)).toBe("$0.00");
    setLanguage("es");
    expect(words.money(5500)).toBe("$55.00");
    expect(words.price(4500, 6000)).toBe("De $45.00 a $60.00");
  });

  test("Services are named in the language of the browser", () => {
    const names = [
      { en: "Full groom", es: "Grooming completo" },
      { en: "Nail trim", es: "Corte de uñas" },
    ];
    expect(words.serviceNames(names)).toBe("Full groom, Nail trim");
    setLanguage("es");
    expect(words.serviceNames(names)).toBe("Grooming completo, Corte de uñas");
  });

  test("A title says it for a pet that has left or did not come, and never for one that is still here", () => {
    const statuses = ["scheduled", "checked_in", "in_progress", "ready", "completed", "no_show", "cancelled"] as const;
    expect(statuses.filter((status) => words.isSaidByItsTitle(fx.visit("a", status)))).toEqual(["completed", "no_show", "cancelled"]);
  });

  test("Two pets are named, not counted. More than the names show, or than three, are counted too", () => {
    const pets = ["a", "b", "c", "d"].map((id) => fx.visit(id, "scheduled"));
    const shows = (count: number, visits: number) => showsCount({ kind: "notConfirmed", count, visits: pets.slice(0, visits) });
    expect([shows(1, 1), shows(2, 2), shows(3, 3), shows(1, 0)]).toEqual([false, false, false, false]);
    expect([shows(4, 4), shows(2, 1), shows(2, 0)]).toEqual([true, true, true]);
  });

  test("A row says what the pet comes for until it arrives, then where it stands", () => {
    expect(words.rowLine(fx.visit("a", "scheduled"), zone).text).toBe("Full groom");
    expect(words.rowLine(fx.visit("a", "ready"), zone)).toEqual({ text: "Ready since 9:12\u00a0AM", tone: "good" });
    expect(words.rowLine(fx.visit("a", "completed"), zone).tone).toBe("quiet");
    expect(words.rowLine(fx.visit("a", "checked_in", { isPriceAccepted: false }), zone).text).toBe("Checked in 9:12\u00a0AM");
    setLanguage("es");
    expect(plain(words.rowLine(fx.visit("a", "in_progress"), zone).text)).toMatch(/desde las 9:12/);
  });

  test("What is owed shows for a pet that is ready and for one that has left", () => {
    expect(words.owedCents(fx.visit("a", "ready", { dueCents: 5500 }))).toBe(5500);
    expect(words.owedCents(fx.visit("a", "completed", { dueCents: 5500 }))).toBe(5500);
    expect(words.owedCents(fx.visit("a", "ready"))).toBeUndefined();
    expect(words.owedCents(fx.visit("a", "in_progress", { dueCents: 5500 }))).toBeUndefined();
  });

  test("A time after a word takes the Spanish article, which is la for one o'clock", () => {
    expect(words.clock(fx.morning, zone).startsWith("9:00")).toBe(true);
    setLanguage("es");
    expect(plain(words.clock(fx.morning, zone)).startsWith("las 9:00")).toBe(true);
    expect(plain(words.clock(fx.after(4 * 60 + 5), zone)).startsWith("la 1:05")).toBe(true);
    expect(plain(words.clock(fx.after(2 * 60), zone)).startsWith("las 11:00")).toBe(true);
  });

  test("A row carries the alerts that can hurt someone, the most urgent first", () => {
    const alerts: PetAlert[] = [{ code: "senior" }, { code: "allergies" }, { code: "nervous" }, { code: "aggressive_with_dogs" }, { code: "bites" }];
    expect(criticalAlerts({ alerts }).map((alert) => alert.code)).toEqual(["bites", "aggressive_with_dogs", "allergies"]);
    expect(criticalAlerts({ alerts: [{ code: "senior" }] })).toEqual([]);
    // The open visit shows them all, with those first.
    expect(inUrgency(alerts).map((alert) => alert.code)).toEqual(["bites", "aggressive_with_dogs", "allergies", "senior", "nervous"]);
  });

  test("Two pets named Luna are told apart by breed or size, and by their client", async () => {
    const lunas = [
      fx.visit("a-1", "scheduled", { petName: "Luna", breed: "Poodle", customerName: "Javier Rivera", photoId: "f-1" }),
      fx.visit("a-2", "scheduled", { petName: "Luna", petSize: "large", customerName: "Marta Peña" }),
    ];
    expect(lunas.map(words.kindName)).toEqual(["Poodle", "Large"]);
    expect(["Luna", "Max de la Vega", "Maximiliano Fernando"].map(words.hasLongWord)).toEqual([false, false, true]);
    const { model } = make(new ScriptedSalon({ locations: [fx.sanJuan], staff: [fx.kiara], day: fx.day(lunas) }));
    await model.load();
    model.find("luna");
    expect(model.sections[0]?.visits).toHaveLength(2);
    model.find("luna pena");
    expect(model.sections[0]?.visits.map((visit) => visit.id)).toEqual(["a-2"]);
    model.find("  POO ");
    expect(model.sections[0]?.visits.map((visit) => visit.id)).toEqual(["a-1"]);
  });

  test("Looking for a pet that is not on the day finds nobody, asks the server nothing and leaves the day alone", async () => {
    const salon = new ScriptedSalon({ locations: [fx.sanJuan], staff: [fx.kiara], day: fx.day([fx.visit("a-1")]) });
    const { model } = make(salon);
    await model.load();
    const calls = salon.calls.length;
    model.find("Rocky");
    expect([model.isSearching, model.sections.length, model.day?.visits.length]).toEqual([true, 0, 1]);
    // A word in the middle of a name is not a match.
    model.find("ax");
    expect(model.sections).toEqual([]);
    model.find("  ");
    expect([model.isSearching, model.sections.length]).toEqual([false, 1]);
    expect(salon.calls).toHaveLength(calls);
  });

  test("An alert note reads in the browser's language, with the original under a translation", () => {
    const alert: PetAlert = { code: "bites", detail: "Muerde al cortar las uñas", detailLanguage: "es", translation: "Bites during nail trims" };
    expect(alertNote(alert, "es")).toEqual({ main: "Muerde al cortar las uñas" });
    expect(alertNote(alert, "en")).toEqual({ main: "Bites during nail trims", original: "Muerde al cortar las uñas" });
    expect(alertNote({ code: "other", detail: "Trae su propia toalla", detailLanguage: "es" }, "en")?.main).toBe("Trae su propia toalla");
    expect(alertNote({ code: "senior" }, "en")).toBeUndefined();
  });

  test("The date on screen is the day the server answered for", () => {
    expect(noon("2026-12-24", zone)).toEqual(fx.after(180));
    expect(noon("not a date", zone)).toBeUndefined();
  });

  test("Roles read as one phrase", () => {
    expect(words.rolesText(fx.roles({ owner: true }))).toBe("Owner");
    expect(words.rolesText(fx.roles({ frontDesk: true, groomer: true }))).toBe("Front desk and groomer");
    expect(words.rolesText(fx.roles({}))).toBe("Member");
    setLanguage("es");
    expect(words.rolesText(fx.roles({ owner: true, groomer: true }))).toMatch(/ y /);
  });
});
