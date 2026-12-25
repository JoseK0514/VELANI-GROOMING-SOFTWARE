"use client";

import type { ReactNode } from "react";
import { t } from "@/core/words";

export function NotBuilt({ title, icon }: { title: string; icon: ReactNode }) {
  return (
    <div className="list">
      <header className="page-head">
        <h1>{title}</h1>
      </header>
      <div className="center">
        {icon}
        <p>{t("This screen is not built yet.")}</p>
      </div>
    </div>
  );
}
