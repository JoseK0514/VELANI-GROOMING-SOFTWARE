import { describe, expect, it } from "vitest";
import * as drafts from "@/core/setupDrafts";
import { setupProgress } from "@/core/setupProgress";
import type { SetupBook } from "@/core/setup";
import { windowNote } from "@/core/setupWords";
import * as fx from "./fixtures";
import { fresh, groom, ids, member, place, ready } from "./setupFixtures";

const gaps = (book: SetupBook) => setupProgress(book).gaps.map((one) => one.gap);
const withPlace = (book: SetupBook, some: Partial<typeof place>): SetupBook => ({ ...book, locations: [{ ...book.locations[0]!, ...some }] });

describe("the steps of a new salon", () => {
  it("a salon that was just created lacks hours, a service and a groomer", () => {
    expect(gaps(fresh)).toEqual(["noHours", "noServices", "noGroomer"]);
  });

  it("a salon with hours, a price and a groomer who works can take bookings", () => {
    expect(setupProgress(ready)).toEqual({ gaps: [{ step: "hours" }, { step: "services" }, { step: "team" }].map((one) => ({ ...one, gap: undefined })), isDone: true });
  });

  it("hours are not done while windows are offered and none exist", () => {
    const book = withPlace(ready, { windows: [] });
    expect(gaps(book)[0]).toBe("noWindows");
    expect(gaps({ ...book, salon: { ...book.salon, offersWindows: false, offersExactTimes: true } })[0]).toBeUndefined();
  });

  it("a service without a price, an add-on or a retired service is not enough", () => {
    for (const some of [{ prices: [] }, { kind: "add_on" as const }, { isRetired: true }]) {
      expect(gaps({ ...ready, services: [{ ...groom, ...some }] })[1]).toBe("noServices");
    }
  });

  it("a groomer counts only with a shift while the salon is open and a service to do", () => {
    const owner = ready.members[0]!;
    const withOwner = (some: Partial<typeof owner>) => gaps({ ...ready, members: [{ ...owner, ...some }] })[2];
    expect(withOwner({ shifts: [] })).toBe("noShifts");
    expect(withOwner({ shifts: [{ id: "x", locationId: "l-1", weekday: 0, startsAt: "09:00", endsAt: "17:00" }] })).toBe("noShifts");
    expect(withOwner({ shifts: [{ id: "x", locationId: "l-1", weekday: 1, startsAt: "17:00", endsAt: "20:00" }] })).toBe("noShifts");
    expect(withOwner({ serviceIds: [] })).toBe("noServicesDone");
    expect(withOwner({ status: "removed" })).toBe("noGroomer");
    expect(withOwner({ status: "invited" })).toBeUndefined();
  });

  it("the steps can be done in any order", () => {
    const owner = { ...fresh.members[0]!, roles: fx.roles({ owner: true, groomer: true }), shifts: ready.members[0]!.shifts };
    expect(gaps({ ...fresh, members: [owner] })).toEqual(["noHours", "noServices", "waitsForServices"]);
  });

  it("one location that is ready is enough, and an archived one does not count", () => {
    const second = { ...place, id: "l-2" };
    expect(setupProgress({ ...ready, locations: [second, ...ready.locations] }).isDone).toBe(true);
    expect(gaps(withPlace(ready, { isArchived: true }))[0]).toBe("noHours");
  });
});

describe("hours and arrivals", () => {
  it("a new salon starts from Monday to Saturday, nine to five", () => {
    const week = drafts.hoursWeek(place, ids());
    expect(week.map((day) => day.weekday)).toEqual([1, 2, 3, 4, 5, 6, 0]);
    expect(week.filter((day) => day.isOn).map((day) => day.weekday)).toEqual([1, 2, 3, 4, 5, 6]);
    expect(week[0]?.spans).toEqual([{ id: "id-1", from: "09:00", to: "17:00" }]);
  });

  it("suggested windows fit every open day and leave an hour before closing", () => {
    const day = (weekday: number, opensAt: string, closesAt: string) => ({ weekday, opensAt, closesAt });
    const times = (hours: Parameters<typeof drafts.suggestedWindows>[0]) => drafts.suggestedWindows(hours, ids()).map((one) => `${one.opensAt} ${one.closesAt}`);
    expect(times([day(1, "09:00", "17:00")])).toEqual(["09:00 11:00", "11:00 13:00", "13:00 15:00"]);
    expect(times([day(1, "08:00", "17:00"), day(6, "09:00", "13:00")])).toEqual(["09:00 11:00"]);
    expect(times([day(6, "10:00", "12:00")])).toEqual(["10:00 12:00"]);
    expect(times([])).toEqual([]);
  });

  it("suggested windows follow the hours until the owner changes one", () => {
    let draft = drafts.openingDraft(fresh, place, ids());
    expect(draft.arrival).toMatchObject({ way: "both", isSuggestion: true });
    const first = draft.arrival.windows[0]!.id;
    draft = drafts.openingWithWeek(draft, drafts.toggleDay(drafts.setSpan(draft.hours.week, "id-1", { to: "13:00" }), 6), ids("new"));
    expect(draft.arrival.windows.map((one) => one.closesAt)).toEqual(["11:00"]);
    expect(draft.arrival.windows.map((one) => one.id)).toEqual([first]);
    const own = { ...draft, arrival: drafts.addWindow(draft.arrival, ids("own")) };
    expect(own.arrival.windows.map((one) => one.opensAt)).toEqual(["09:00", "11:00"]);
    expect(drafts.openingWithWeek(own, drafts.toggleDay(own.hours.week, 1), ids()).arrival.windows).toEqual(own.arrival.windows);
  });

  it("the first save sets the hours and the windows, and the salon keeps taking exact times", () => {
    const draft = drafts.openingDraft(fresh, place, ids());
    expect(drafts.openingPlan(draft, fresh).map((change) => change.kind)).toEqual(["hours", "windows"]);
    const alone = drafts.openingPlan({ ...draft, arrival: { ...draft.arrival, way: "windows" } }, fresh);
    expect(alone.map((change) => change.kind)).toEqual(["hours", "windows", "salon"]);
    expect(alone[2]).toMatchObject({ salon: { offersWindows: true, offersExactTimes: false, version: 1 } });
  });

  it("a salon that takes windows alone keeps them, with or without a window", () => {
    const windowsOnly = { ...fresh, salon: { ...fresh.salon, offersExactTimes: false } };
    expect(drafts.arrivalDraft(windowsOnly, place, ids()).way).toBe("windows");
    expect(drafts.arrivalDraft(ready, ready.locations[0]!, ids()).way).toBe("windows");
  });

  it("nothing is sent for what the server already has", () => {
    const at = ready.locations[0]!;
    expect(drafts.hoursPlan(drafts.hoursDraft(ready, at, ids()), ready)).toEqual([]);
    expect(drafts.arrivalPlan(drafts.arrivalDraft(ready, at, ids()), ready)).toEqual([]);
  });

  it("shifts that are the salon's hours can move with them", () => {
    const draft = drafts.hoursDraft(ready, ready.locations[0]!, ids());
    expect(draft.followers.map((one) => one.name)).toEqual(["Sonia Rosario"]);
    const later = { ...draft, week: draft.week.map((day) => ({ ...day, spans: day.spans.map((span) => ({ ...span, to: "18:00" })) })) };
    const plan = drafts.hoursPlan(later, ready);
    expect(plan.map((change) => change.kind)).toEqual(["hours", "shifts"]);
    expect(plan[1]).toMatchObject({ memberId: "m-1", shifts: [{ id: "sh-1", endsAt: "18:00" }, {}, {}, {}, {}] });
    expect(drafts.hoursPlan({ ...later, movesShifts: false }, ready).map((change) => change.kind)).toEqual(["hours"]);
  });

  it("a day whose end is not after its start cannot be saved", () => {
    const week = drafts.setSpan(drafts.hoursWeek(place, ids()), "id-2", { to: "09:00" });
    expect(drafts.weekFaults(week)).toEqual([2]);
    expect(drafts.weekIsReady(week)).toBe(false);
    expect(drafts.weekIsReady(drafts.toggleDay(week, 2))).toBe(true);
  });

  it("the first day's times can be given to every open day", () => {
    const week = drafts.setSpan(drafts.hoursWeek(place, ids()), "id-1", { to: "15:00" });
    expect(drafts.weekVaries(week)).toBe(true);
    const evened = drafts.copyFirstDay(week, ids("copy"));
    expect(drafts.weekVaries(evened)).toBe(false);
    expect(evened[6]?.spans[0]?.to).toBe("17:00");
  });

  it("a window is offered on the days that are open for all of it", () => {
    const hours = [
      { weekday: 1, opensAt: "09:00", closesAt: "17:00" },
      { weekday: 6, opensAt: "10:00", closesAt: "17:00" },
    ];
    const window = (opensAt: string, closesAt: string) => ({ id: "w", opensAt, closesAt });
    expect([window("10:00", "12:00"), window("09:00", "11:00"), window("16:00", "18:00")].map((one) => drafts.windowDays(one, hours))).toEqual([[1, 6], [1], []]);
    expect([window("10:00", "12:00"), window("09:00", "11:00"), window("16:00", "18:00")].map((one) => windowNote(one, hours))).toEqual([
      undefined,
      "Not on Saturday",
      "Outside your opening hours",
    ]);
    expect(windowNote(window("09:00", "11:00"), [...hours, { weekday: 5, opensAt: "10:00", closesAt: "12:00" }])).toBe("Only on Monday");
  });

  it("a window outside the hours cannot be saved, and hours can shrink around one", () => {
    const at = ready.locations[0]!;
    const draft = drafts.setWindows(drafts.arrivalDraft(ready, at, ids()), [{ id: "w-1", opensAt: "16:00", closesAt: "18:00" }]);
    expect(drafts.arrivalIsReady(draft, at.hours)).toBe(false);
    expect(drafts.arrivalIsReady({ ...draft, way: "exact" }, at.hours)).toBe(true);
    const later = at.hours.map((day) => ({ ...day, opensAt: "10:00" }));
    const shrunk = { ...ready, locations: [{ ...at, hours: later }] };
    expect(setupProgress(shrunk).gaps[0]).toEqual({ step: "hours", gap: "noWindows" });
  });
});

describe("numbers as people write them", () => {
  it("reads and writes amounts, percents and phone numbers", () => {
    expect(["45", "45.5", "$1,234.56", " 45.50 ", "45,50", "1,200"].map(drafts.centsFrom)).toEqual([4500, 4550, 123_456, 4550, 4550, 120_000]);
    expect(["", "abc", "45.505", "-3", "4 5x"].map(drafts.centsFrom)).toEqual([undefined, undefined, undefined, undefined, undefined]);
    expect([4500, 4550, 5].map(drafts.amountText)).toEqual(["45", "45.50", "0.05"]);
    expect(["40", "37.5%", "101"].map(drafts.shareFrom)).toEqual([4000, 3750, undefined]);
    expect(["(787) 555-0142", "1 787 555 0142", "+34 612 555 014", "555-0142"].map(drafts.phoneFrom)).toEqual(["+17875550142", "+17875550142", "+34612555014", undefined]);
  });
});

describe("services and extra charges", () => {
  it("a common service brings names and minutes to start from, and never a price", () => {
    const draft = drafts.newServiceDraft(ready, drafts.serviceIdeas[1], ids());
    expect(draft).toMatchObject({ nameEn: "Bath and brush", nameEs: "Baño y cepillado", bath: "45", minutesAreAStart: true, doers: ["m-1"] });
    expect(draft.prices.every((line) => line.from === "" && line.to === "")).toBe(true);
    expect(drafts.serviceGap(draft)).toBe("price");
  });

  it("a common service the salon has is not suggested again", () => {
    expect(drafts.ideasLeft(fresh)).toHaveLength(drafts.serviceIdeas.length);
    expect(drafts.ideasLeft(ready).map((idea) => idea.name.en)).not.toContain("Full groom");
    expect(drafts.ideasLeft({ ...ready, services: [{ ...groom, isRetired: true }] }).map((idea) => idea.name.en)).not.toContain("Full groom");
  });

  it("a service needs both names, a price and minutes", () => {
    const draft = drafts.serviceDraft(groom, ready);
    expect(drafts.serviceGap(draft)).toBeUndefined();
    expect(drafts.serviceGap({ ...draft, nameEs: " " })).toBe("names");
    expect(drafts.serviceGap({ ...draft, prices: draft.prices.map((line) => ({ ...line, from: "", to: "" })) })).toBe("price");
    expect(drafts.serviceGap({ ...draft, prices: draft.prices.map((line) => ({ ...line, from: "45", to: "40" })) })).toBe("price");
    expect(drafts.serviceGap({ ...draft, bath: "0", finish: "" })).toBe("minutes");
  });

  it("a new service is given to the groomers who were ticked", () => {
    const draft = { ...drafts.newServiceDraft(ready, drafts.serviceIdeas[1], ids()), prices: [{ size: "small" as const, from: "30", to: "" }] };
    const plan = drafts.servicePlan(draft, ready);
    expect(plan[0]).toMatchObject({ kind: "newService", service: { id: "id-1", prices: [{ size: "small", fromCents: 3000, toCents: 3000 }] } });
    expect(plan[1]).toEqual({ kind: "performs", memberId: "m-1", version: 1, serviceIds: ["s-1", "id-1"] });
    expect(drafts.servicePlan({ ...draft, doers: [] }, ready)).toHaveLength(1);
  });

  it("an extra charge needs both names and an amount", () => {
    const draft = drafts.newChargeDraft(drafts.chargeIdeas[0], ids());
    expect(drafts.chargeIsReady(draft)).toBe(false);
    expect(drafts.chargeIsReady({ ...draft, amount: "0" })).toBe(false);
    expect(drafts.chargePlan({ ...draft, amount: "15" }, fresh)).toMatchObject([{ kind: "newCharge", charge: { amountCents: 1500, name: { es: "Nudos" } } }]);
  });
});

describe("agreements", () => {
  const written = { ...drafts.newAgreementDraft(ids()), textEn: "Our words.", textEs: "Nuestras palabras." };

  it("the app writes no words of an agreement, only its name", () => {
    const draft = drafts.newAgreementDraft(ids());
    expect([draft.textEn, draft.textEs]).toEqual(["", ""]);
    expect(drafts.agreementIsReady(draft)).toBe(false);
    expect(drafts.agreementIsReady(written)).toBe(true);
    expect(drafts.chooseAgreementKind(draft, "photo_consent").nameEn).toBe("Photo permission");
    expect(drafts.chooseAgreementKind({ ...draft, nameEn: "Ours" }, "photo_consent").nameEn).toBe("Ours");
  });

  it("only new words publish a new version", () => {
    const [first] = drafts.agreementPlan(written, fresh);
    const agreement = first?.kind === "newAgreement" ? first.agreement : undefined;
    const book = { ...fresh, agreements: [agreement!] };
    const draft = drafts.agreementDraft(agreement!, ids("next"));
    expect(drafts.agreementPlan(draft, book)).toEqual([]);
    expect(drafts.agreementPlan({ ...draft, isRequired: true }, book).map((change) => change.kind)).toEqual(["agreement"]);
    expect(drafts.publishesText({ ...draft, textEn: "New words." }, book)).toBe(true);
    expect(drafts.agreementPlan({ ...draft, textEn: "New words." }, book)).toEqual([
      { kind: "agreementText", agreementId: "id-1", textId: "next-1", text: { en: "New words.", es: "Nuestras palabras." } },
    ]);
  });
});

describe("the team", () => {
  it("a person who works alone becomes bookable with one form", () => {
    const book = { ...ready, members: fresh.members };
    const draft = drafts.groomerDraft(book.members[0]!, book, book.locations[0]!, ids());
    const plan = drafts.groomerPlan(draft, book);
    expect(plan.map((change) => change.kind)).toEqual(["member", "shifts", "performs"]);
    expect(plan[0]).toMatchObject({ member: { roles: { owner: true, groomer: true } } });
    expect(plan[1]).toMatchObject({ shifts: ready.members[0]!.shifts.map(({ weekday, startsAt, endsAt }) => ({ weekday, startsAt, endsAt })) });
  });

  it("shifts at another location stay as they are", () => {
    const elsewhere = { id: "far", locationId: "l-2", weekday: 6, startsAt: "10:00", endsAt: "14:00" };
    const owner = { ...ready.members[0]!, shifts: [...ready.members[0]!.shifts, elsewhere] };
    const book = { ...ready, members: [owner] };
    const draft = drafts.groomerDraft(owner, book, ready.locations[0]!, ids());
    expect(drafts.shiftsPlan(draft, book)).toEqual([]);
    const [change] = drafts.shiftsPlan({ ...draft, week: drafts.toggleDay(draft.week, 1) }, book);
    expect(change?.kind === "shifts" && change.shifts.map((shift) => shift.id)).toEqual(["sh-2", "sh-3", "sh-4", "sh-5", "far"]);
  });

  it("an invited groomer can be booked at once", () => {
    const at = ready.locations[0]!;
    const draft = { ...drafts.inviteDraft(at, ids()), name: " Kiara Vega ", email: "Kiara@Patitas.example" };
    expect(drafts.inviteIsReady(draft, ready)).toBe(true);
    const plan = drafts.invitePlan(draft, ready);
    expect(plan.map((change) => change.kind)).toEqual(["invite", "shifts", "performs", "invitation"]);
    expect(plan[0]).toMatchObject({ member: { name: "Kiara Vega", email: "kiara@patitas.example", status: "invited" } });
    expect(drafts.invitePlan({ ...draft, roles: fx.roles({ frontDesk: true }) }, ready).map((change) => change.kind)).toEqual(["invite", "invitation"]);
    const invited = member("id-1", { status: "invited", invitationSentAt: fx.morning });
    expect(drafts.invitePlan({ ...draft, roles: fx.roles({ frontDesk: true }) }, { ...ready, members: [...ready.members, invited] })).toEqual([]);
  });

  it("an email already on the team cannot be invited, and a removed one can", () => {
    const draft = { ...drafts.inviteDraft(place, ids()), name: "Kiara", email: "m-2@patitas.example" };
    expect(drafts.inviteIsReady(draft, { ...ready, members: [...ready.members, member("m-2")] })).toBe(false);
    expect(drafts.inviteIsReady(draft, { ...ready, members: [...ready.members, member("m-2", { status: "removed" })] })).toBe(true);
    expect(drafts.inviteIsReady({ ...draft, email: "kiara" }, ready)).toBe(false);
    expect(drafts.inviteIsReady({ ...draft, roles: fx.roles({}) }, ready)).toBe(false);
  });

  it("the only owner who can sign in is kept", () => {
    const owner = ready.members[0]!;
    const second = member("m-2", { roles: fx.roles({ owner: true }) });
    expect(drafts.isLastOwner(owner, ready)).toBe(true);
    expect(drafts.isLastOwner(owner, { ...ready, members: [owner, { ...second, status: "invited" }] })).toBe(true);
    expect(drafts.isLastOwner(owner, { ...ready, members: [owner, second] })).toBe(false);
  });

  it("an empty commission or limit clears it", () => {
    const kiara = member("m-2", { commissionBps: 4000, maxPetsPerDay: 6 });
    const book = { ...ready, members: [kiara] };
    expect(drafts.payDraft(kiara)).toMatchObject({ commission: "40", perDay: "6", atOnce: "" });
    expect(drafts.payPlan({ memberId: "m-2", commission: "", perDay: "", atOnce: "2" }, book)).toEqual([
      { kind: "member", member: { ...kiara, commissionBps: undefined, maxPetsPerDay: undefined, maxPetsAtOnce: 2 } },
    ]);
    expect(drafts.payIsReady({ memberId: "m-2", commission: "120", perDay: "", atOnce: "" })).toBe(false);
  });

  it("the last day off is never before the first", () => {
    const draft = drafts.startOn(drafts.timeOffDraft("m-1", "2026-12-24", ids()), "2026-12-28");
    expect([draft.firstDay, draft.lastDay]).toEqual(["2026-12-28", "2026-12-28"]);
    expect(drafts.timeOffIsReady({ ...draft, lastDay: "2026-12-27" })).toBe(false);
  });
});

describe("the salon", () => {
  it("one location with the salon's name follows it", () => {
    const form = { ...drafts.salonForm(fresh, place), salonName: "Patitas Felices", phone: "787 555 0142" };
    expect(form.namesFollow).toBe(true);
    expect(drafts.salonFormPlan(form, fresh)).toMatchObject([
      { kind: "salon", salon: { name: "Patitas Felices" } },
      { kind: "location", location: { name: "Patitas Felices", phone: "+17875550142" } },
    ]);
    const called = { ...place, phone: "+17875550142" };
    const shown = drafts.salonForm({ ...fresh, locations: [called] }, called);
    expect(shown.phone).toBe("(787) 555-0142");
    expect(drafts.salonFormPlan(shown, { ...fresh, locations: [called] })).toEqual([]);
    expect(drafts.salonForm({ ...fresh, locations: [place, { ...place, id: "l-2" }] }, place).namesFollow).toBe(false);
  });

  it("a salon keeps one way for clients to arrive", () => {
    expect(drafts.rulesAreReady({ ...fresh.salon, offersWindows: false })).toBe(true);
    expect(drafts.rulesAreReady({ ...fresh.salon, offersWindows: false, offersExactTimes: false })).toBe(false);
  });
});
