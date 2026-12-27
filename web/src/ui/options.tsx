"use client";

import { type KeyboardEvent, useEffect, useId, useRef, useState } from "react";
import { MoreIcon, PlusIcon } from "./icons";
import { NewTab } from "./parts";
import { placesBeforeDrawn } from "./popover";

/** One choice under the three dots. It opens an address or does something on the page. */
export type Option = { id: string; title: string; destructive?: boolean } & ({ href: string; newTab?: boolean } | { onAct: () => void });

const gap = 8;

/**
 * The three dots at the end of a row, for what can be done with what the row
 * shows. The row itself stays quiet text. A page's main action never goes in
 * here, and neither does anything a person must see before they act.
 *
 * Each group is a list of choices, with a line between groups. Arrow keys,
 * Home and End move, and Escape goes back to the button.
 */
export function OptionsMenu({ label, groups, disabled = false }: { label: string; groups: Option[][]; disabled?: boolean }) {
  const id = useId();
  const button = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  /** Which end the focus starts at. */
  const fromEnd = useRef(false);
  const [open, setOpen] = useState(false);
  const shown = groups.filter((group) => group.length > 0);

  const choices = () => [...(menu.current?.querySelectorAll<HTMLElement>("[role=menuitem]") ?? [])];

  useEffect(() => {
    const element = menu.current;
    if (!element) return;
    const place = () => {
      const at = button.current?.getBoundingClientRect();
      if (!at || !element.matches(":popover-open")) return;
      const left = Math.max(gap, Math.min(at.right - element.offsetWidth, window.innerWidth - element.offsetWidth - gap));
      // Under the button, or above it where there is more room.
      const fits = at.bottom + element.offsetHeight + gap <= window.innerHeight;
      const top = fits ? at.bottom : Math.max(gap, at.top - element.offsetHeight);
      element.style.setProperty("--menu-left", `${left}px`);
      element.style.setProperty("--menu-top", `${Math.min(top, Math.max(gap, window.innerHeight - element.offsetHeight - gap))}px`);
    };
    const toggled = (event: Event) => {
      const isOpen = (event as ToggleEvent).newState === "open";
      setOpen(isOpen);
      if (!isOpen) return;
      const all = [...element.querySelectorAll<HTMLElement>("[role=menuitem]")];
      all[fromEnd.current ? all.length - 1 : 0]?.focus({ preventScroll: true });
      fromEnd.current = false;
    };
    const stops = placesBeforeDrawn(element, place);
    element.addEventListener("toggle", toggled);
    window.addEventListener("resize", place);
    window.addEventListener("scroll", place, true);
    return () => {
      stops();
      element.removeEventListener("toggle", toggled);
      window.removeEventListener("resize", place);
      window.removeEventListener("scroll", place, true);
    };
  }, []);

  const close = () => {
    menu.current?.hidePopover();
    button.current?.focus({ preventScroll: true });
  };

  const onButtonKey = (event: KeyboardEvent) => {
    if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
    event.preventDefault();
    fromEnd.current = event.key === "ArrowUp";
    menu.current?.showPopover();
  };

  const onMenuKey = (event: KeyboardEvent) => {
    const all = choices();
    const at = all.indexOf(document.activeElement as HTMLElement);
    const next = { ArrowDown: (at + 1) % all.length, ArrowUp: (at - 1 + all.length) % all.length, Home: 0, End: all.length - 1 }[event.key];
    if (next !== undefined) {
      event.preventDefault();
      all[next]?.focus();
    } else if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      close();
    } else if (event.key === "Tab") {
      // Leaves from the button, so the order of the page holds.
      close();
    } else if (event.key === " " && at >= 0) {
      // A link does not answer to the space bar by itself.
      event.preventDefault();
      all[at]?.click();
    }
  };

  return (
    <span className="row-options">
      <button ref={button} type="button" className="mark" aria-label={label} aria-haspopup="menu" aria-expanded={open} popoverTarget={id} disabled={disabled} onKeyDown={onButtonKey}>
        <MoreIcon />
      </button>
      <div ref={menu} id={id} popover="auto" className="options" role="menu" aria-label={label} onKeyDown={onMenuKey}>
        {shown.map((group, index) => (
          <div key={group[0]!.id} role="group">
            {index > 0 ? <hr /> : null}
            {group.map((option) => {
              const className = option.destructive ? "destructive" : undefined;
              return "href" in option ? (
                <a key={option.id} role="menuitem" tabIndex={-1} className={className} href={option.href} {...(option.newTab ? { target: "_blank", rel: "noopener noreferrer" } : {})} onClick={close}>
                  {option.title}
                  {option.newTab ? <NewTab /> : null}
                </a>
              ) : (
                <button
                  key={option.id}
                  type="button"
                  role="menuitem"
                  tabIndex={-1}
                  className={className}
                  onClick={() => {
                    // The focus is on the three dots again before a dialog opens, so it comes back to them.
                    close();
                    option.onAct();
                  }}
                >
                  {option.title}
                </button>
              );
            })}
          </div>
        ))}
      </div>
    </span>
  );
}

/** Adds one more to the part of a page it stands beside, such as a contact. */
export function AddButton({ title, onClick }: { title: string; onClick: () => void }) {
  return (
    <button type="button" className="mark" aria-label={title} title={title} onClick={onClick}>
      <PlusIcon />
    </button>
  );
}
