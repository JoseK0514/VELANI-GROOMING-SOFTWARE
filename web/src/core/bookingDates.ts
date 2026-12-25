/**
 * Dates the way the server names them, such as "2026-12-24". A date is a day
 * on the salon's calendar and not a moment, so none of this needs a time zone.
 */

const dayMs = 86_400_000;
const parsed = (date: string): Date => new Date(`${date}T00:00:00Z`);
const written = (date: Date): string => date.toISOString().slice(0, 10);

export const addDays = (date: string, days: number): string => written(new Date(parsed(date).getTime() + days * dayMs));

/** 0 is Sunday, as the server counts. */
export const weekdayOf = (date: string): number => parsed(date).getUTCDay();

export const dayNumber = (date: string): number => parsed(date).getUTCDate();

/** The seven days of the date's week, Sunday first. */
export function weekOf(date: string): string[] {
  const first = addDays(date, -weekdayOf(date));
  return [0, 1, 2, 3, 4, 5, 6].map((days) => addDays(first, days));
}

/** Every day of the date's month. */
export function monthOf(date: string): string[] {
  const first = parsed(date);
  first.setUTCDate(1);
  const days: string[] = [];
  for (let day = first; day.getUTCMonth() === parsed(date).getUTCMonth(); day = new Date(day.getTime() + dayMs)) days.push(written(day));
  return days;
}

/** The same day some months away, or that month's last day when it is shorter. */
export function addMonths(date: string, months: number): string {
  const from = parsed(date);
  const last = new Date(Date.UTC(from.getUTCFullYear(), from.getUTCMonth() + months + 1, 0));
  last.setUTCDate(Math.min(from.getUTCDate(), last.getUTCDate()));
  return written(last);
}
