import type { Roles } from "./account";
import { phone as phoneLine } from "./dayWords";
import type { TwoNames } from "./salon";
import {
  type AgreementKind,
  type DayHours,
  type DropOffWindow,
  type ExtraCharge,
  type PetSize,
  petSizes,
  type SalonAgreement,
  type SalonService,
  type SalonSettings,
  type ServiceKind,
  type SetupBook,
  type SetupChange,
  type SetupLocation,
  type Shift,
  type SizePrice,
  type TeamMember,
  type TimeOff,
} from "./setup";

/**
 * What a person is filling in, and the changes that would make the server
 * match it. Each plan leaves out what the server already has, so sending the
 * rest after a change was half saved never repeats the half that was.
 */

/** Makes a new id. Tests pass their own. */
export type NewId = () => string;

const same = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b);

// ── Times of day ────────────────────────────────────────────────────────────

export const minutesOf = (time: string): number => Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5));

export const timeOf = (minutes: number): string =>
  `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;

/** Monday first, the way a salon talks about its week. 0 is Sunday. */
export const weekOrder: readonly number[] = [1, 2, 3, 4, 5, 6, 0];

// ── A week of hours or shifts ───────────────────────────────────────────────

/** From one time to another on one day. The id names a shift; hours have no use for it. */
export interface Span {
  id: string;
  from: string;
  to: string;
}

export interface WeekDay {
  weekday: number;
  isOn: boolean;
  /** Kept while the day is off, so turning it back on brings its times back. */
  spans: Span[];
}

export type Week = WeekDay[];

/** One stretch of time on a weekday, as hours and shifts both have. */
interface Stretch {
  weekday: number;
  id?: string;
  from: string;
  to: string;
}

/** A start for a salon that has not said its hours: Monday to Saturday, 9 to 5. */
const commonDay = { from: "09:00", to: "17:00" };

function weekFrom(stretches: Stretch[], newId: NewId): Week {
  const usual = stretches[0] ?? commonDay;
  return weekOrder.map((weekday) => {
    const own = stretches.filter((one) => one.weekday === weekday);
    return {
      weekday,
      isOn: stretches.length === 0 ? weekday !== 0 : own.length > 0,
      spans:
        own.length > 0
          ? own.map((one) => ({ id: one.id ?? newId(), from: one.from, to: one.to }))
          : [{ id: newId(), from: usual.from, to: usual.to }],
    };
  });
}

/** The hours of a location as a week to change, or the common week when it has none yet. */
export const hoursWeek = (location: SetupLocation, newId: NewId): Week =>
  weekFrom(
    location.hours.map((day) => ({ weekday: day.weekday, from: day.opensAt, to: day.closesAt })),
    newId,
  );

/** A person's shifts at one location as a week to change. Someone without any starts from the salon's hours. */
export function shiftWeek(member: TeamMember, location: SetupLocation, newId: NewId): Week {
  const own = member.shifts.filter((shift) => shift.locationId === location.id);
  if (own.length === 0) return hoursWeek(location, newId);
  return weekFrom(
    own.map((shift) => ({ weekday: shift.weekday, id: shift.id, from: shift.startsAt, to: shift.endsAt })),
    newId,
  );
}

/** The days whose end is not after their start. */
export const weekFaults = (week: Week): number[] =>
  week.filter((day) => day.isOn && day.spans.some((span) => span.to <= span.from)).map((day) => day.weekday);

export const weekIsReady = (week: Week): boolean => week.some((day) => day.isOn) && weekFaults(week).length === 0;

/** True when the days that are on do not all have the same times. */
export function weekVaries(week: Week): boolean {
  const times = week.filter((day) => day.isOn).map((day) => day.spans.map((span) => `${span.from}-${span.to}`).join());
  return new Set(times).size > 1;
}

/** Gives every other day that is on the times of the first one. */
export function copyFirstDay(week: Week, newId: NewId): Week {
  const first = week.find((day) => day.isOn);
  if (!first) return week;
  return week.map((day) =>
    day.weekday === first.weekday || !day.isOn ? day : { ...day, spans: first.spans.map((span) => ({ ...span, id: newId() })) },
  );
}

export const toggleDay = (week: Week, weekday: number): Week =>
  week.map((day) => (day.weekday === weekday ? { ...day, isOn: !day.isOn } : day));

export const setSpan = (week: Week, id: string, set: { from?: string; to?: string }): Week =>
  week.map((day) => ({ ...day, spans: day.spans.map((span) => (span.id === id ? { ...span, ...set } : span)) }));

/** The week as the server keeps hours: one entry a day, Sunday first. */
export const hoursOf = (week: Week): DayHours[] =>
  week
    .filter((day) => day.isOn)
    .flatMap((day) => day.spans.slice(0, 1).map((span) => ({ weekday: day.weekday, opensAt: span.from, closesAt: span.to })))
    .sort((a, b) => a.weekday - b.weekday);

/** The week as shifts at one location. */
const shiftsOf = (week: Week, locationId: string): Shift[] =>
  week
    .filter((day) => day.isOn)
    .flatMap((day) => day.spans.map((span) => ({ id: span.id, locationId, weekday: day.weekday, startsAt: span.from, endsAt: span.to })));

const inOrder = (shifts: Shift[]): Shift[] =>
  [...shifts].sort((a, b) => a.weekday - b.weekday || a.startsAt.localeCompare(b.startsAt) || a.id.localeCompare(b.id));

/** A person's full week with one location's part replaced. Shifts elsewhere stay as they are. */
function shiftChange(member: TeamMember, locationId: string, shifts: Shift[]): SetupChange[] {
  const after = inOrder([...member.shifts.filter((shift) => shift.locationId !== locationId), ...shifts]);
  return same(inOrder(member.shifts), after) ? [] : [{ kind: "shifts", memberId: member.id, version: member.version, shifts: after }];
}

// ── Opening hours ───────────────────────────────────────────────────────────

/** Someone whose shifts are the salon's hours, so a change to the hours can move them too. */
export interface Follower {
  memberId: string;
  name: string;
  /** An id for a shift on each weekday, made once so that sending again sends the same shifts. */
  shiftIds: string[];
}

export interface HoursDraft {
  locationId: string;
  week: Week;
  followers: Follower[];
  /** Whether the followers' shifts change with the hours. */
  movesShifts: boolean;
}

const onTeam = (book: SetupBook): TeamMember[] => book.members.filter((member) => member.status !== "removed");

export function hoursDraft(book: SetupBook, location: SetupLocation, newId: NewId): HoursDraft {
  const hours = location.hours.map((day) => `${day.weekday} ${day.opensAt} ${day.closesAt}`).sort();
  const shiftsHere = (member: TeamMember) => member.shifts.filter((shift) => shift.locationId === location.id);
  const followers = onTeam(book)
    .filter((member) => {
      const shifts = shiftsHere(member).map((shift) => `${shift.weekday} ${shift.startsAt} ${shift.endsAt}`);
      // Before the salon has hours, any shifts were only a guess at them.
      return shifts.length > 0 && (hours.length === 0 || same(shifts.sort(), hours));
    })
    .map((member) => ({
      memberId: member.id,
      name: member.name,
      shiftIds: [0, 1, 2, 3, 4, 5, 6].map((weekday) => shiftsHere(member).find((shift) => shift.weekday === weekday)?.id ?? newId()),
    }));
  return { locationId: location.id, week: hoursWeek(location, newId), followers, movesShifts: true };
}

export function hoursPlan(draft: HoursDraft, book: SetupBook): SetupChange[] {
  const location = book.locations.find((one) => one.id === draft.locationId);
  const hours = hoursOf(draft.week);
  if (!location) return [];
  const plan: SetupChange[] = same(location.hours, hours) ? [] : [{ kind: "hours", locationId: location.id, version: location.version, hours }];
  if (!draft.movesShifts) return plan;
  for (const follower of draft.followers) {
    const member = book.members.find((one) => one.id === follower.memberId);
    if (!member) continue;
    const shifts = hours.flatMap((day) => {
      const id = follower.shiftIds[day.weekday];
      return id ? [{ id, locationId: draft.locationId, weekday: day.weekday, startsAt: day.opensAt, endsAt: day.closesAt }] : [];
    });
    plan.push(...shiftChange(member, draft.locationId, shifts));
  }
  return plan;
}

// ── How clients arrive ──────────────────────────────────────────────────────

export type ArrivalWay = "windows" | "exact" | "both";

export interface ArrivalDraft {
  locationId: string;
  way: ArrivalWay;
  windows: DropOffWindow[];
  /** The windows are the app's suggestion. The salon has none yet. */
  isSuggestion: boolean;
}

/**
 * Two-hour windows that fit every day the salon opens. The last one ends at
 * least an hour before the earliest closing, so there is time left to groom.
 */
export function suggestedWindows(hours: DayHours[], newId: NewId): DropOffWindow[] {
  if (hours.length === 0) return [];
  const opens = Math.max(...hours.map((day) => minutesOf(day.opensAt)));
  const closes = Math.min(...hours.map((day) => minutesOf(day.closesAt)));
  const windows: DropOffWindow[] = [];
  for (let at = opens; at + 180 <= closes; at += 120) windows.push({ id: newId(), opensAt: timeOf(at), closesAt: timeOf(at + 120) });
  // A short day still gets one window.
  if (windows.length === 0 && closes > opens) windows.push({ id: newId(), opensAt: timeOf(opens), closesAt: timeOf(closes) });
  return windows;
}

export function arrivalDraft(book: SetupBook, location: SetupLocation, newId: NewId): ArrivalDraft {
  const { offersWindows, offersExactTimes } = book.salon;
  const isSuggestion = location.windows.length === 0;
  return {
    locationId: location.id,
    // A salon that has no windows yet starts from windows alone. The owner can add exact times.
    way: !offersWindows ? "exact" : isSuggestion || !offersExactTimes ? "windows" : "both",
    windows: isSuggestion ? suggestedWindows(location.hours, newId) : location.windows,
    isSuggestion,
  };
}

export const windowsInOrder = (windows: DropOffWindow[]): DropOffWindow[] =>
  [...windows].sort((a, b) => a.opensAt.localeCompare(b.opensAt) || a.id.localeCompare(b.id));

/** The days a window is offered: the ones the salon is open for all of it. */
export const windowDays = (window: DropOffWindow, hours: DayHours[]): number[] =>
  weekOrder.filter((weekday) => hours.some((day) => day.weekday === weekday && day.opensAt <= window.opensAt && window.closesAt <= day.closesAt));

/** True when clients can be offered this window on some day. */
export const isOffered = (window: DropOffWindow, hours: DayHours[]): boolean => windowDays(window, hours).length > 0;

/** True when the salon has a window to offer at this location. */
export const hasWindows = (location: SetupLocation): boolean => location.windows.some((window) => isOffered(window, location.hours));

export const arrivalIsReady = (draft: ArrivalDraft, hours: DayHours[]): boolean =>
  draft.way === "exact" || (draft.windows.length > 0 && draft.windows.every((window) => window.closesAt > window.opensAt && isOffered(window, hours)));

/** The owner's own list of windows. It no longer follows the hours. */
export const setWindows = (draft: ArrivalDraft, windows: DropOffWindow[]): ArrivalDraft => ({ ...draft, windows, isSuggestion: false });

export function addWindow(draft: ArrivalDraft, newId: NewId): ArrivalDraft {
  const last = Math.max(0, ...draft.windows.map((window) => minutesOf(window.closesAt)));
  const from = Math.min(last === 0 ? 9 * 60 : last, 22 * 60 - 1);
  return { ...draft, isSuggestion: false, windows: [...draft.windows, { id: newId(), opensAt: timeOf(from), closesAt: timeOf(from + 120) }] };
}

export function arrivalPlan(draft: ArrivalDraft, book: SetupBook): SetupChange[] {
  const location = book.locations.find((one) => one.id === draft.locationId);
  if (!location) return [];
  const windows = windowsInOrder(draft.windows);
  // The windows go first, so clients are never offered windows that are not there.
  const first: SetupChange[] =
    draft.way === "exact" || same(location.windows, windows) ? [] : [{ kind: "windows", locationId: location.id, version: location.version, windows }];
  return [...first, ...settingsPlan({ ...book.salon, offersWindows: draft.way !== "exact", offersExactTimes: draft.way !== "windows" }, book)];
}

/** Hours and the way clients arrive in one go, for a salon that has said neither. */
export interface OpeningDraft {
  hours: HoursDraft;
  arrival: ArrivalDraft;
}

export function openingDraft(book: SetupBook, location: SetupLocation, newId: NewId): OpeningDraft {
  const hours = hoursDraft(book, location, newId);
  const arrival = arrivalDraft(book, location, newId);
  return { hours, arrival: arrival.isSuggestion ? { ...arrival, windows: suggestedWindows(hoursOf(hours.week), newId) } : arrival };
}

/** Changes the week. Suggested windows follow it until the owner changes one. */
export function openingWithWeek(draft: OpeningDraft, week: Week, newId: NewId): OpeningDraft {
  const hours = { ...draft.hours, week };
  if (!draft.arrival.isSuggestion || !weekIsReady(week)) return { ...draft, hours };
  // A window keeps its place in the list and only its times change.
  const windows = suggestedWindows(hoursOf(week), newId).map((window, index) => ({ ...window, id: draft.arrival.windows[index]?.id ?? window.id }));
  return { hours, arrival: { ...draft.arrival, windows } };
}

export const openingPlan = (draft: OpeningDraft, book: SetupBook): SetupChange[] => [...hoursPlan(draft.hours, book), ...arrivalPlan(draft.arrival, book)];

// ── The salon and its rules ─────────────────────────────────────────────────

/**
 * Asks for the salon's settings to be these. They carry the version they were
 * read at, so an edit that started from older settings is refused, not merged.
 */
export const settingsPlan = (wanted: SalonSettings, book: SetupBook): SetupChange[] =>
  same({ ...book.salon, version: 0 }, { ...book.salon, ...wanted, version: 0 }) ? [] : [{ kind: "salon", salon: wanted }];

/** A salon must keep one way for clients to arrive. */
export const rulesAreReady = (salon: SalonSettings): boolean => salon.offersWindows || salon.offersExactTimes;

export interface SalonForm {
  salonName: string;
  locationId: string;
  locationName: string;
  address: string;
  phone: string;
  places: number;
  /** The only location has the salon's name, and keeps following it. */
  namesFollow: boolean;
}

export function salonForm(book: SetupBook, location: SetupLocation): SalonForm {
  const isOnly = book.locations.filter((one) => !one.isArchived).length === 1;
  return {
    salonName: book.salon.name,
    locationId: location.id,
    locationName: location.name,
    address: location.address ?? "",
    phone: location.phone ? phoneLine(location.phone) : "",
    places: location.places,
    namesFollow: isOnly && location.name === book.salon.name,
  };
}

/** A phone number as the server keeps it. Ten digits are a number in Puerto Rico or the mainland. Undefined when it is not one. */
export function phoneFrom(text: string): string | undefined {
  const digits = text.replace(/\D/g, "");
  let full = "";
  if (text.trim().startsWith("+")) full = digits;
  else if (digits.length === 10) full = `1${digits}`;
  else if (digits.length === 11 && digits.startsWith("1")) full = digits;
  return /^[1-9]\d{6,14}$/.test(full) ? `+${full}` : undefined;
}

export const salonFormIsReady = (form: SalonForm): boolean =>
  form.salonName.trim() !== "" &&
  (form.namesFollow || form.locationName.trim() !== "") &&
  (form.phone.trim() === "" || phoneFrom(form.phone) !== undefined);

export function salonFormPlan(form: SalonForm, book: SetupBook): SetupChange[] {
  const plan = settingsPlan({ ...book.salon, name: form.salonName.trim() }, book);
  const before = book.locations.find((one) => one.id === form.locationId);
  if (!before) return plan;
  const location: SetupLocation = {
    ...before,
    name: (form.namesFollow ? form.salonName : form.locationName).trim(),
    address: form.address.trim() || undefined,
    phone: phoneFrom(form.phone),
    places: form.places,
  };
  return same(before, location) ? plan : [...plan, { kind: "location", location }];
}

// ── Numbers as people write them ────────────────────────────────────────────

/** Digits with at most two after the point, in hundredths. */
function hundredthsFrom(text: string): number | undefined {
  // Some keyboards write the point as a comma: "45,50". In "1,200" it parts the thousands.
  const plain = (/^\d+,\d{1,2}$/.test(text) ? text.replace(",", ".") : text).replaceAll(",", "");
  if (!/^\d{1,7}(\.\d{0,2})?$/.test(plain)) return undefined;
  const [whole = "0", part = ""] = plain.split(".");
  return Number(whole) * 100 + Number(part.padEnd(2, "0"));
}

/** "45", "45.50" or "$1,200" in cents. Undefined when it is not an amount. */
export const centsFrom = (text: string): number | undefined => hundredthsFrom(text.replace(/[$\s]/g, ""));

/** Cents as a person would type them: "45" or "45.50". */
export const amountText = (cents: number): string =>
  cents % 100 === 0 ? String(cents / 100) : `${Math.floor(cents / 100)}.${String(cents % 100).padStart(2, "0")}`;

/** "40" or "37.5" percent, in hundredths of a percent. Undefined when it is not a share from 0 to 100. */
export function shareFrom(text: string): number | undefined {
  const share = hundredthsFrom(text.replace(/[%\s]/g, ""));
  return share !== undefined && share <= 10_000 ? share : undefined;
}

/** A whole number from `least` to `most`. Undefined when it is not one. */
export function wholeFrom(text: string, least: number, most: number): number | undefined {
  const plain = text.trim();
  if (!/^\d{1,5}$/.test(plain)) return undefined;
  const value = Number(plain);
  return value >= least && value <= most ? value : undefined;
}

/** Minutes left empty are none. */
const minutesFrom = (text: string): number | undefined => (text.trim() === "" ? 0 : wholeFrom(text, 0, 1440));

// ── Services ────────────────────────────────────────────────────────────────

export interface PriceLine {
  size: PetSize;
  from: string;
  /** Empty for one fixed price. */
  to: string;
}

export interface ServiceDraft {
  id: string;
  isNew: boolean;
  kind: ServiceKind;
  nameEn: string;
  nameEs: string;
  bath: string;
  finish: string;
  /** The minutes are the app's suggestion, for the owner to change. */
  minutesAreAStart: boolean;
  prices: PriceLine[];
  /** The groomers who do it. */
  doers: string[];
}

/** A common service, named in both languages with minutes to start from. It carries no price: that is the salon's to say. */
export interface ServiceIdea {
  kind: ServiceKind;
  name: TwoNames;
  bathMinutes: number;
  finishMinutes: number;
}

export const serviceIdeas: readonly ServiceIdea[] = [
  { kind: "main", name: { en: "Full groom", es: "Grooming completo" }, bathMinutes: 45, finishMinutes: 75 },
  { kind: "main", name: { en: "Bath and brush", es: "Baño y cepillado" }, bathMinutes: 45, finishMinutes: 15 },
  { kind: "main", name: { en: "Bath and trim", es: "Baño y recorte" }, bathMinutes: 45, finishMinutes: 30 },
  { kind: "main", name: { en: "Puppy groom", es: "Grooming de cachorro" }, bathMinutes: 30, finishMinutes: 45 },
  { kind: "main", name: { en: "Cat groom", es: "Grooming de gato" }, bathMinutes: 30, finishMinutes: 60 },
  { kind: "add_on", name: { en: "Nail trim", es: "Corte de uñas" }, bathMinutes: 0, finishMinutes: 10 },
  { kind: "add_on", name: { en: "Ear cleaning", es: "Limpieza de oídos" }, bathMinutes: 0, finishMinutes: 10 },
  { kind: "add_on", name: { en: "Teeth brushing", es: "Cepillado de dientes" }, bathMinutes: 0, finishMinutes: 10 },
  { kind: "add_on", name: { en: "De-shedding", es: "Deslanado" }, bathMinutes: 15, finishMinutes: 15 },
];

const plainName = (name: string): string => name.trim().toLowerCase();
const namesMatch = (a: TwoNames, b: TwoNames): boolean => plainName(a.en) === plainName(b.en) || plainName(a.es) === plainName(b.es);

/** The common services the salon does not have, in use or not. */
export const ideasLeft = (book: SetupBook): ServiceIdea[] =>
  serviceIdeas.filter((idea) => !book.services.some((service) => namesMatch(service.name, idea.name)));

export const groomersOf = (book: SetupBook): TeamMember[] => onTeam(book).filter((member) => member.roles.groomer);

export const servicesInUse = (book: SetupBook): SalonService[] => book.services.filter((service) => !service.isRetired);

export const newServiceDraft = (book: SetupBook, idea: ServiceIdea | undefined, newId: NewId): ServiceDraft => ({
  id: newId(),
  isNew: true,
  kind: idea?.kind ?? "main",
  nameEn: idea?.name.en ?? "",
  nameEs: idea?.name.es ?? "",
  bath: idea ? String(idea.bathMinutes) : "",
  finish: idea ? String(idea.finishMinutes) : "",
  minutesAreAStart: idea !== undefined,
  prices: petSizes.map((size) => ({ size, from: "", to: "" })),
  doers: groomersOf(book).map((member) => member.id),
});

export const serviceDraft = (service: SalonService, book: SetupBook): ServiceDraft => ({
  id: service.id,
  isNew: false,
  kind: service.kind,
  nameEn: service.name.en,
  nameEs: service.name.es,
  bath: String(service.bathMinutes),
  finish: String(service.finishMinutes),
  minutesAreAStart: false,
  prices: petSizes.map((size) => {
    const price = service.prices.find((one) => one.size === size);
    return {
      size,
      from: price ? amountText(price.fromCents) : "",
      to: price && price.toCents > price.fromCents ? amountText(price.toCents) : "",
    };
  }),
  doers: groomersOf(book)
    .filter((member) => member.serviceIds.includes(service.id))
    .map((member) => member.id),
});

export type PriceFault = "notAnAmount" | "endsLower";

/** What is wrong with one line of prices, or nothing. An empty line is a size the service is not offered for. */
export function priceFault(line: PriceLine): PriceFault | undefined {
  const from = line.from.trim();
  const to = line.to.trim();
  if (from === "" && to === "") return undefined;
  const low = centsFrom(from);
  if (low === undefined) return "notAnAmount";
  if (to === "") return undefined;
  const high = centsFrom(to);
  if (high === undefined) return "notAnAmount";
  return high < low ? "endsLower" : undefined;
}

const pricesFrom = (lines: PriceLine[]): SizePrice[] =>
  lines.flatMap((line) => {
    const fromCents = centsFrom(line.from);
    return fromCents === undefined ? [] : [{ size: line.size, fromCents, toCents: centsFrom(line.to) ?? fromCents }];
  });

export type ServiceGap = "names" | "price" | "minutes";

/** What the service still needs before it can be saved, first things first. */
export function serviceGap(draft: ServiceDraft): ServiceGap | undefined {
  if (draft.nameEn.trim() === "" || draft.nameEs.trim() === "") return "names";
  if (draft.prices.some((line) => priceFault(line) !== undefined) || pricesFrom(draft.prices).length === 0) return "price";
  return minutesAreMissing(draft) ? "minutes" : undefined;
}

export function minutesAreMissing(draft: ServiceDraft): boolean {
  const bath = minutesFrom(draft.bath);
  const finish = minutesFrom(draft.finish);
  return bath === undefined || finish === undefined || bath + finish === 0;
}

export function servicePlan(draft: ServiceDraft, book: SetupBook): SetupChange[] {
  const before = book.services.find((service) => service.id === draft.id);
  const service: SalonService = {
    id: draft.id,
    name: { en: draft.nameEn.trim(), es: draft.nameEs.trim() },
    kind: draft.kind,
    bathMinutes: minutesFrom(draft.bath) ?? 0,
    finishMinutes: minutesFrom(draft.finish) ?? 0,
    prices: pricesFrom(draft.prices),
    isRetired: before?.isRetired ?? false,
    version: before?.version ?? 1,
  };
  const plan: SetupChange[] = !before ? [{ kind: "newService", service }] : same(before, service) ? [] : [{ kind: "service", service }];
  for (const member of groomersOf(book)) {
    const does = draft.doers.includes(member.id);
    if (member.serviceIds.includes(draft.id) === does) continue;
    const serviceIds = does ? [...member.serviceIds, draft.id] : member.serviceIds.filter((id) => id !== draft.id);
    plan.push({ kind: "performs", memberId: member.id, version: member.version, serviceIds });
  }
  return plan;
}

// ── Extra charges ───────────────────────────────────────────────────────────

export interface ChargeDraft {
  id: string;
  isNew: boolean;
  nameEn: string;
  nameEs: string;
  amount: string;
}

export const chargeIdeas: readonly TwoNames[] = [
  { en: "Matting", es: "Nudos" },
  { en: "Fleas or ticks", es: "Pulgas o garrapatas" },
  { en: "Extra handling", es: "Manejo especial" },
  { en: "Late pickup", es: "Recogido tarde" },
];

export const chargeIdeasLeft = (book: SetupBook): TwoNames[] =>
  chargeIdeas.filter((idea) => !book.charges.some((charge) => namesMatch(charge.name, idea)));

export const newChargeDraft = (idea: TwoNames | undefined, newId: NewId): ChargeDraft => ({
  id: newId(),
  isNew: true,
  nameEn: idea?.en ?? "",
  nameEs: idea?.es ?? "",
  amount: "",
});

export const chargeDraft = (charge: ExtraCharge): ChargeDraft => ({
  id: charge.id,
  isNew: false,
  nameEn: charge.name.en,
  nameEs: charge.name.es,
  amount: amountText(charge.amountCents),
});

export const chargeIsReady = (draft: ChargeDraft): boolean =>
  draft.nameEn.trim() !== "" && draft.nameEs.trim() !== "" && (centsFrom(draft.amount) ?? 0) > 0;

export function chargePlan(draft: ChargeDraft, book: SetupBook): SetupChange[] {
  const before = book.charges.find((charge) => charge.id === draft.id);
  const charge: ExtraCharge = {
    id: draft.id,
    name: { en: draft.nameEn.trim(), es: draft.nameEs.trim() },
    amountCents: centsFrom(draft.amount) ?? 0,
    isRetired: before?.isRetired ?? false,
    version: before?.version ?? 1,
  };
  if (!before) return [{ kind: "newCharge", charge }];
  return same(before, charge) ? [] : [{ kind: "charge", charge }];
}

// ── Agreements ──────────────────────────────────────────────────────────────

export interface AgreementDraft {
  id: string;
  isNew: boolean;
  kind: AgreementKind;
  nameEn: string;
  nameEs: string;
  isRequired: boolean;
  textEn: string;
  textEs: string;
  /** The id a new text would get. */
  textId: string;
}

/** What each kind is called. A name, not a text: the words of an agreement are the salon's own. */
export const agreementNames: Record<AgreementKind, TwoNames> = {
  matted_pet_release: { en: "Matted coat release", es: "Relevo por pelo enredado" },
  emergency_vet_authorization: { en: "Emergency vet authorization", es: "Autorización de veterinario en emergencia" },
  photo_consent: { en: "Photo permission", es: "Permiso para fotos" },
  cancellation_policy: { en: "Cancellation policy", es: "Política de cancelación" },
  other: { en: "", es: "" },
};

export const newAgreementDraft = (newId: NewId): AgreementDraft => ({
  id: newId(),
  isNew: true,
  kind: "matted_pet_release",
  nameEn: agreementNames.matted_pet_release.en,
  nameEs: agreementNames.matted_pet_release.es,
  isRequired: false,
  textEn: "",
  textEs: "",
  textId: newId(),
});

export const agreementDraft = (agreement: SalonAgreement, newId: NewId): AgreementDraft => ({
  id: agreement.id,
  isNew: false,
  kind: agreement.kind,
  nameEn: agreement.name.en,
  nameEs: agreement.name.es,
  isRequired: agreement.isRequired,
  textEn: agreement.text.en,
  textEs: agreement.text.es,
  textId: newId(),
});

/** Changes the kind, and the names with it while they are still the ones the app wrote. */
export function chooseAgreementKind(draft: AgreementDraft, kind: AgreementKind): AgreementDraft {
  const was = agreementNames[draft.kind];
  const now = agreementNames[kind];
  return {
    ...draft,
    kind,
    nameEn: draft.nameEn === was.en ? now.en : draft.nameEn,
    nameEs: draft.nameEs === was.es ? now.es : draft.nameEs,
  };
}

const longestText = 20_000;

export const agreementIsReady = (draft: AgreementDraft): boolean =>
  [draft.nameEn, draft.nameEs, draft.textEn, draft.textEs].every((text) => text.trim() !== "") &&
  [draft.textEn, draft.textEs].every((text) => text.trim().length <= longestText);

export function agreementPlan(draft: AgreementDraft, book: SetupBook): SetupChange[] {
  const before = book.agreements.find((agreement) => agreement.id === draft.id);
  const name = { en: draft.nameEn.trim(), es: draft.nameEs.trim() };
  const text = { en: draft.textEn.trim(), es: draft.textEs.trim() };
  if (!before) {
    const { id, kind, isRequired, textId } = draft;
    return [{ kind: "newAgreement", agreement: { id, kind, name, isRequired, isRetired: false, version: 1, textId, number: 1, text } }];
  }
  const agreement: SalonAgreement = { ...before, name, isRequired: draft.isRequired };
  const plan: SetupChange[] = same(before, agreement) ? [] : [{ kind: "agreement", agreement }];
  if (!same(before.text, text)) plan.push({ kind: "agreementText", agreementId: draft.id, textId: draft.textId, text });
  return plan;
}

/** True when saving publishes a new text of an agreement clients may already have signed. */
export const publishesText = (draft: AgreementDraft, book: SetupBook): boolean =>
  agreementPlan(draft, book).some((change) => change.kind === "agreementText");

// ── The team ────────────────────────────────────────────────────────────────

/** Someone who can be booked: when they work at one location, and which services they do. */
export interface GroomerDraft {
  memberId: string;
  locationId: string;
  week: Week;
  serviceIds: string[];
}

/** A groomer starts with the salon's hours and every service, which is what a person who works alone needs. */
export function groomerDraft(member: TeamMember, book: SetupBook, location: SetupLocation, newId: NewId): GroomerDraft {
  const offered = servicesInUse(book).map((service) => service.id);
  const own = offered.filter((id) => member.serviceIds.includes(id));
  return { memberId: member.id, locationId: location.id, week: shiftWeek(member, location, newId), serviceIds: own.length > 0 ? own : offered };
}

const memberChange = (before: TeamMember, after: TeamMember): SetupChange[] => (same(before, after) ? [] : [{ kind: "member", member: after }]);

/** The services a person does, as a change when they are not these already. Retired ones they did before stay. */
function servicesChange(member: TeamMember, chosen: string[], book: SetupBook): SetupChange[] {
  const offered = servicesInUse(book).map((service) => service.id);
  const kept = member.serviceIds.filter((id) => chosen.includes(id) || !offered.includes(id));
  const added = offered.filter((id) => chosen.includes(id) && !member.serviceIds.includes(id));
  const after = [...kept, ...added];
  return same(member.serviceIds, after) ? [] : [{ kind: "performs", memberId: member.id, version: member.version, serviceIds: after }];
}

export function shiftsPlan(draft: GroomerDraft, book: SetupBook): SetupChange[] {
  const member = book.members.find((one) => one.id === draft.memberId);
  return member ? shiftChange(member, draft.locationId, shiftsOf(draft.week, draft.locationId)) : [];
}

export function performsPlan(draft: GroomerDraft, book: SetupBook): SetupChange[] {
  const member = book.members.find((one) => one.id === draft.memberId);
  return member ? servicesChange(member, draft.serviceIds, book) : [];
}

/** Everything that makes a person bookable: the groomer role, their shifts and their services. */
export function groomerPlan(draft: GroomerDraft, book: SetupBook): SetupChange[] {
  const member = book.members.find((one) => one.id === draft.memberId);
  if (!member) return [];
  return [...memberChange(member, { ...member, roles: { ...member.roles, groomer: true } }), ...shiftsPlan(draft, book), ...performsPlan(draft, book)];
}

export interface InviteDraft {
  id: string;
  name: string;
  email: string;
  roles: Roles;
  /** Gives a groomer the salon's hours as shifts. */
  worksSalonHours: boolean;
  doesEveryService: boolean;
  locationId: string;
  week: Week;
}

export const inviteDraft = (location: SetupLocation, newId: NewId): InviteDraft => ({
  id: newId(),
  name: "",
  email: "",
  roles: { owner: false, frontDesk: false, groomer: true },
  worksSalonHours: true,
  doesEveryService: true,
  locationId: location.id,
  week: hoursWeek(location, newId),
});

export const emailIsWhole = (email: string): boolean => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email.trim());

const plainEmail = (text: string): string => text.trim().toLowerCase();

/** The person on the team who already has this email. Someone who was removed can be invited again. */
export const teammateWith = (email: string, book: SetupBook): TeamMember | undefined =>
  onTeam(book).find((member) => plainEmail(member.email) === plainEmail(email));

export const hasARole = (roles: Roles): boolean => roles.owner || roles.frontDesk || roles.groomer;

export function inviteIsReady(draft: InviteDraft, book: SetupBook): boolean {
  const mate = teammateWith(draft.email, book);
  return (
    draft.name.trim() !== "" &&
    emailIsWhole(draft.email) &&
    hasARole(draft.roles) &&
    // The invitation itself may be saved already, with the shifts still to go.
    (mate === undefined || mate.id === draft.id)
  );
}

export function invitePlan(draft: InviteDraft, book: SetupBook): SetupChange[] {
  const before = book.members.find((member) => member.id === draft.id);
  const member: TeamMember = before ?? {
    id: draft.id,
    name: draft.name.trim(),
    email: plainEmail(draft.email),
    status: "invited",
    invitationSentAt: undefined,
    roles: draft.roles,
    maxPetsPerDay: undefined,
    maxPetsAtOnce: undefined,
    commissionBps: undefined,
    version: 1,
    shifts: [],
    serviceIds: [],
  };
  const plan: SetupChange[] = before ? [] : [{ kind: "invite", member }];
  if (draft.roles.groomer) {
    if (draft.worksSalonHours) plan.push(...shiftChange(member, draft.locationId, shiftsOf(draft.week, draft.locationId)));
    if (draft.doesEveryService) plan.push(...servicesChange(member, servicesInUse(book).map((service) => service.id), book));
  }
  if (!member.invitationSentAt) plan.push({ kind: "invitation", memberId: member.id });
  return plan;
}

/** True when this person is the only owner who can sign in, so the salon cannot lose them. */
export const isLastOwner = (member: TeamMember, book: SetupBook): boolean =>
  member.roles.owner &&
  member.status === "active" &&
  !book.members.some((other) => other.id !== member.id && other.roles.owner && other.status === "active");

/** A person's name and what they may do. */
export interface RolesDraft {
  memberId: string;
  name: string;
  roles: Roles;
}

export const rolesDraft = (member: TeamMember): RolesDraft => ({ memberId: member.id, name: member.name, roles: member.roles });

export const rolesAreReady = (draft: RolesDraft): boolean => draft.name.trim() !== "" && hasARole(draft.roles);

export function rolesPlan(draft: RolesDraft, book: SetupBook): SetupChange[] {
  const member = book.members.find((one) => one.id === draft.memberId);
  return member ? memberChange(member, { ...member, name: draft.name.trim(), roles: draft.roles }) : [];
}

export interface PayDraft {
  memberId: string;
  commission: string;
  perDay: string;
  atOnce: string;
}

export const payDraft = (member: TeamMember): PayDraft => ({
  memberId: member.id,
  commission: member.commissionBps === undefined ? "" : amountText(member.commissionBps),
  perDay: member.maxPetsPerDay === undefined ? "" : String(member.maxPetsPerDay),
  atOnce: member.maxPetsAtOnce === undefined ? "" : String(member.maxPetsAtOnce),
});

export const payIsReady = (draft: PayDraft): boolean =>
  (draft.commission.trim() === "" || shareFrom(draft.commission) !== undefined) &&
  [draft.perDay, draft.atOnce].every((text) => text.trim() === "" || wholeFrom(text, 1, 1000) !== undefined);

export function payPlan(draft: PayDraft, book: SetupBook): SetupChange[] {
  const member = book.members.find((one) => one.id === draft.memberId);
  if (!member) return [];
  return memberChange(member, {
    ...member,
    maxPetsPerDay: wholeFrom(draft.perDay, 1, 1000),
    maxPetsAtOnce: wholeFrom(draft.atOnce, 1, 1000),
    commissionBps: shareFrom(draft.commission),
  });
}

// ── Days off ────────────────────────────────────────────────────────────────

export interface TimeOffDraft {
  id: string;
  memberId: string;
  firstDay: string;
  lastDay: string;
  note: string;
}

export const timeOffDraft = (memberId: string, today: string, newId: NewId): TimeOffDraft => ({
  id: newId(),
  memberId,
  firstDay: today,
  lastDay: today,
  note: "",
});

/** Moves the first day, and the last one with it when it would come before. */
export const startOn = (draft: TimeOffDraft, day: string): TimeOffDraft => ({
  ...draft,
  firstDay: day,
  lastDay: draft.lastDay < day ? day : draft.lastDay,
});

export const timeOffIsReady = (draft: TimeOffDraft): boolean => draft.firstDay !== "" && draft.lastDay >= draft.firstDay;

export function timeOffPlan(draft: TimeOffDraft, book: SetupBook): SetupChange[] {
  if (book.timeOff.some((one) => one.id === draft.id)) return [];
  const timeOff: TimeOff = {
    id: draft.id,
    memberId: draft.memberId,
    firstDay: draft.firstDay,
    lastDay: draft.lastDay,
    note: draft.note.trim() || undefined,
  };
  return [{ kind: "timeOff", timeOff }];
}
