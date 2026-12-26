"use client";

import { type KeyboardEvent, useEffect, useId, useRef } from "react";
import { t } from "@/core/words";
import { MoreIcon } from "./icons";

/** One thing to do with a row. */
export interface Option {
  title: string;
  onChoose: () => void;
  /** Takes something away. It is red and comes last, whatever its place in the list. */
  destructive?: boolean;
}

const gap = 4;

/**
 * The one ⋯ at the side of a row or a block, with what can be done to it.
 *
 * It takes the place of two or more secondary text buttons that would repeat
 * on every row. What a page is for stays outside, in its main button.
 */
export function OptionsMenu({ name, options, disabled, }: { /** What the options are about, such as a person or a device. */ name: string; options: Option[]; disabled?: boolean }) {
  const id = useId();
  const button = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const inOrder = [...options.filter((option) => !option.destructive), ...options.filter((option) => option.destructive)];

  useEffect(() => {
    const element = menu.current;
    if (!element) return;
    const place = () => {
      const at = button.current?.getBoundingClientRect();
      if (!at || !element.matches(":popover-open")) return;
      const left = Math.max(gap, Math.min(at.right - element.offsetWidth, window.innerWidth - element.offsetWidth - gap));
      const fitsBelow = at.bottom + gap + element.offsetHeight <= window.innerHeight - gap;
      const top = Math.max(gap, fitsBelow ? at.bottom + gap : at.top - gap - element.offsetHeight);
      element.style.setProperty("--options-left", `${left}px`);
      element.style.setProperty("--options-top", `${top}px`);
    };
    const toggled = (event: Event) => {
      const isOpen = (event as ToggleEvent).newState === "open";
      button.current?.setAttribute("aria-expanded", String(isOpen));
      if (!isOpen) return;
      place();
      element.querySelector<HTMLElement>("[role=menuitem]")?.focus();
    };
    // The menu belongs to its row. When the row moves, it goes.
    const scrolled = (event: Event) => {
      if (event.target !== element && element.matches(":popover-open")) element.hidePopover();
    };
    element.addEventListener("toggle", toggled);
    window.addEventListener("resize", place);
    window.addEventListener("scroll", scrolled, { capture: true, passive: true });
    return () => {
      element.removeEventListener("toggle", toggled);
      window.removeEventListener("resize", place);
      window.removeEventListener("scroll", scrolled, { capture: true });
    };
  }, []);

  const close = () => {
    menu.current?.hidePopover();
    button.current?.focus();
  };
  const move = (event: KeyboardEvent) => {
    const items = [...(menu.current?.querySelectorAll<HTMLElement>("[role=menuitem]") ?? [])];
    const at = items.indexOf(document.activeElement as HTMLElement);
    const next = event.key === "ArrowDown" ? (at + 1) % items.length : event.key === "ArrowUp" ? (at - 1 + items.length) % items.length : event.key === "Home" ? 0 : event.key === "End" ? items.length - 1 : undefined;
    if (event.key === "Tab") return close();
    if (next === undefined) return;
    event.preventDefault();
    items[next]?.focus();
  };

  return (
    <>
      <button ref={button} type="button" className="options" aria-label={t("Options for %@", name)} aria-haspopup="menu" aria-expanded={false} aria-controls={id} popoverTarget={id} disabled={disabled}>
        <MoreIcon />
      </button>
      <div ref={menu} id={id} popover="auto" className="options-menu" role="menu" aria-label={t("Options for %@", name)} onKeyDown={move}>
        {inOrder.map((option) => (
          <button
            key={option.title}
            type="button"
            role="menuitem"
            tabIndex={-1}
            className={option.destructive ? "destructive" : undefined}
            onClick={() => {
              close();
              option.onChoose();
            }}
          >
            {option.title}
          </button>
        ))}
      </div>
    </>
  );
}
