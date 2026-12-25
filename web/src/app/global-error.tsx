"use client";

import { LoadFailed } from "@/ui/loadFailed";
import "./globals.css";

/** Takes the place of the whole page when the app itself stops, for example because one of its files did not load. */
export default function GlobalError() {
  return <LoadFailed />;
}
