import { describe, expect, it } from "vitest";
import type { Membership } from "@/core/account";
import { changeSaved, changeTrouble } from "@/core/bookingWords";
import { ChangesModel } from "@/core/changesModel";
import type { DayVisit } from "@/core/salon";
import { VisitModel } from "@/core/visitModel";
import { booked, calendar, exact, friday, thursday, window } from "./bookingFixtures";
import { frontDesk, groomer, salon } from "./fixtures";

const kiara = { id: "m-1", name: "Kiara Vega" };
const sonia = { id: "m-2", name: "Sonia Rosario" };

function open(some: Partial<DayVisit> = {}, membership: Membership = salon) {
  const entry = booked(some);
  const made = calendar({ details: [entry] }, membership);
  made.salon.setVisit(entry.detail);
  made.booking.take("m-1", window(thursday));
  const seen: DayVisit[] = [];
  const visit = new VisitModel(made.session, membership, "a-1", { detail: entry.detail, now: made.clock.read, onChange: (one) => seen.push(one) });
  return { ...made, visit, seen, model: new ChangesModel(visit, { now: made.clock.read }) };
}

describe("Changing a booked visit", () => {
  it("offers what the server takes, to owners and front desk only", () => {
    const { model } = open({ isConfirmed: false });
    expect([model.canMove, model.canReassign, model.canConfirm, model.canCancel, model.canMarkNoShow]).toEqual([true, true, true, true, true]);
    expect(open({}, frontDesk).model.canMove).toBe(true);
    expect(open({}, groomer).model.offersAny).toBe(false);
    // Before the drop-off time the server takes no no-show.
    expect(open({ steps: ["check_in", "cancel", "reschedule"] }).model.canMarkNoShow).toBe(false);
    const here = open({ status: "in_progress", steps: ["mark_ready"] }).model;
    expect([here.canMove, here.canReassign, here.canConfirm]).toEqual([false, true, false]);
    expect(open({ status: "completed", steps: [] }).model.offersAny).toBe(false);
  });

  it("moves the visit to another day and time", async () => {
    const { model, visit, seen, booking } = open();
    await model.startOver();
    expect(model.day).toBe(thursday);
    expect(booking.questions[0]).toMatchObject({ petId: "p-max", serviceIds: ["s-1"], movingVisitId: "a-1" });
    // Its own groomer comes first, and its own place counts as free.
    expect(model.open?.groomers[0]?.groomer.id).toBe("m-1");
    expect(model.open?.groomers[0]?.times).toHaveLength(3);
    await model.chooseDay(friday);
    model.chooseTime({ groomer: sonia, dropOff: exact(friday, 13) });
    expect(await model.move()).toBe("saved");
    expect(visit.visit?.groomer?.name).toBe("Sonia Rosario");
    expect(visit.visit?.isConfirmed).toBe(false);
    expect(model.saved).toBe("move");
    expect(seen).toHaveLength(1);
    // It can be checked in only on its day.
    expect(visit.mainStep).toBeUndefined();
    await model.startOver();
    await model.chooseDay(thursday);
    model.chooseTime({ groomer: sonia, dropOff: exact(thursday, 13) });
    expect(await model.move()).toBe("saved");
    expect(visit.mainStep).toBe("checkIn");
  });

  it("does not move a visit to where it already is", async () => {
    const { model } = open();
    await model.startOver();
    model.chooseTime({ groomer: kiara, dropOff: window(thursday) });
    expect(model.staysAsItIs).toBe(true);
    model.chooseTime({ groomer: sonia, dropOff: window(thursday) });
    expect(model.staysAsItIs).toBe(false);
  });

  it("shows what is still open when the place was just taken", async () => {
    const { model, booking } = open();
    await model.startOver();
    model.chooseTime({ groomer: sonia, dropOff: exact(thursday, 13) });
    booking.take("m-2", exact(thursday, 13));
    expect(await model.move()).toBe("notSaved");
    expect(model.trouble).toEqual({ work: "move", failure: { kind: "booking", reason: "full" } });
    expect(model.choice).toBeUndefined();
    expect(model.open?.groomers.find((entry) => entry.groomer.id === "m-2")?.times).toHaveLength(2);
  });

  it("gives the visit another groomer, and leaves out who is full then", async () => {
    const { model, visit, booking } = open();
    await model.startOver();
    expect(model.otherGroomers.free).toEqual([sonia]);
    expect(await model.reassign("m-2")).toBe("saved");
    expect(visit.visit?.groomer).toEqual(sonia);
    const other = open();
    other.booking.take("m-2", window(thursday));
    await other.model.startOver();
    expect(other.model.otherGroomers).toEqual({ free: [], full: [sonia] });
    expect(booking.changes[0]?.change).toEqual({ kind: "reassign", groomerId: "m-2" });
  });

  it("changes the services, and says why when they do not fit", async () => {
    const { model, booking } = open();
    expect(model.canChangeServices).toBe(true);
    booking.refuse("p-max", "full");
    expect(await model.changeServices(["s-1", "s-3"])).toBe("notSaved");
    expect(changeTrouble(model.trouble!, "Max", "UTC").detail).toBe("They need more time than the groomer has then. Move the appointment first, or choose fewer services.");
    const next = open();
    expect(await next.model.changeServices(["s-1", "s-3"])).toBe("saved");
    expect(next.visit.detail?.services.map((service) => service.id)).toEqual(["s-1", "s-3"]);
    expect(changeSaved("services", next.visit.visit!, "UTC")).toEqual({ head: "Services changed.", detail: "Full groom, Nail trim" });
    expect(open({ status: "checked_in", steps: ["accept_price"] }).model.canChangeServices).toBe(false);
    expect(open({}, groomer).model.canChangeServices).toBe(false);
  });

  it("confirms, cancels with a reason, and marks a no-show", async () => {
    const first = open({ isConfirmed: false });
    expect(await first.model.confirm()).toBe("saved");
    expect(first.visit.visit?.isConfirmed).toBe(true);
    expect(await first.model.cancel("Pet is sick")).toBe("saved");
    expect(first.visit.detail?.cancellationReason).toBe("Pet is sick");
    expect(first.model.offersAny).toBe(false);
    const second = open();
    expect(await second.model.markNoShow()).toBe("saved");
    expect(second.visit.visit?.status).toBe("no_show");
  });

  it("sends the same change again when no answer came", async () => {
    const { model, booking } = open();
    booking.loseAnswers(1);
    expect(await model.cancel("Pet is sick")).toBe("notSaved");
    expect(model.trouble?.failure).toEqual({ kind: "noAnswer" });
    expect(await model.cancel("Pet is sick")).toBe("saved");
    expect(booking.changes[1]?.attempt.key).toBe(booking.changes[0]?.attempt.key);
  });

  it("shows where the visit stands when someone changed it first", async () => {
    const { model, visit, booking, salon: api } = open();
    const here = booked({ status: "checked_in", steps: ["accept_price", "start"] });
    booking.setStatus("a-1", "checked_in");
    api.setVisit(here.detail);
    expect(await model.cancel("Pet is sick")).toBe("overtaken");
    expect(visit.visit?.status).toBe("checked_in");
    expect(model.canCancel).toBe(false);
  });
});
