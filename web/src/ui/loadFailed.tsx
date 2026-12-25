"use client";

import { useSyncExternalStore } from "react";
import type { Language } from "@/core/words";

/**
 * The words live here, and not with all the others, because the file that
 * holds those may be the one that did not arrive.
 */
const words: Record<Language, { title: string; text: string; again: string }> = {
  en: { title: "The app did not load", text: "Check the connection and try again.", again: "Try again" },
  es: { title: "La app no cargó", text: "Revise la conexión e intente de nuevo.", again: "Intentar de nuevo" },
};

const never = () => () => {};

/** The page that failed is gone and took its language with it, so the browser's own is asked. */
const spoken = (): Language => (navigator.language.toLowerCase().startsWith("es") ? "es" : "en");

export function LoadFailed() {
  const language = useSyncExternalStore<Language>(never, spoken, () => "en");
  const { title, text, again } = words[language];
  return (
    <html lang={language}>
      <body>
        <title>PomBop</title>
        <main className="center full branded">
          <div className="center-words" role="alert">
            <h2>{title}</h2>
            <p>{text}</p>
          </div>
          <button type="button" className="primary" onClick={() => window.location.reload()}>
            {again}
          </button>
        </main>
      </body>
    </html>
  );
}
