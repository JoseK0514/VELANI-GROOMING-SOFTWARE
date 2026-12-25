import { afterEach, describe, expect, it, vi } from "vitest";
import { liveSetup, type SetupChange } from "@/core/setup";

const day = { weekday: 1, opensAt: "09:00", closesAt: "17:00" };
const window = { id: "w-1", opensAt: "09:00", closesAt: "11:00" };
const shift = { id: "sh-1", locationId: "l-1", weekday: 1, startsAt: "09:00", endsAt: "17:00" };

describe("changing the setup on the server", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("hours, windows, shifts and services say which version they started from, and learn the next one", async () => {
    const sent: { line: string; body: unknown }[] = [];
    vi.stubGlobal("fetch", async (address: string, request: RequestInit) => {
      sent.push({ line: `${request.method} ${address}`, body: request.body && JSON.parse(String(request.body)) });
      return Response.json({ version: 8 });
    });
    const changes: SetupChange[] = [
      { kind: "hours", locationId: "l-1", version: 7, hours: [day] },
      { kind: "windows", locationId: "l-1", version: 7, windows: [window] },
      { kind: "shifts", memberId: "m-1", version: 7, shifts: [shift] },
      { kind: "performs", memberId: "m-1", version: 7, serviceIds: ["s-1"] },
      { kind: "invitation", memberId: "m-1" },
    ];
    for (const change of changes) expect(await liveSetup.apply(change, "b-1", { key: "k", at: new Date() })).toBe(8);
    expect(sent).toEqual([
      { line: "PUT /api/v1/businesses/b-1/locations/l-1/hours", body: { version: 7, hours: [day] } },
      { line: "PUT /api/v1/businesses/b-1/locations/l-1/drop-off-windows", body: { version: 7, windows: [window] } },
      { line: "PUT /api/v1/businesses/b-1/members/m-1/shifts", body: { version: 7, shifts: [shift] } },
      { line: "PUT /api/v1/businesses/b-1/members/m-1/services", body: { version: 7, serviceIds: ["s-1"] } },
      { line: "POST /api/v1/businesses/b-1/members/m-1/invitation", body: undefined },
    ]);
  });
});
