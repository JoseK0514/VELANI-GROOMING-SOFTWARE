"use client";

import type { ReactNode } from "react";
import { InfoButton, type ScreenInfo } from "@/ui/info";
import { Sheet } from "@/ui/parts";

const sample: ScreenInfo = {
  title: "About this service",
  items: [
    { head: "Prices", text: "Leave a size empty when you do not offer it. Write a second price when it depends on the coat." },
    { head: "Minutes", text: "These minutes are a start. Change them to how long you take." },
  ],
};

const page = (open: boolean) => (
  <main className="main">
    <div className="list">
      <header className="page-head">
        <div className="title-line">
          <h1>Full groom</h1>
          <InfoButton info={sample} open={open} />
        </div>
      </header>
    </div>
  </main>
);

/** The (i) of a screen, closed, open and inside a sheet, with made-up words. */
export const infoScenes: Record<string, () => ReactNode> = {
  infoButton: () => page(false),
  infoOpen: () => page(true),
  infoInSheet: () => <Sheet title="Full groom" action="Save" info={sample} onAct={() => {}} onClose={() => {}} />,
};
