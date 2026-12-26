import { beforeEach, describe, expect, test } from "vitest";
import type { Membership } from "@/core/account";
import { PriceDraft } from "@/core/priceDraft";
import type { BookedService, DayVisit, DocumentKind, Surcharge, VisitContact, VisitDetail, VisitStatus } from "@/core/salon";
import { ScriptedAccount, ScriptedSalon, stepsFrom } from "@/core/scripted";
import { discountText, doneLine, isOvertaken, troubleNotice, undoReasons } from "@/core/stepWords";
import { ScriptedBooking } from "@/core/scriptedBooking";
import { VisitModel } from "@/core/visitModel";
import { setLanguage } from "@/core/words";
import { rules } from "./bookingFixtures";
import * as fx from "./fixtures";

/** A visit moved step by step, against a salon that follows the server's rules. */

const ana: VisitContact = { id: "k-1", name: "Ana Rivera", phone: "+17875550123", isPrimary: true, mayPickUp: true };
const luis: VisitContact = { id: "k-2", name: "Luis Rivera", isPrimary: false, mayPickUp: true };
const groom: BookedService = { id: "s-1", name: { en: "Full groom", es: "Grooming completo" }, fromCents: 4500, toCents: 6000, isAddOn: false };
const nails: BookedService = { id: "s-2", name: { en: "Nail trim", es: "Corte de uñas" }, fromCents: 1000, toCents: 1000, isAddOn: true };
const matting: Surcharge = { id: "x-1", name: { en: "Matting", es: "Nudos" }, amountCents: 1500 };
const shedding: Surcharge = { id: "x-2", name: { en: "De-shedding", es: "Deslanado" }, amountCents: 1000 };

const teeth: BookedService = { id: "s-3", name: { en: "Teeth brushing", es: "Cepillado de dientes" }, fromCents: 1500, toCents: 1500, isAddOn: true };
const bath: BookedService = { id: "s-4", name: { en: "Bath", es: "Baño" }, fromCents: 3000, toCents: 3000, isAddOn: false };
const offers = [groom, bath, teeth];
const small = ({ id, name, fromCents, toCents, isAddOn }: BookedService) => ({ id, name, isAddOn, prices: { small: { fromCents, toCents } } });
/** The salon also has a service without a price for a small pet, and it stopped offering nail trims. */
const booking = new ScriptedBooking({
  rules: { ...rules, services: [small(groom), small(bath), small(teeth), { id: "s-9", name: groom.name, isAddOn: false, prices: {} }] },
  files: { "p-max": { agreedCents: { "s-4": 2500 } } },
});

function detail(
  status: VisitStatus,
  some: { accepted?: boolean; missing?: DocumentKind[]; contacts?: VisitContact[] } = {},
): VisitDetail {
  const accepted = some.accepted ?? false;
  return {
    visit: fx.visit("a-1", status, { isPriceAccepted: accepted, steps: stepsFrom(status) }),
    contacts: some.contacts ?? [ana, luis],
    events: [],
    acceptedTotalCents: accepted ? 5500 : undefined,
    missingAgreements: [],
    missingDocuments: some.missing ?? [],
    services: [groom, nails],
  };
}

function setup(start: VisitDetail, membership: Membership = fx.salon) {
  const salon = new ScriptedSalon({ locations: [fx.sanJuan], visits: [start], surcharges: [matting, shedding], services: [bath, teeth] });
  const { session } = fx.session(new ScriptedAccount(fx.person({ salons: [membership] })), salon, true, { booking });
  const clock = new fx.TestClock(fx.morning);
  const seen: DayVisit[] = [];
  const model = new VisitModel(session, membership, "a-1", {
    detail: start,
    now: clock.read,
    onChange: (visit) => seen.push(visit),
  });
  return { model, salon, clock, seen, session };
}

beforeEach(() => setLanguage("en"));

describe("Steps of a visit", () => {
  test("A visit goes from arriving to ready, and each step shows only after the salon confirms it", async () => {
    const s = setup(detail("scheduled"));
    expect(s.model.mainStep).toBe("checkIn");
    expect(await s.model.checkIn()).toBe("saved");
    expect(s.model.visit?.status).toBe("checked_in");
    expect(s.model.visit?.statusSince).toEqual(fx.morning);
    expect(s.model.mainStep).toBe("confirmPrice");

    const draft = new PriceDraft(s.model.detail!);
    draft.surcharges = [matting, shedding];
    draft.raise("s-1");
    draft.toggle(matting);
    expect(await s.model.accept(draft.accepted("es"))).toBe("saved");
    expect(s.model.visit?.isPriceAccepted).toBe(true);
    expect(s.model.detail?.acceptedTotalCents).toBe(7500);
    expect(s.model.mainStep).toBe("start");

    expect(await s.model.start()).toBe("saved");
    expect(s.model.visit?.status).toBe("in_progress");
    expect(s.model.mainStep).toBe("markReady");

    expect(await s.model.markReady("complete")).toBe("saved");
    expect(s.model.visit?.status).toBe("ready");
    expect(s.model.mainStep).toBeUndefined();
    expect(s.model.trouble).toBeUndefined();
    expect(s.model.saves).toBe(4);

    // Today heard about every move, in order. The price reaches it twice: when it is saved, then with the balance.
    expect(s.seen.map((visit) => visit.status)).toEqual(["checked_in", "checked_in", "checked_in", "in_progress", "ready"]);
    expect(s.seen.map((visit) => visit.dueCents)).toEqual([0, 0, 7500, 7500, 7500]);
    expect(s.salon.received).toHaveLength(4);
  });

  test("What was saved is said once, after the salon confirms it, and never for a step that failed", async () => {
    const s = setup(detail("scheduled"));
    s.salon.loseAnswers(1);
    const first = s.model.checkIn();
    expect(s.model.working).toBe("checkingIn");
    expect(s.model.done).toBeUndefined();
    expect(await first).toBe("notSaved");
    expect(s.model.done).toBeUndefined();

    // The same try again. The salon confirms it now, so now it is said.
    expect(await s.model.checkIn()).toBe("saved");
    expect(s.model.done).toBe("checkingIn");
    expect(doneLine("checkingIn", "Max")).toBe("Max is checked in");
    s.model.settle();
    await s.model.load();
    expect(s.model.done).toBeUndefined();

    // Somebody else was first: the screen says so and confirms nothing.
    s.salon.setVisit(detail("in_progress"));
    expect(await s.model.undoCheckIn("Wrong pet")).toBe("overtaken");
    expect(s.model.done).toBeUndefined();
  });

  test("With no connection nothing changes on screen, and the step can be sent again", async () => {
    const s = setup(detail("scheduled"));
    s.salon.fail("apply", { kind: "offline" });
    expect(await s.model.checkIn()).toBe("notSaved");
    expect(s.model.visit?.status).toBe("scheduled");
    expect(s.model.trouble).toEqual({ work: "checkingIn", failure: { kind: "offline" } });
    expect(isOvertaken(s.model.trouble!)).toBe(false);
    expect(s.model.mainStep).toBe("checkIn");
    expect(s.seen).toEqual([]);
    expect(s.salon.received).toEqual([]);

    s.salon.succeed("apply");
    expect(await s.model.checkIn()).toBe("saved");
    expect(s.model.visit?.status).toBe("checked_in");
    expect(s.model.trouble).toBeUndefined();
  });

  test("A pet whose appointment was moved to another day is not checked in, and the screen says which day it is for", async () => {
    const s = setup(detail("scheduled"));
    const friday = fx.after(24 * 60);
    const { visit } = detail("scheduled");
    s.salon.setVisit({ ...detail("scheduled"), visit: { ...visit, dropOffFrom: friday, dropOffTo: friday, steps: stepsFrom("scheduled", false) } });
    expect(await s.model.checkIn()).toBe("overtaken");
    expect(s.model.visit).toMatchObject({ status: "scheduled", dropOffFrom: friday });
    expect(s.model.mainStep).toBeUndefined();
    expect(isOvertaken(s.model.trouble!)).toBe(true);
    expect(troubleNotice(s.model.trouble!, fx.sanJuan.timeZone)).toEqual({
      head: "Not checked in.",
      detail: "This appointment is for Friday, December 25. Move it to today first.",
    });
    s.model.take(detail("scheduled"));
    expect(s.model.trouble).toBeUndefined();
    expect(s.model.mainStep).toBe("checkIn");
  });

  test("A check-in that found no connection keeps its time, and goes through after midnight", async () => {
    const s = setup(detail("scheduled"));
    s.clock.now = fx.after(14 * 60 + 50);
    const late = s.clock.now;
    s.salon.fail("apply", { kind: "offline" });
    expect(await s.model.checkIn()).toBe("notSaved");
    s.clock.now = fx.after(15 * 60 + 10);
    const { visit } = detail("scheduled");
    s.salon.setVisit({ ...detail("scheduled"), visit: { ...visit, steps: stepsFrom("scheduled", false) } });
    await s.model.load();
    expect(s.model.mainStep).toBe("checkIn");
    s.salon.succeed("apply");
    expect(await s.model.checkIn()).toBe("saved");
    expect(s.model.visit).toMatchObject({ status: "checked_in", statusSince: late });
  });

  test("A step whose answer is lost is sent again as the same try, so the salon applies it once", async () => {
    const s = setup(detail("scheduled"));
    s.salon.loseAnswers(1);
    expect(await s.model.checkIn()).toBe("notSaved");
    // The salon has it. The browser does not know, so the screen still shows the visit as arriving.
    expect(s.model.visit?.status).toBe("scheduled");
    expect(s.model.trouble?.failure).toEqual({ kind: "noAnswer" });

    s.clock.now = fx.after(1.5);
    expect(await s.model.checkIn()).toBe("saved");
    expect(s.model.visit?.status).toBe("checked_in");
    expect(s.salon.received).toHaveLength(2);
    expect(s.salon.received[0]?.attempt).toEqual(s.salon.received[1]?.attempt);
    // The check-in keeps the time of the first press, not of the second.
    expect(s.model.visit?.statusSince).toEqual(fx.morning);
    expect(s.model.detail?.events).toHaveLength(1);
  });

  test("A step that was saved without an answer stops being called unsaved once the visit is read again", async () => {
    const s = setup(detail("scheduled"));
    s.salon.loseAnswers(1);
    expect(await s.model.checkIn()).toBe("notSaved");
    expect(s.model.trouble).toBeDefined();
    await s.model.load();
    expect(s.model.visit?.status).toBe("checked_in");
    expect(s.model.trouble).toBeUndefined();
  });

  test("A different step after a failure is a new try", async () => {
    const s = setup(detail("in_progress", { accepted: true }));
    s.salon.fail("apply", { kind: "offline" });
    expect(await s.model.markReady("complete")).toBe("notSaved");
    s.salon.succeed("apply");
    s.salon.loseAnswers(1);
    expect(await s.model.markReady("partial", "Se puso nerviosa")).toBe("notSaved");
    expect(await s.model.markReady("partial", "Se puso nerviosa")).toBe("saved");
    expect(s.salon.received).toHaveLength(2);
    expect(s.salon.received[0]?.attempt).toEqual(s.salon.received[1]?.attempt);
    expect(s.salon.received[0]?.what).toEqual({ change: { kind: "markReady", outcome: "partial", reason: "Se puso nerviosa" } });
  });

  test("A second press while the first is on its way sends nothing", async () => {
    const s = setup(detail("scheduled"));
    const outcomes = await Promise.all([s.model.checkIn(), s.model.checkIn()]);
    expect(outcomes).toContain("saved");
    expect(s.salon.received).toHaveLength(1);
    expect(s.model.visit?.status).toBe("checked_in");
  });

  test("A step someone else already took is not sent twice: the screen shows where the visit stands", async () => {
    const s = setup(detail("scheduled"));
    // Another device checked the pet in and started.
    s.salon.setVisit(detail("in_progress", { accepted: true }));
    expect(await s.model.checkIn()).toBe("overtaken");
    expect(s.model.visit?.status).toBe("in_progress");
    expect(isOvertaken(s.model.trouble!)).toBe(true);
    expect(s.model.mainStep).toBe("markReady");
  });

  test("A visit that is gone says so", async () => {
    const s = setup(detail("scheduled"));
    s.salon.fail("apply", { kind: "notFound" });
    expect(await s.model.checkIn()).toBe("overtaken");
    expect(s.model.trouble?.failure).toEqual({ kind: "notFound" });
  });

  test("A session that ended signs the person out instead of reporting a failed step", async () => {
    const s = setup(detail("scheduled"));
    s.salon.fail("apply", { kind: "signedOut" });
    expect(await s.model.checkIn()).toBe("notSaved");
    expect(s.model.trouble).toBeUndefined();
    expect(s.session.phase).toEqual({ kind: "signedOut" });
  });

  test("Grooming cannot start while something required is missing, except by an owner who says why", async () => {
    const blocked = detail("checked_in", { accepted: true, missing: ["vaccination_record"] });
    expect(setup(blocked, fx.frontDesk).model.mainStep).toBeUndefined();
    expect(setup(blocked, fx.groomer).model.mainStep).toBeUndefined();

    const s = setup(blocked);
    expect(s.model.mainStep).toBe("startAnyway");
    expect(await s.model.start("La dueña trae el certificado mañana")).toBe("saved");
    expect(s.salon.received.at(-1)?.what).toEqual({
      change: { kind: "start", exceptionReason: "La dueña trae el certificado mañana" },
    });
  });

  test("The app offers only the steps the server lists", () => {
    const arriving = detail("scheduled");
    arriving.visit.steps = [];
    expect(setup(arriving).model.mainStep).toBeUndefined();

    const grooming = detail("in_progress", { accepted: true });
    grooming.visit.steps = ["mark_ready"];
    const model = setup(grooming).model;
    expect(model.mainStep).toBe("markReady");
    expect(model.canChangePrice).toBe(false);
  });

  test("Owners and front desk can undo a check-in, a groomer cannot", async () => {
    const checkedIn = detail("checked_in");
    expect(setup(checkedIn).model.canUndoCheckIn).toBe(true);
    expect(setup(checkedIn, fx.frontDesk).model.canUndoCheckIn).toBe(true);
    expect(setup(checkedIn, fx.groomer).model.canUndoCheckIn).toBe(false);
    expect(setup(detail("in_progress", { accepted: true })).model.canUndoCheckIn).toBe(false);

    const s = setup(checkedIn);
    const reason = undoReasons()[0]!;
    expect(await s.model.undoCheckIn(reason)).toBe("saved");
    expect(s.model.visit?.status).toBe("scheduled");
    expect(s.model.detail?.events.at(-1)?.correctionReason).toBe("Wrong pet");
    expect(s.model.mainStep).toBe("checkIn");
  });

  test("The price can be agreed again while the pet is in the salon", async () => {
    const s = setup(detail("in_progress", { accepted: true }));
    expect(s.model.canChangePrice).toBe(true);
    const draft = new PriceDraft(s.model.detail!);
    draft.surcharges = [matting];
    draft.toggle(matting);
    expect(await s.model.accept(draft.accepted("en"))).toBe("saved");
    expect(s.model.detail?.acceptedTotalCents).toBe(7000);
    expect(s.model.visit?.status).toBe("in_progress");
  });

  test("A price that was not saved leaves the visit without an accepted price", async () => {
    const s = setup(detail("checked_in"));
    s.salon.fail("accept", { kind: "offline" });
    expect(await s.model.accept(new PriceDraft(s.model.detail!).accepted("es"))).toBe("notSaved");
    expect(s.model.visit?.isPriceAccepted).toBe(false);
    expect(s.model.detail?.acceptedTotalCents).toBeUndefined();
    expect(s.model.trouble?.work).toBe("savingPrice");
    expect(s.model.mainStep).toBe("confirmPrice");
  });

  test("The extra charges are read once, and a failure leaves the price usable without them", async () => {
    const s = setup(detail("checked_in"));
    s.salon.fail("surcharges", { kind: "offline" });
    await s.model.loadSurcharges();
    expect(s.model.surcharges).toBeUndefined();
    expect(s.model.surchargesFailure).toEqual({ kind: "offline" });

    s.salon.succeed("surcharges");
    await s.model.loadSurcharges();
    expect(s.model.surcharges).toEqual([matting, shedding]);
    expect(s.model.surchargesFailure).toBeUndefined();

    await s.model.loadSurcharges();
    expect(s.salon.calls.filter((call) => call === "surcharges")).toHaveLength(2);
  });

  test("The price starts at what was booked and moves only inside the quoted range", () => {
    const draft = new PriceDraft(detail("checked_in"));
    expect(draft.totalCents).toBe(5500);
    expect(draft.services.map(PriceDraft.isRange)).toEqual([true, false]);
    expect(draft.canLower("s-1")).toBe(false);
    expect(draft.canRaise("s-2")).toBe(false);

    draft.lower("s-1");
    expect(draft.totalCents).toBe(5500);
    for (let press = 0; press < 5; press += 1) draft.raise("s-1");
    expect(draft.services[0]?.cents).toBe(6000);
    expect(draft.canRaise("s-1")).toBe(false);
    draft.raise("s-2");
    expect(draft.services[1]?.cents).toBe(1000);
    draft.lower("s-1");
    expect(draft.totalCents).toBe(6500);
  });

  test("A range that does not divide by five dollars still reaches both of its ends", () => {
    const odd = detail("checked_in");
    odd.services = [{ id: "s-9", name: { en: "Bath", es: "Baño" }, fromCents: 4200, toCents: 5800, isAddOn: false }];
    const draft = new PriceDraft(odd);
    const seen = [draft.totalCents];
    while (draft.canRaise("s-9")) {
      draft.raise("s-9");
      seen.push(draft.totalCents);
    }
    expect(seen).toEqual([4200, 4700, 5200, 5700, 5800]);
    while (draft.canLower("s-9")) draft.lower("s-9");
    expect(draft.totalCents).toBe(4200);
  });

  test("Extras cost what the price list says and go to the server after the services", () => {
    const draft = new PriceDraft(detail("checked_in"));
    draft.surcharges = [matting, shedding];
    draft.toggle(shedding);
    draft.toggle(matting);
    expect(draft.totalCents).toBe(8000);
    draft.toggle(shedding);
    expect(draft.includes(shedding)).toBe(false);
    expect(draft.totalCents).toBe(7000);

    draft.acceptedBy = draft.people[1]!;
    draft.method = "phone";
    expect(draft.accepted("es")).toEqual({
      lines: [
        { kind: "service", id: "s-1", cents: 4500 },
        { kind: "service", id: "s-2", cents: 1000 },
        { kind: "surcharge", id: "x-1", cents: 1500, reason: "Nudos" },
      ],
      contactId: "k-2",
      acceptedBy: "Luis Rivera",
      method: "phone",
    });
  });

  test("A price agreed again starts from the one the client accepted, extras included", async () => {
    const s = setup(detail("checked_in"));
    const first = new PriceDraft(s.model.detail!, { surcharges: () => [matting, shedding] });
    first.raise("s-1");
    first.raise("s-1");
    first.toggle(matting);
    expect(await s.model.accept(first.accepted("es"))).toBe("saved");

    // The extra charges are not read yet, so the ones accepted stand on their own.
    const read: { list?: Surcharge[] } = {};
    const again = new PriceDraft(s.model.detail!, { surcharges: () => read.list });
    expect(again.totalCents).toBe(8000);
    read.list = [matting, shedding];
    expect(again.includes(matting)).toBe(true);
    expect(again.totalCents).toBe(8000);
    again.toggle(shedding);
    expect(await s.model.accept(again.accepted("es"))).toBe("saved");
    expect(s.model.detail?.acceptedTotalCents).toBe(9000);
    expect(s.model.detail?.acceptedLines?.map((line) => line.cents)).toEqual([5500, 1000, 1500, 1000]);
  });

  test("Services join and leave the price, and the visit follows once the client accepts", async () => {
    const s = setup(detail("checked_in"));
    await s.model.loadOffers();
    const draft = new PriceDraft(s.model.detail!, { offers: () => s.model.offers });
    // The salon's order, with the nail trim it stopped offering first because it is on the visit.
    expect(draft.offers?.map((offer) => offer.id)).toEqual(["s-2", "s-1", "s-4", "s-3"]);
    // A price agreed for this pet stands in for the price of its size.
    expect(draft.offers?.find((offer) => offer.id === "s-4")?.fromCents).toBe(2500);
    draft.raise("s-1");
    draft.toggleService("s-3");
    expect(draft.totalCents).toBe(7500);
    // A service that comes back has the price it had.
    draft.toggleService("s-1");
    draft.toggleService("s-1");
    expect(draft.services.find((line) => line.service.id === "s-1")?.cents).toBe(4500);
    draft.toggleService("s-2");
    expect(await s.model.accept(draft.accepted("en"))).toBe("saved");
    expect(s.model.detail?.services.map((service) => service.id)).toEqual(["s-1", "s-3"]);
    expect(s.model.visit?.services.map((name) => name.en)).toEqual(["Full groom", "Teeth brushing"]);
  });

  test("The last service stays, and only an owner swaps a main service for a cheaper one", () => {
    const draft = new PriceDraft({ ...detail("checked_in"), services: [groom] }, { offers: () => offers });
    draft.toggleService("s-1");
    expect(draft.has("s-1")).toBe(true);
    draft.toggleService("s-4");
    draft.toggleService("s-1");
    expect(draft.needsOwner).toBe(true);
    draft.toggleService("s-3");
    // Together they cost what was quoted. An add-on does not make up for a cheaper main service.
    expect(draft.totalCents).toBe(4500);
    expect(draft.needsOwner).toBe(true);
    const addOn = new PriceDraft({ ...detail("checked_in"), services: [groom, teeth] }, { offers: () => offers });
    addOn.toggleService("s-3");
    expect(addOn.needsOwner).toBe(false);
    // The nail trim is on the visit, and the salon stopped offering it since.
    const gone = new PriceDraft({ ...detail("checked_in"), services: [groom, nails] }, { offers: () => offers });
    gone.toggleService("s-2");
    expect(gone.needsOwner).toBe(false);
  });

  test("Only an owner takes away from the price the client accepted", () => {
    const before: VisitDetail = {
      ...detail("in_progress"),
      services: [groom],
      acceptedTotalCents: 7000,
      acceptedLines: [
        { kind: "service", id: "s-1", cents: 5500 },
        { kind: "surcharge", id: matting.id, cents: 1500, reason: "Matting" },
      ],
    };
    const agreed = () => new PriceDraft(before, { offers: () => offers, surcharges: () => [] });
    const draft = agreed();
    // The salon stopped using this charge, or changed it. What was accepted stands.
    expect(draft.surcharges.map((one) => one.amountCents)).toEqual([1500]);
    expect(draft.totalCents).toBe(7000);
    expect(draft.needsOwner).toBe(false);
    draft.raise("s-1");
    expect(draft.needsOwner).toBe(false);
    draft.lower("s-1");
    draft.lower("s-1");
    expect(draft.needsOwner).toBe(true);
    // Another main service does not make up for one that costs less.
    draft.toggleService("s-4");
    expect(draft.needsOwner).toBe(true);
    const without = agreed();
    without.toggle(without.surcharges[0]!);
    expect(without.needsOwner).toBe(true);
  });

  test("A discount in dollars or percent shows the new total and needs a reason", () => {
    const draft = new PriceDraft(detail("checked_in"));
    draft.surcharges = [matting];
    draft.toggle(matting);
    draft.discount = { way: "dollars", amount: "", reason: "Tenth visit" };
    expect(draft.discountProblem).toBe("nothing");
    expect(draft.totalCents).toBe(7000);
    draft.discount.amount = "7.50";
    expect(draft.discountProblem).toBeUndefined();
    expect(draft.totalCents).toBe(6250);
    draft.discount = { way: "percent", amount: "12.5", reason: " " };
    expect(draft.discountCents).toBe(875);
    expect(draft.discountProblem).toBe("noReason");
    draft.discount = { way: "percent", amount: "101", reason: "Too kind" };
    expect(draft.discountProblem).toBe("tooMuch");
    expect(draft.totalCents).toBe(7000);
    expect(discountText(draft)).toBe("The most you can take off is $70.00.");
    draft.discount.amount = "ten";
    expect(discountText(draft)).toBe("Write a percent, such as 10.");
    draft.discount = { way: "percent", amount: "10", reason: " Tenth visit " };
    expect(draft.accepted("en").lines.at(-1)).toEqual({ kind: "discount", cents: -700, reason: "Tenth visit" });
  });

  test("A discount stays when the price is agreed again", async () => {
    const s = setup(detail("checked_in"));
    const first = new PriceDraft(s.model.detail!);
    first.discount = { way: "percent", amount: "10", reason: "Tenth visit" };
    expect(await s.model.accept(first.accepted("en"))).toBe("saved");
    const again = new PriceDraft(s.model.detail!, { surcharges: () => [matting] });
    expect(again.discount).toEqual({ way: "dollars", amount: "5.50", reason: "Tenth visit" });
    again.toggle(matting);
    expect(again.totalCents).toBe(6450);
  });

  test("Once the pet is ready the price only goes down, on the lines the client accepted", async () => {
    const s = setup(detail("checked_in"));
    const first = new PriceDraft(s.model.detail!, { surcharges: () => [matting] });
    first.toggle(matting);
    await s.model.accept(first.accepted("en"));
    await s.model.markReady("complete");
    expect(s.model.canLowerPrice).toBe(true);
    expect(s.model.canChangePrice).toBe(false);
    // The salon's list costs more today. What was accepted stands.
    const draft = new PriceDraft(s.model.detail!, { surcharges: () => [{ ...matting, amountCents: 9900 }] });
    expect(draft.onlyLowers).toBe(true);
    expect(draft.discountProblem).toBe("nothing");
    draft.discount = { way: "dollars", amount: "10", reason: "Waited too long" };
    expect(draft.totalCents).toBe(6000);
    expect(await s.model.accept(draft.accepted("en"))).toBe("saved");
    expect(s.model.done).toBe("loweringPrice");
    expect(s.model.detail?.acceptedTotalCents).toBe(6000);
    const higher = new PriceDraft(s.model.detail!);
    higher.discount!.amount = "5";
    expect(higher.discountProblem).toBe("notLower");
    expect(discountText(higher)).toBe("The new price has to be lower than $60.00.");
  });

  test("A ready pet goes back to grooming with a reason", async () => {
    const s = setup(detail("ready", { accepted: true }));
    expect(s.model.canReturnToGrooming).toBe(true);
    expect(await s.model.returnToGrooming("Needs more work")).toBe("saved");
    expect(s.model.visit?.status).toBe("in_progress");
    expect(s.model.detail?.events.at(-1)).toMatchObject({ from: "ready", correctionReason: "Needs more work" });
    expect(s.model.mainStep).toBe("markReady");
    expect(doneLine("returning", "Max")).toBe("Max is back in grooming");
    // Neither step is offered to someone the server does not offer it to.
    const other = setup({ ...detail("ready"), visit: fx.visit("a-1", "ready", { steps: [] }) });
    expect([other.model.canReturnToGrooming, other.model.canLowerPrice]).toEqual([false, false]);
  });

  test("The main contact is the one who accepts unless staff pick someone else, and a household with no contact uses the client's name", () => {
    expect(new PriceDraft(detail("checked_in", { contacts: [luis, ana] })).acceptedBy.name).toBe("Ana Rivera");
    expect(new PriceDraft(detail("checked_in", { contacts: [luis] })).acceptedBy.contactId).toBe("k-2");
    const alone = new PriceDraft(detail("checked_in", { contacts: [] }));
    expect(alone.people).toEqual([{ name: "Ana Rivera" }]);
    expect(alone.accepted("en").contactId).toBeUndefined();
  });

  test("A failed step says what did not happen and why", () => {
    const zone = fx.sanJuan.timeZone;
    const offline = troubleNotice({ work: "checkingIn", failure: { kind: "offline" } }, zone);
    expect(offline.head).toBe("Not checked in.");
    expect(offline.detail).toBe("This device has no connection.");

    const refused = troubleNotice({ work: "starting", failure: { kind: "refused", reason: "documentMissing" } }, zone);
    expect(refused.head).toBe("Not started.");
    expect(refused.detail).toBe("A required document is missing.");

    const moved = {
      work: "checkingIn" as const,
      failure: { kind: "moved" as const, conflict: { status: "checked_in" as const, byName: "Kiara Vega", at: fx.after(12) } },
    };
    expect(isOvertaken(moved)).toBe(true);
    expect(troubleNotice(moved, zone).head).toBe("Already changed.");
    expect(troubleNotice(moved, zone).detail).toBe("Kiara Vega changed this visit at 9:12\u00a0AM. This screen shows where it stands now.");

    const unnamed = troubleNotice({ work: "checkingIn", failure: { kind: "moved", conflict: { status: "checked_in" } } }, zone);
    expect(unnamed.detail.startsWith("Someone else changed this visit first.")).toBe(true);

    setLanguage("es");
    expect(troubleNotice(moved, zone).detail).toBe("A las\u00a09:12\u00a0a.\u00a0m., Kiara Vega cambió esta visita. Esta pantalla muestra cómo está ahora.");
    expect(troubleNotice({ work: "markingReady", failure: { kind: "noAnswer" } }, zone).detail).toBe(
      "El servidor no respondió. Intentar de nuevo no lo guarda dos veces.",
    );
  });
});

describe("A read that left before a step", () => {
  /** Keeps the next read of the visit back, and answers it with the visit as it stood when it was asked. */
  function holdRead(salon: ScriptedSalon) {
    let release = () => {};
    const usual = salon.visit.bind(salon);
    salon.visit = async (id) => {
      salon.visit = usual;
      const stood = await usual(id);
      await new Promise<void>((resolve) => (release = resolve));
      return stood;
    };
    return () => release();
  }

  test("does not take the step back on the screen", async () => {
    const s = setup(detail("scheduled"));
    const answer = holdRead(s.salon);
    const opening = s.model.load();
    expect(await s.model.checkIn()).toBe("saved");
    answer();
    await opening;
    expect(s.model.visit?.status).toBe("checked_in");
    expect(s.seen.at(-1)?.status).toBe("checked_in");
  });

  test("does not hide a price that was accepted, nor what it leaves to pay", async () => {
    const s = setup(detail("checked_in"));
    const answer = holdRead(s.salon);
    const opening = s.model.load();
    const saving = s.model.accept(new PriceDraft(s.model.detail!).accepted("es"));
    await new Promise((resolve) => setTimeout(resolve));
    answer();
    await opening;
    expect(await saving).toBe("saved");
    expect(s.model.visit?.isPriceAccepted).toBe(true);
    expect(s.model.visit?.dueCents).toBe(5500);
  });
});
