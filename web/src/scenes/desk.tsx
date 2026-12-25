"use client";

import type { ReactNode } from "react";
import type { DropOff } from "@/core/booking";
import type { BookingModel } from "@/core/bookingModel";
import { stepsFrom } from "@/core/scripted";
import { currentLanguage } from "@/core/words";
import { PublicPage } from "@/ui/publicPage";
import { booking, type BookingScene, calendar, change, forMax, maxOnly } from "./booking";
import * as book from "./bookingSample";
import { reviewScenes } from "./deskReview";
import * as sample from "./sample";
import { today, visitPath } from "./stage";

const maxIsHere = { ...forMax, purpose: "walkIn" as const };
const fullNow = (day: string): DropOff[] => [book.exact(day, 13), book.exact(day, 14, 30), book.exact(day, 15, 30)];

/** Max at the counter while every groomer is busy, taken as far as `then` goes. */
const busy = (then: (model: BookingModel) => Promise<void> | void = () => {}, more: Partial<BookingScene> = {}): ReactNode =>
  booking({
    start: maxIsHere,
    script: { dropOffs: fullNow },
    steps: async (model) => {
      await maxOnly(model);
      await then(model);
    },
    ...more,
  });

function comesBack(model: BookingModel): void {
  const open = model.entry("scene-pet-max")?.open;
  const later = open && model.laterToday(open)[2];
  if (later) model.chooseTime("scene-pet-max", later);
}

const bites = [{ code: "bites" as const }];
/** Pets that bite, with short names and long ones, before they arrive and once they owe. */
const biters = {
  ...sample.busyDay,
  visits: [
    ...sample.busyDay.visits,
    { ...sample.longInFull.visit, id: "scene-long-arriving", status: "scheduled" as const, dueCents: 0, alerts: bites },
    { ...sample.bella, id: "scene-ready-biter", petName: "Canela", alerts: bites },
  ],
};

/** Coco comes tomorrow. */
const onFriday = { dropOffFrom: book.at(book.friday, 11), dropOffTo: book.at(book.friday, 11), expectedPickupAt: book.at(book.friday, 14), steps: stepsFrom("scheduled", false) };
const dayLater = (date: Date) => new Date(date.getTime() + 24 * 3_600_000);
const tomorrow = {
  ...sample.cocoInFull,
  visit: { ...sample.coco, dropOffFrom: dayLater(sample.coco.dropOffFrom), dropOffTo: dayLater(sample.coco.dropOffTo), steps: stepsFrom("scheduled", false) },
};

/** Pictures of the front desk's own screens. List each name in scripts/scenes/desk.txt too. */
export const deskScenes: Record<string, () => ReactNode> = {
  deskHelp: () => <PublicPage page="help" language={currentLanguage()} />,
  deskPrivacy: () => <PublicPage page="privacy" language={currentLanguage()} />,
  deskTerms: () => <PublicPage page="terms" language={currentLanguage()} />,
  ...reviewScenes,
  deskNobodyFree: () => busy(),
  deskLaterChosen: () => busy(comesBack),
  deskLaterBooked: () =>
    busy(async (model) => {
      comesBack(model);
      await model.send();
    }),
  deskDayFull: () => busy(undefined, { script: { dropOffs: (day) => (day === book.today ? [] : book.dropOffs(day)) } }),
  deskClosedToday: () => busy(undefined, { start: { ...maxIsHere, now: () => book.at("2026-12-27", 10, 50) } }),
  deskBites: () => today({ day: biters }),
  deskBitesCalendar: () =>
    calendar({
      script: { visits: book.visits.map((entry) => (["Toby", "Nala"].includes(entry.visit.petName) ? { ...entry, visit: { ...entry.visit, alerts: bites } } : entry)) },
    }),
  deskOtherDay: () => change({}, onFriday),
  deskNotToday: () => today({ path: visitPath(tomorrow), visit: tomorrow, visitStart: { detail: tomorrow, trouble: { work: "checkingIn", failure: { kind: "refused", reason: "notToday" }, day: tomorrow.visit.dropOffFrom } } }),
  deskAnotherDay: () => busy((model) => model.chooseAnotherDay(), { script: { dropOffs: (day) => (day === book.today ? [] : book.dropOffs(day)) } }),
};
