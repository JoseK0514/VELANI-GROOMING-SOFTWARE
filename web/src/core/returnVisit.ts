import { type BookableService, type BookedVisit, type BookingRules, type DropOff, type HouseholdPet, type PetFile, type PriceRange, priceFor, type SuitableDay, sameTime } from "./booking";
import { addDays } from "./bookingDates";
import type { TwoNames } from "./salon";

/** How long after the last visit the next one is looked for. "soon" stands in for the weeks that have already gone by. */
export type WeekChoice = "soon" | 4 | 6 | 8;

const weeksOffered = [4, 6, 8] as const;

/** The day to look from. The weeks count from the last visit. */
export const dayAfterWeeks = (choice: WeekChoice, last: string, today: string): string => (choice === "soon" ? addDays(today, 1) : addDays(last, 7 * choice));

/** 4, 6 and 8 weeks after the last visit. The ones that have gone by become one choice: soon. */
export function weekChoices(last: string, today: string): WeekChoice[] {
  const ahead = weeksOffered.filter((weeks) => addDays(last, 7 * weeks) > today);
  return ahead.length === weeksOffered.length ? ahead : ["soon", ...ahead];
}

/** The choice nearest to how often the pet comes, or six weeks when nobody noted it. The longer one of two that are as near. */
export function usualChoice(choices: WeekChoice[], usualWeeks: number | undefined): WeekChoice {
  const usual = usualWeeks ?? 6;
  const nearest = [...weeksOffered].reverse().reduce((best, weeks) => (Math.abs(weeks - usual) < Math.abs(best - usual) ? weeks : best));
  return choices.includes(nearest) ? nearest : (choices[0] ?? "soon");
}

/** What is different from the last visit, so the person decides and nothing changes unseen. */
export type SinceLast =
  | { kind: "retired"; service: TwoNames }
  | { kind: "noPrice"; service: TwoNames }
  | { kind: "price"; service: TwoNames; was: PriceRange; now: PriceRange };

type LastServices = BookedVisit["detail"]["services"];

function offered(id: string, rules: BookingRules, pet: HouseholdPet, file: PetFile): { service?: BookableService; price?: PriceRange } {
  const service = rules.services.find((one) => one.id === id);
  return { service, price: service && priceFor(service, pet.size, file) };
}

/** The services of the last visit that the salon still offers with a price for this pet. */
export const stillOffered = (last: LastServices, rules: BookingRules, pet: HouseholdPet, file: PetFile): string[] =>
  last.filter((service) => offered(service.id, rules, pet, file).price).map((service) => service.id);

export const sinceLast = (last: LastServices, rules: BookingRules, pet: HouseholdPet, file: PetFile): SinceLast[] =>
  last.flatMap((was): SinceLast[] => {
    const { service, price } = offered(was.id, rules, pet, file);
    if (!service) return [{ kind: "retired", service: was.name }];
    if (!price) return [{ kind: "noPrice", service: service.name }];
    const same = price.fromCents === was.fromCents && price.toCents === was.toCents;
    return same ? [] : [{ kind: "price", service: service.name, was: { fromCents: was.fromCents, toCents: was.toCents }, now: price }];
  });

/** The groomer of the last visit, and why the next one cannot be with them. */
export interface LastGroomer {
  id: string;
  name: string;
  problem?: "gone" | "otherServices";
}

export function lastGroomer(last: BookedVisit, rules: BookingRules, services: string[]): LastGroomer | undefined {
  const { groomer } = last.detail.visit;
  if (!groomer) return undefined;
  const now = rules.groomers.find((one) => one.id === groomer.id);
  if (!now) return { ...groomer, problem: "gone" };
  return services.every((id) => now.serviceIds.includes(id)) ? { id: now.id, name: now.name } : { id: now.id, name: now.name, problem: "otherServices" };
}

/** The clock time of the last drop-off, and whether it was a window. */
export function nearLast(last: BookedVisit, zone: string): { time: string; isWindow: boolean } {
  const { dropOffFrom, dropOffTo } = last.detail.visit;
  const time = new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZone: zone }).format(dropOffFrom);
  return { time, isWindow: dropOffFrom.getTime() !== dropOffTo.getTime() };
}

/** True when the day still offers each pet the place that was chosen. */
export const stillHolds = (day: SuitableDay, chosen: { petId: string; groomerId: string; dropOff: DropOff }[]): boolean =>
  chosen.every((one) => day.places.some((place) => place.petId === one.petId && place.groomer.id === one.groomerId && sameTime(place.dropOff, one.dropOff)));
