"use client";

import { t } from "@/core/words";
import { CalendarIcon } from "./icons";
import { NotBuilt } from "./notBuilt";
import type { PlaceProps } from "./place";

/** The Calendar place. */
export function Calendar(_: PlaceProps) {
  return <NotBuilt title={t("Calendar")} icon={<CalendarIcon />} />;
}
