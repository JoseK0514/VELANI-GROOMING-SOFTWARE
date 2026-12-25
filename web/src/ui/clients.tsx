"use client";

import { t } from "@/core/words";
import { PawIcon } from "./icons";
import { NotBuilt } from "./notBuilt";
import type { PlaceProps } from "./place";

/** The Clients place. */
export function Clients(_: PlaceProps) {
  return <NotBuilt title={t("Clients")} icon={<PawIcon />} />;
}
