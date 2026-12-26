import type { components } from "@/api/schema";
import { afterEach, describe, expect, it, vi } from "vitest";
import { liveBooking } from "@/core/booking";
import { APIError } from "@/core/failure";
import { failureFrom } from "@/core/http";
import { at, thursday } from "./bookingFixtures";

type Sent = { method: string; path: string; query: URLSearchParams; body: unknown; key: string | null };

/** Answers each request from the first path that ends the same way, and keeps what was sent. */
function server(answers: Record<string, unknown | ((sent: Sent) => unknown)>): Sent[] {
  const sent: Sent[] = [];
  vi.stubGlobal("fetch", async (address: string, request: RequestInit) => {
    const url = new URL(address, "https://salon.example");
    const one: Sent = {
      method: request.method ?? "GET",
      path: url.pathname,
      query: url.searchParams,
      body: request.body ? JSON.parse(String(request.body)) : undefined,
      key: new Headers(request.headers).get("idempotency-key"),
    };
    sent.push(one);
    const found = Object.entries(answers).find(([path]) => url.pathname.endsWith(path));
    if (!found) return Response.json({ code: "not_found", status: 404 }, { status: 404 });
    const answer = typeof found[1] === "function" ? (found[1] as (sent: Sent) => unknown)(one) : found[1];
    return answer instanceof Response ? answer : Response.json(answer);
  });
  return sent;
}

type Schemas = components["schemas"];
const row = (id: string, serviceDate = thursday): Schemas["AppointmentRow"] => ({
  id,
  version: 1,
  locationId: "l-1",
  serviceDate,
  status: "scheduled",
  statusSince: at(serviceDate, 8).toISOString(),
  dropOffFrom: at(serviceDate, 9).toISOString(),
  dropOffTo: at(serviceDate, 9).toISOString(),
  expectedPickupAt: at(serviceDate, 12).toISOString(),
  pet: { id: "p-max", name: "Max", species: "dog", size: "small", alerts: [] },
  customer: { id: "c-1", name: "Rivera" },
  groomer: { id: "m-1", name: "Kiara Vega" },
  bather: null,
  serviceNames: [{ nameEn: "Full groom", nameEs: "Grooming completo" }],
  quotedFromCents: 4500,
  quotedToCents: 6000,
  confirmed: false,
  priceAccepted: false,
  dueCents: 0,
  nextActions: ["check_in"],
});
/** Only what the app reads of a whole visit. */
const appointment = (id: string) => ({
  ...row(id),
  contacts: [],
  events: [],
  services: [],
  priceAcceptances: [],
  cancellationReason: null,
  payments: [],
  balance: { chargeCents: 0, paidCents: 0, tipCents: 0, refundedCents: 0, dueCents: 0, paymentStatus: "unpaid" },
  release: null,
  requirements: { missingAgreements: [], missingDocuments: [] },
});
const attempt = { key: "try-1", at: at(thursday, 8) };

afterEach(() => vi.unstubAllGlobals());

describe("booking against the server's contract", () => {
  it("asks for a range of days in one question and follows its pages", async () => {
    const sent = server({
      "/appointments": (one: Sent) => (one.query.get("cursor") ? { items: [row("a-2")], nextCursor: null } : { items: [row("a-1")], nextCursor: "next" }),
    });
    const visits = await liveBooking.visits("2026-12-20", "2026-12-26", "l-1", "b-1");
    expect(visits.map((one) => one.visit.id)).toEqual(["a-1", "a-2"]);
    expect(sent.map((one) => one.query.get("cursor"))).toEqual([null, "next"]);
    expect(sent[0]?.query.get("from")).toBe("2026-12-20");
    expect(sent[0]?.query.get("to")).toBe("2026-12-26");
  });

  it("asks for times with every service, and reads windows and exact times", async () => {
    const sent = server({
      "/availability": {
        quotedFromCents: 4500,
        quotedToCents: 6000,
        totalMinutes: 90,
        groomers: [
          {
            groomer: { id: "m-1", name: "Kiara Vega" },
            windows: [{ windowId: "w-1", dropOffFrom: at(thursday, 9).toISOString(), dropOffTo: at(thursday, 11).toISOString(), placesLeft: 2 }],
            exactTimes: [{ exactTime: at(thursday, 13).toISOString(), placesLeft: 1 }],
          },
          { groomer: null, windows: [], exactTimes: [] },
        ],
      },
    });
    const open = await liveBooking.openTimes({ locationId: "l-1", serviceDate: thursday, petId: "p-max", serviceIds: ["s-1", "s-3"], movingVisitId: "a-1" }, "b-1");
    expect(sent[0]?.query.getAll("serviceIds")).toEqual(["s-1", "s-3"]);
    expect(sent[0]?.query.get("movingAppointmentId")).toBe("a-1");
    expect(sent[0]?.query.has("batherId")).toBe(false);
    expect(open.groomers).toHaveLength(1);
    expect(open.groomers[0]?.times).toEqual([
      { dropOff: { kind: "window", id: "w-1", from: at(thursday, 9), to: at(thursday, 11) }, placesLeft: 2 },
      { dropOff: { kind: "exact", at: at(thursday, 13) }, placesLeft: 1 },
    ]);
  });

  it("reads the last completed visit whole, and a pet that never came has none", async () => {
    const summary = { appointmentId: "a-7", serviceDate: thursday };
    const sent = server({ "/pets/p-max/groom-card": { latestVisit: summary }, "/pets/p-new/groom-card": { latestVisit: null }, "/appointments/a-7": { ...appointment("a-7"), status: "completed" } });
    const last = await liveBooking.lastVisit("p-max", "b-1");
    expect(last).toMatchObject({ locationId: "l-1", serviceDate: thursday, petId: "p-max", detail: { visit: { id: "a-7", status: "completed" } } });
    expect(await liveBooking.lastVisit("p-new", "b-1")).toBeUndefined();
    expect(sent.map((one) => `${one.method} ${one.path.split("/b-1")[1]}`)).toEqual(["GET /pets/p-max/groom-card", "GET /appointments/a-7", "GET /pets/p-new/groom-card"]);
  });

  it("asks for days with room for every pet at once, and holds nothing by asking", async () => {
    const place = { groomer: { id: "m-1", name: "Kiara Vega" }, dropOffFrom: at(thursday, 9).toISOString() };
    const sent = server({
      "/availability/days": {
        from: thursday,
        until: "2027-01-20",
        pets: [{ petId: "p-max", quotedFromCents: 4500, quotedToCents: 6000, totalMinutes: 90 }],
        days: [
          {
            serviceDate: thursday,
            pets: [
              { ...place, petId: "p-max", windowId: null, dropOffTo: place.dropOffFrom },
              { ...place, petId: "p-luna", windowId: "w-1", dropOffTo: at(thursday, 11).toISOString() },
            ],
          },
        ],
      },
    });
    const pets = [{ petId: "p-max", serviceIds: ["s-1"], groomerId: "m-1", near: { time: "09:00", isWindow: false } }, { petId: "p-luna", serviceIds: ["s-2"] }];
    const found = await liveBooking.suitableDays({ locationId: "l-1", from: thursday, pets }, "b-1");
    expect(sent[0]).toMatchObject({ method: "POST", key: null, body: { locationId: "l-1", from: thursday, pets } });
    expect(found.until).toBe("2027-01-20");
    expect(found.quotes).toEqual([{ petId: "p-max", price: { fromCents: 4500, toCents: 6000 }, minutes: 90 }]);
    expect(found.days[0]?.places.map((one) => [one.petId, one.groomer.name, one.dropOff])).toEqual([
      ["p-max", "Kiara Vega", { kind: "exact", at: at(thursday, 9) }],
      ["p-luna", "Kiara Vega", { kind: "window", id: "w-1", from: at(thursday, 9), to: at(thursday, 11) }],
    ]);
  });

  it("books with the visit's own id, the group and the try key, and leaves out a deposit nobody asked for", async () => {
    const sent = server({ "/appointments": appointment("a-9") });
    await liveBooking.book(
      { id: "a-9", locationId: "l-1", petId: "p-max", serviceIds: ["s-1"], groomerId: "m-1", serviceDate: thursday, dropOff: { kind: "exact", at: at(thursday, 13) }, groupId: "g-1" },
      "b-1",
      attempt,
    );
    expect(sent[0]).toMatchObject({
      method: "POST",
      key: "try-1",
      body: { id: "a-9", groupId: "g-1", dropOff: { exactTime: at(thursday, 13).toISOString() } },
    });
    expect(sent[0]?.body).not.toHaveProperty("depositRequiredCents");
  });

  it("sends each change to its own address", async () => {
    const sent = server({
      "/reschedule": appointment("a-1"),
      "/reassign": appointment("a-1"),
      "/confirm": appointment("a-1"),
      "/cancel": appointment("a-1"),
      "/no-show": appointment("a-1"),
    });
    const window = { kind: "window", id: "w-1", from: at(thursday, 9), to: at(thursday, 11) } as const;
    await liveBooking.change({ kind: "move", serviceDate: thursday, dropOff: window, groomerId: "m-2" }, "a-1", "b-1", attempt);
    await liveBooking.change({ kind: "reassign", groomerId: "m-2" }, "a-1", "b-1", attempt);
    await liveBooking.change({ kind: "confirm" }, "a-1", "b-1", attempt);
    await liveBooking.change({ kind: "cancel", reason: "Pet is sick" }, "a-1", "b-1", attempt);
    await liveBooking.change({ kind: "noShow" }, "a-1", "b-1", attempt);
    expect(sent.map((one) => one.body)).toEqual([
      { serviceDate: thursday, dropOff: { windowId: "w-1" }, groomerId: "m-2" },
      { groomerId: "m-2" },
      undefined,
      { reason: "Pet is sick" },
      undefined,
    ]);
  });

  it.each([
    ["capacity_full", "full"],
    ["deposit_required", "depositNeeded"],
  ])("reads the refusal %s as a reason the screen can say", async (code, reason) => {
    server({ "/appointments": () => Response.json({ code, status: 409 }, { status: 409 }) });
    const work = liveBooking.book(
      { id: "a-9", locationId: "l-1", petId: "p-max", serviceIds: ["s-1"], groomerId: "m-1", serviceDate: thursday, dropOff: { kind: "exact", at: at(thursday, 13) } },
      "b-1",
      attempt,
    );
    const error = await work.catch((one: unknown) => one);
    expect(error).toBeInstanceOf(APIError);
    expect((error as APIError).failure).toEqual({ kind: "booking", reason });
  });

  it.each([
    ["pets.0.groomerId", "invalid", "groomerGone"],
    ["groomerId", "invalid", "groomerGone"],
    ["pets.1.serviceIds.0", "no_price", "noPrice"],
  ])("what is refused about one pet of several is understood too: %s", (path, code, reason) => {
    expect(failureFrom({ code: "validation_failed", status: 422, fields: [{ path, code }] } as never, 422)).toEqual({ kind: "booking", reason });
  });

  it("a window that no longer fits the hours means another time has to be picked", async () => {
    server({ "/appointments": () => Response.json({ code: "validation_failed", status: 422, fields: [{ path: "dropOff.windowId", code: "outside_hours" }] }, { status: 422 }) });
    const work = liveBooking.book(
      { id: "a-9", locationId: "l-1", petId: "p-max", serviceIds: ["s-1"], groomerId: "m-1", serviceDate: thursday, dropOff: { kind: "window", id: "w-1", from: at(thursday, 9), to: at(thursday, 11) } },
      "b-1",
      attempt,
    );
    await expect(work).rejects.toMatchObject({ failure: { kind: "booking", reason: "wayNotOffered" } });
  });
});
