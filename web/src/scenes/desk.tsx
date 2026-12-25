"use client";

import type { ReactNode } from "react";
import type { DropOff } from "@/core/booking";
import type { BookingModel } from "@/core/bookingModel";
import { booking, type BookingScene, forMax, maxOnly } from "./booking";
import * as book from "./bookingSample";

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

/** Pictures of the front desk's own screens. List each name in scripts/scenes/desk.txt too. */
export const deskScenes: Record<string, () => ReactNode> = {
  deskNobodyFree: () => busy(),
  deskLaterChosen: () => busy(comesBack),
  deskLaterBooked: () =>
    busy(async (model) => {
      comesBack(model);
      await model.send();
    }),
  deskDayFull: () => busy(undefined, { script: { dropOffs: (day) => (day === book.today ? [] : book.dropOffs(day)) } }),
  deskClosedToday: () => busy(undefined, { start: { ...maxIsHere, now: () => book.at("2026-12-27", 10, 50) } }),
  deskAnotherDay: () => busy((model) => model.chooseAnotherDay(), { script: { dropOffs: (day) => (day === book.today ? [] : book.dropOffs(day)) } }),
};
