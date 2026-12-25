"use client";

import dynamic from "next/dynamic";

const Scene = dynamic(() => import("./scenes"), { ssr: false });

export function SceneLoader({ name, language }: { name: string; language: "en" | "es" }) {
  return <Scene name={name} language={language} />;
}
