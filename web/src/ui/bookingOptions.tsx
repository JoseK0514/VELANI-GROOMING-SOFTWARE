"use client";

import { Fragment, useEffect, useId, useRef } from "react";

export interface Option {
  id: string;
  title: string;
  /** Cannot be taken back with one press. These come last, after a line. */
  destructive?: boolean;
  /** A line sets it apart from what is above it. */
  apart?: boolean;
  onAct: () => void;
}

const gap = 4;

/** What else can be done with a row or a part of a page, behind one quiet button at its side. */
export function OptionsMenu({ label, options, disabled = false }: { label: string; options: Option[]; disabled?: boolean }) {
  const id = useId();
  const button = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const isShown = options.length > 0;

  useEffect(() => {
    const element = menu.current;
    if (!element) return;
    const place = () => {
      const at = button.current?.getBoundingClientRect();
      if (!at || !element.matches(":popover-open")) return;
      const left = Math.max(gap, Math.min(at.right - element.offsetWidth, window.innerWidth - element.offsetWidth - gap));
      const fits = at.bottom + gap + element.offsetHeight <= window.innerHeight - gap;
      element.style.left = `${left}px`;
      element.style.top = `${fits ? at.bottom + gap : Math.max(gap, at.top - gap - element.offsetHeight)}px`;
    };
    const toggled = (event: Event) => {
      const isOpen = (event as ToggleEvent).newState === "open";
      button.current?.setAttribute("aria-expanded", String(isOpen));
      place();
      if (isOpen) element.querySelector<HTMLElement>('[role="menuitem"]')?.focus();
    };
    const close = () => element.hidePopover();
    element.addEventListener("toggle", toggled);
    window.addEventListener("resize", close);
    return () => {
      element.removeEventListener("toggle", toggled);
      window.removeEventListener("resize", close);
    };
  }, [isShown]);

  if (!isShown) return null;

  const move = (event: React.KeyboardEvent) => {
    const items = [...(menu.current?.querySelectorAll<HTMLElement>('[role="menuitem"]') ?? [])];
    const at = items.indexOf(document.activeElement as HTMLElement);
    const next = { ArrowDown: at + 1, ArrowUp: at - 1, Home: 0, End: items.length - 1 }[event.key];
    if (event.key === "Tab") menu.current?.hidePopover();
    if (next === undefined) return;
    event.preventDefault();
    items[(next + items.length) % items.length]?.focus();
  };

  return (
    <>
      <button ref={button} type="button" className="options" aria-label={label} aria-haspopup="menu" aria-expanded={false} aria-controls={id} disabled={disabled} popoverTarget={id}>
        <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false" fill="currentColor">
          <circle cx="5" cy="12" r="1.9" />
          <circle cx="12" cy="12" r="1.9" />
          <circle cx="19" cy="12" r="1.9" />
        </svg>
      </button>
      <div ref={menu} id={id} popover="auto" role="menu" aria-label={label} className="options-menu" onKeyDown={move}>
        {options.map((option, index) => (
          <Fragment key={option.id}>
            {index > 0 && (option.apart || (option.destructive && !options[index - 1]?.destructive)) ? <hr /> : null}
            <button
              type="button"
              role="menuitem"
              tabIndex={-1}
              className={option.destructive ? "destructive" : undefined}
              onClick={() => {
                menu.current?.hidePopover();
                option.onAct();
              }}
            >
              {option.title}
            </button>
          </Fragment>
        ))}
      </div>
    </>
  );
}
