"use client";

import { useEffect, useId, useRef } from "react";
import { t } from "@/core/words";
import { LinkButton } from "./parts";
import { placesBeforeDrawn } from "./popover";

/**
 * What a screen's (i) button explains: a title and its short paragraphs.
 *
 * A screen keeps its explanations here, in one place, so the page itself
 * shows only what a person fills in or acts on. What went wrong, and what a
 * person must know before a step that cannot be undone, stays on the page.
 */
export interface ScreenInfo {
  title: string;
  /** `head` is what the paragraph is about, usually the name of a field on the screen. */
  items: { head?: string; text: string }[];
}

const gap = 8;

/** The one (i) of a screen: a panel beside the button, or one from the bottom on a phone. */
export function InfoButton({ info, open = false }: { info: ScreenInfo; open?: boolean }) {
  const id = useId();
  const button = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const element = panel.current;
    if (!element) return;
    // The panel's place follows the button. On a phone the style sheet decides it.
    const place = () => {
      const at = button.current?.getBoundingClientRect();
      if (!at || !element.matches(":popover-open")) return;
      const left = Math.max(gap, Math.min(at.right - element.offsetWidth, window.innerWidth - element.offsetWidth - gap));
      const below = at.bottom + gap;
      const top = Math.max(gap, Math.min(below, window.innerHeight - element.offsetHeight - gap));
      element.style.setProperty("--info-left", `${left}px`);
      element.style.setProperty("--info-top", `${top}px`);
    };
    const stops = placesBeforeDrawn(element, place);
    window.addEventListener("resize", place);
    if (open) element.showPopover();
    place();
    return () => {
      stops();
      window.removeEventListener("resize", place);
    };
  }, [open]);

  return (
    <>
      <button ref={button} type="button" className="info" aria-label={info.title} popoverTarget={id}>
        <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round">
          <circle cx="12" cy="12" r="9" />
          <path d="M12 11v5" />
          <path d="M12 7.9h.01" strokeWidth="2.4" />
        </svg>
      </button>
      <div ref={panel} id={id} popover="auto" className="info-panel" role="dialog" aria-label={info.title}>
        <h2>{info.title}</h2>
        {info.items.map((item) => (
          <div key={item.text} className="info-item">
            {item.head ? <h3>{item.head}</h3> : null}
            <p>{item.text}</p>
          </div>
        ))}
        <LinkButton onClick={() => panel.current?.hidePopover()}>{t("Close")}</LinkButton>
      </div>
    </>
  );
}
