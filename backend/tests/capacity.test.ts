import { describe, expect, it } from "vitest";
import { bookedPlaces, type Limits, type Load, parts, peakPlaces, pickupOf, room } from "@/server/salon/capacity";

const day = "2027-05-03";
const at = (time: string) => new Date(`${day}T${time}:00Z`);
let next = 0;
/** A pet for 40 minutes of bath and 60 of finish, with the groomer "ana", unless told otherwise. */
const load = (from: string, extra: Partial<Load> = {}): Load => ({
  id: `load-${next++}`,
  locationId: "main",
  serviceDate: day,
  groomerId: "ana",
  batherId: null,
  units: 1,
  from: at(from),
  to: at(from),
  bathMinutes: 40,
  finishMinutes: 60,
  leftAt: null,
  ...extra,
});
const limits = (perDay: number | null, atOnce: number | null, ...people: string[]) =>
  new Map<string, Limits>((people.length ? people : ["ana"]).map((person) => [person, { perDay, atOnce }]));

describe("the capacity rules", () => {
  it("expects pickup once the bath and the finish are done, counted from the end of the drop-off", () => {
    expect(pickupOf(load("09:00"))).toEqual(at("10:40"));
    expect(pickupOf(load("08:00", { to: at("09:30") }))).toEqual(at("11:10"));
  });

  it("gives the whole stay to the groomer, or splits it at the end of the bath", () => {
    expect(parts(load("09:00"))).toEqual([{ person: "ana", units: 1, start: at("09:00").getTime(), end: at("10:40").getTime() }]);
    // With a window the bather may have the pet from its start until the latest end of the bath.
    const split = parts(load("08:00", { to: at("09:30"), batherId: "luis" }));
    expect(split).toEqual([
      { person: "luis", units: 1, start: at("08:00").getTime(), end: at("10:10").getTime() },
      { person: "ana", units: 1, start: at("08:40").getTime(), end: at("11:10").getTime() },
    ]);
    // A service with no bath leaves the bather out, and one with no finish leaves the groomer out.
    expect(parts(load("09:00", { batherId: "luis", bathMinutes: 0 })).map((part) => part.person)).toEqual(["ana"]);
    expect(parts(load("09:00", { batherId: "luis", finishMinutes: 0 })).map((part) => part.person)).toEqual(["luis"]);
  });

  it("finds the most places taken at one moment", () => {
    expect(peakPlaces([])).toBe(0);
    expect(peakPlaces([load("09:00"), load("10:40")])).toBe(1);
    expect(peakPlaces([load("09:00"), load("10:39")])).toBe(2);
    expect(peakPlaces([load("09:00", { units: 2 }), load("10:00"), load("12:00"), load("12:30"), load("13:00")])).toBe(3);
    // A pet picked up early stops holding its place then.
    expect(peakPlaces([load("09:00", { leftAt: at("09:50") }), load("10:00")])).toBe(1);
  });

  it("counts a person's places on a day as groomer or as bather", () => {
    const loads = [load("09:00"), load("11:00", { units: 2, groomerId: "eva", batherId: "ana" }), load("09:00", { serviceDate: "2027-05-04" })];
    expect(bookedPlaces(loads, "ana", day)).toBe(3);
    expect(bookedPlaces(loads, "eva", day)).toBe(2);
    expect(bookedPlaces(loads, "luis", day)).toBe(0);
  });

  it("names the tightest limit and the places left under it", () => {
    const others = [load("09:00"), load("09:30"), load("13:00", { groomerId: "eva" })];
    expect(room(load("10:00"), others, limits(null, null), 6)).toEqual({ left: 4, limit: "location_places" });
    expect(room(load("10:00"), others, limits(5, null), 6)).toEqual({ left: 3, limit: "groomer_day" });
    expect(room(load("10:00"), others, limits(5, 2), 6)).toEqual({ left: 0, limit: "groomer_at_once" });
    expect(room(load("10:00"), others, limits(2, 3), 6)).toEqual({ left: 0, limit: "groomer_day" });
    expect(room(load("10:00"), others, limits(5, 5), 2)).toEqual({ left: 0, limit: "location_places" });
    // Equal limits name the first in the order day, at once, location.
    expect(room(load("10:00"), others, limits(3, 3), 3)).toEqual({ left: 1, limit: "groomer_day" });
    // A limit can already be over, after the owner lowered it.
    expect(room(load("10:00"), others, limits(1, null), 6)).toEqual({ left: -1, limit: "groomer_day" });
    // Another location's pets take none of this one's places.
    expect(room(load("10:00", { locationId: "second" }), others, limits(null, null), 1)).toEqual({ left: 1, limit: "location_places" });
    // Someone with no limits set is held only by the location.
    expect(room(load("10:00", { groomerId: "noe" }), others, limits(1, 1), 6)).toEqual({ left: 4, limit: "location_places" });
  });

  it("checks the bather's limits for the bath and the groomer's for the rest", () => {
    const both = limits(null, 1, "ana", "luis");
    const first = load("09:00", { batherId: "luis" });
    // 9:40: the bather is free, and the groomer gets this pet at 10:20, before the first one leaves at 10:40.
    expect(room(load("09:40", { batherId: "luis" }), [first], both, 6)).toEqual({ left: 0, limit: "groomer_at_once" });
    expect(room(load("09:30", { batherId: "luis" }), [first], both, 6).limit).toBe("groomer_at_once");
    expect(room(load("10:00", { batherId: "luis" }), [first], both, 6)).toEqual({ left: 1, limit: "groomer_at_once" });
    // Each of the two counts the pet against their own day.
    expect(room(load("13:00", { batherId: "luis" }), [first], limits(1, null, "luis"), 6)).toEqual({ left: 0, limit: "groomer_day" });
  });
});
