import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Failure } from "@/core/failure";
import { type FlaggedChange, liveReview } from "@/core/review";
import { ReviewModel } from "@/core/reviewModel";
import { ScriptedReview } from "@/core/reviewScripted";
import { attempted, countText, notApplied, reviewDayTitle, reviewFacts, whyNot } from "@/core/reviewWords";
import type { VisitDetail, VisitEvent, VisitStatus } from "@/core/salon";
import { ScriptedAccount, ScriptedSalon } from "@/core/scripted";
import { Session } from "@/core/session";
import { setLanguage } from "@/core/words";
import { routeFrom, pathOf } from "@/ui/router";
import * as fx from "./fixtures";

const plain = (text: string) => text.replace(/[\u202f\u00a0]/g, " ");
const zone = fx.sanJuan.timeZone;
const now = fx.after(6 * 60);

const change = (some: Partial<FlaggedChange> = {}): FlaggedChange => ({
  id: "c-1",
  memberId: "m-3",
  step: "checkIn",
  visitId: "a-1",
  at: fx.after(315),
  receivedAt: fx.after(316),
  written: {},
  ...some,
});

const event = (status: VisitStatus, minutes: number, some: Partial<VisitEvent> = {}): VisitEvent => ({
  id: `${status}-${minutes}`,
  status,
  from: "scheduled",
  at: fx.after(minutes),
  actorId: "m-1",
  ...some,
});

const detail = (status: VisitStatus, events: VisitEvent[], petName = "Luna"): VisitDetail => ({
  visit: { ...fx.visit("a-1", status), petName },
  contacts: [],
  events,
  missingAgreements: [],
  missingDocuments: [],
  services: [],
});

const booked = event("scheduled", -4000, { from: undefined });

function setup(changes: FlaggedChange[], visits: VisitDetail[] = [detail("cancelled", [booked, event("cancelled", 200)])]) {
  const review = new ScriptedReview(changes);
  const salon = new ScriptedSalon({ locations: [fx.sanJuan], staff: [fx.kiara, fx.sonia, fx.deskOnly], visits });
  const account = new ScriptedAccount(fx.person({ salons: [fx.salon] }));
  const made = fx.session(account, salon);
  const session = new Session(account, salon, made.memory, { kind: "signedIn", person: account.person }, { ...made.session.desk, review });
  return { model: new ReviewModel(session, fx.salon, () => now), review, salon, session };
}

beforeEach(() => setLanguage("en"));

describe("reading what waits for a review", () => {
  it("says who took the step, on which pet and when, and why it was not applied", async () => {
    const { model } = setup([change()]);
    await model.load();
    const [entry] = model.entries!;
    expect(plain(attempted(entry!, model.zone))).toBe("Andrés Colón checked Luna in at 2:15 PM");
    expect(notApplied(entry!)).toBe("Luna's check-in was not applied");
    expect(whyNot(entry!)).toBe("The appointment had been cancelled.");
    setLanguage("es");
    expect(notApplied(entry!)).toBe("No se aplicó la llegada de Luna");
    expect(plain(attempted(entry!, model.zone))).toBe("Andrés Colón registró la llegada de Luna a las 2:15 p. m.");
    expect(whyNot(entry!)).toBe("La cita se había cancelado.");
  });

  it("a person who left and a visit that is gone still leave a sentence to read", async () => {
    const { model } = setup([change({ memberId: "m-9", visitId: "a-9" })]);
    await model.load();
    const [entry] = model.entries!;
    expect(plain(attempted(entry!, zone))).toBe("Someone who left the salon checked a pet in at 2:15 PM");
    expect(notApplied(entry!)).toBe("A pet's check-in was not applied");
    expect(whyNot(entry!)).toBe("The visit had already changed.");
  });

  it("puts the steps under the day they were taken", async () => {
    const { model } = setup([change(), change({ id: "c-2", at: fx.after(-24 * 60) }), change({ id: "c-3", at: fx.after(-24 * 60 - 5) }), change({ id: "c-4", at: fx.after(-72 * 60) })]);
    await model.load();
    expect(model.days.map((day) => [reviewDayTitle(day.entries[0]!, now, zone), day.entries.length])).toEqual([
      ["Today", 1],
      ["Yesterday", 2],
      ["Monday, December 21", 1],
    ]);
  });

  it("reads twenty at a time and goes on from the last one", async () => {
    const { model } = setup(Array.from({ length: 25 }, (_, index) => change({ id: `c-${index}` })));
    await model.load();
    expect([model.entries?.length, model.hasMore]).toEqual([20, true]);
    await model.loadMore();
    expect([model.entries?.length, model.hasMore]).toEqual([25, false]);
    expect(new Set(model.entries?.map((entry) => entry.change.id)).size).toBe(25);
  });

  it("an older page that fails keeps what is on the screen and can be asked for again", async () => {
    const { model, review } = setup(Array.from({ length: 21 }, (_, index) => change({ id: `c-${index}` })));
    await model.load();
    review.fail("waiting", { kind: "offline" });
    await model.loadMore();
    expect(model.moreFailure).toEqual({ kind: "offline" });
    expect(model.entries).toHaveLength(20);
    review.succeed("waiting");
    await model.loadMore();
    expect(model.moreFailure).toBeUndefined();
    expect(model.entries).toHaveLength(21);
  });

  it("without a connection it says so, and reads again later", async () => {
    const { model, review } = setup([change()]);
    review.fail("waiting", { kind: "offline" });
    await model.load();
    expect([model.entries, model.failure]).toEqual([undefined, { kind: "offline" }]);
    review.succeed("waiting");
    await model.load();
    expect([model.entries?.length, model.failure]).toEqual([1, undefined]);
  });

  it("counts what waits for the row in More", async () => {
    const few = setup([change(), change({ id: "c-2" })]);
    await few.model.count();
    expect(few.model.waiting).toEqual({ count: 2, hasMore: false });
    const many = setup(Array.from({ length: 101 }, (_, index) => change({ id: `c-${index}` })));
    await many.model.count();
    expect(many.model.waiting).toEqual({ count: 100, hasMore: true });
    expect(countText(many.model)).toBe("100+");
  });

  it("a count that failed is not the same as none", async () => {
    const { model, review } = setup([]);
    expect(countText(model)).toBe("");
    await model.count();
    expect(countText(model)).toBe("None");
    review.fail("waiting", { kind: "offline" });
    await model.count();
    // The number from before may be wrong by now, so it does not stay.
    expect(countText(model)).toBe("Check changes");
    review.succeed("waiting");
    await model.count();
    expect(countText(model)).toBe("None");
  });
});

describe("why a step was not applied", () => {
  it.each<[FlaggedChange["step"], VisitStatus, string]>([
    ["checkIn", "no_show", "The visit had been marked as a no-show."],
    ["startGrooming", "scheduled", "The pet was not checked in."],
    ["markReady", "checked_in", "Grooming had not started."],
    ["completePickup", "in_progress", "The pet was not ready for pickup."],
    ["acceptPrice", "ready", "The pet was already ready for pickup."],
    ["acceptPrice", "completed", "The pet had already been picked up."],
    [undefined, "ready", "The visit had already changed."],
  ])("%s on a visit that was %s", (step, status, words) => {
    expect(whyNot({ change: change({ step }), detail: detail(status, [booked, event(status, 100)]) })).toBe(words);
  });

  it("goes by where the visit stood when the step arrived, and not by what came after or was heard of later", () => {
    const events = [booked, event("cancelled", 200), event("scheduled", 330, { from: "cancelled" })];
    expect(whyNot({ change: change(), detail: detail("scheduled", events) })).toBe("The appointment had been cancelled.");
    const heardLater = [booked, event("cancelled", 200), event("no_show", 300, { recordedAt: fx.after(400) })];
    expect(whyNot({ change: change(), detail: detail("no_show", heardLater) })).toBe("The appointment had been cancelled.");
  });

  it("keeps what was written with the step, who changed the visit first, where it stands now and when a late step was sent", () => {
    const late = change({ step: "completePickup", receivedAt: fx.after(400), written: { pickedUpBy: "Marta Rivera", authorizedBy: "Javier Rivera" } });
    const events = [booked, event("in_progress", 60, { from: "checked_in", actorId: "m-2" }), event("ready", 410, { from: "in_progress" })];
    const facts = reviewFacts({ change: late, detail: { ...detail("ready", events), visit: fx.visit("a-1", "ready", { statusSince: fx.after(410) }) } }, (id) => (id === "m-2" ? "Sonia Rosario" : undefined), zone);
    expect(facts.map((fact) => [fact.label, plain(fact.value), fact.note && plain(fact.note)])).toEqual([
      ["Picked up by", "Marta Rivera", undefined],
      ["Authorized by", "Javier Rivera", undefined],
      ["Grooming started", "Sonia Rosario", "10:00 AM"],
      ["Visit now", "Ready since 3:50 PM", undefined],
      ["Sent", "3:40 PM", undefined],
    ]);
  });
});

describe("marking a change as reviewed", () => {
  it("says so only once the server confirmed it, with the note, and the visit stays as it is", async () => {
    const { model, review, salon } = setup([change()]);
    await model.load();
    const saving = model.finish("c-1", "  She came later ");
    expect(model.sender.working).toBe("reviewing");
    expect(await saving).toBe(true);
    expect(review.received).toMatchObject([{ changeId: "c-1", note: "She came later" }]);
    // It stays until the confirmation was read.
    expect(model.entries).toHaveLength(1);
    model.leave("c-1");
    expect(model.entries).toEqual([]);
    expect(salon.received).toEqual([]);
  });

  it("a review that got no answer is sent again as the same try", async () => {
    const { model, review } = setup([change()]);
    await model.load();
    review.fail("finish", { kind: "offline" });
    expect(await model.finish("c-1", "")).toBe(false);
    expect(model.sender.trouble?.failure).toEqual({ kind: "offline" });
    expect(model.entries).toHaveLength(1);
    review.succeed("finish");
    expect(await model.finish("c-1", "")).toBe(true);
    expect(review.received).toMatchObject([{ note: undefined }]);
  });

  it("a change that is no longer waiting leaves the list when its form closes", async () => {
    const { model, review } = setup([change()]);
    await model.load();
    review.fail("finish", { kind: "notFound" } satisfies Failure);
    expect(await model.finish("c-1", "")).toBe(false);
    review.reviewed.add("c-1");
    model.settle();
    await vi.waitFor(() => expect(model.entries).toEqual([]));
    expect(model.sender.trouble).toBeUndefined();
  });

  it("the last one on a page brings the next page", async () => {
    const { model } = setup(Array.from({ length: 21 }, (_, index) => change({ id: `c-${index}` })));
    await model.load();
    for (const { change: one } of [...model.entries!]) {
      await model.finish(one.id, "");
      model.leave(one.id);
    }
    await vi.waitFor(() => expect(model.entries?.map((entry) => entry.change.id)).toEqual(["c-20"]));
  });
});

describe("the server's changes", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("asks for the ones that wait and reads what was written with each", async () => {
    const asked: string[] = [];
    vi.stubGlobal("fetch", async (address: string) => {
      asked.push(address);
      return Response.json({
        items: [
          {
            id: "c-1", memberId: "m-3", operation: "acceptPrice", appointmentId: "a-1", outcome: "flagged", flagReason: "invalid_transition",
            request: { path: "/x", body: { acceptedByName: "Ana Rivera", lines: [{ kind: "service", amountCents: 5000 }, { kind: "discount", amountCents: -500 }] } },
            deviceTime: "2026-12-24T18:15:00.000Z", receivedAt: "2026-12-24T18:20:00.000Z", resolvedBy: null, resolvedAt: null,
          },
          {
            id: "c-2", memberId: "m-3", operation: "somethingNew", appointmentId: null, outcome: "flagged", flagReason: null, request: null,
            deviceTime: null, receivedAt: "2026-12-24T18:20:00.000Z", resolvedBy: null, resolvedAt: null,
          },
        ],
        nextCursor: "after-2",
      });
    });
    const page = await liveReview.waiting("b-1", 20, "after 0");
    expect(asked).toEqual(["/api/v1/businesses/b-1/changes?outcome=flagged&limit=20&cursor=after+0"]);
    expect(page.next).toBe("after-2");
    expect(page.items[0]).toMatchObject({ step: "acceptPrice", visitId: "a-1", at: new Date("2026-12-24T18:15:00.000Z"), written: { totalCents: 4500, acceptedBy: "Ana Rivera" } });
    expect(page.items[1]).toMatchObject({ step: undefined, visitId: undefined, at: new Date("2026-12-24T18:20:00.000Z") });
  });

  it("sends the note with the review, and nothing when there is none", async () => {
    const sent: unknown[] = [];
    vi.stubGlobal("fetch", async (address: string, request: RequestInit) => {
      sent.push([`${request.method} ${address}`, JSON.parse(String(request.body)), new Headers(request.headers).get("Idempotency-Key")]);
      return Response.json({});
    });
    await liveReview.finish("c-1", "Booked again", "b-1", { key: "k-1", at: now });
    await liveReview.finish("c-1", undefined, "b-1", { key: "k-2", at: now });
    expect(sent).toEqual([
      ["POST /api/v1/businesses/b-1/changes/c-1/resolve", { note: "Booked again" }, "k-1"],
      ["POST /api/v1/businesses/b-1/changes/c-1/resolve", {}, "k-2"],
    ]);
  });
});

it("a visit opened from the list has its own address, and going back leads to the list", () => {
  for (const path of ["/today/attention/changeToReview", "/today/attention/changeToReview/visits/a-1", "/more/review/visits/a-1"]) expect(pathOf(routeFrom(path))).toBe(path);
});
