"use client";

import { type KeyboardEvent, type MouseEvent, useEffect, useId, useRef, useState } from "react";
import { t } from "@/core/words";
import { MoreIcon } from "./icons";

/** One thing the menu does: a call or a message through its address, anything else through its action. */
export interface Option {
  title: string;
  href?: string;
  onAct?: () => void;
  /** Takes something away. It goes last. */
  isDestructive?: boolean;
  /** A line over it sets it apart from the ones before. */
  startsGroup?: boolean;
}

/**
 * What else can be done with a person or a pet, behind one quiet button at the
 * side of its name. The main action of a page, warnings and money that is owed
 * never go in here.
 */
export function OptionsMenu({ name, options, disabled = false }: { name: string; options: Option[]; disabled?: boolean }) {
  const id = useId();
  const button = useRef<HTMLButtonElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const [isOpen, setOpen] = useState(false);
  const items = () => [...(list.current?.querySelectorAll<HTMLElement>("[role=menuitem]") ?? [])];

  useEffect(() => {
    const menu = list.current;
    if (!menu) return;
    const follow = (event: Event) => setOpen((event as ToggleEvent).newState === "open");
    menu.addEventListener("toggle", follow);
    return () => menu.removeEventListener("toggle", follow);
  }, []);
  // The menu stands still on the screen, so it leaves when the page under it moves.
  useEffect(() => {
    if (!isOpen) return;
    const close = (event: Event) => {
      if (!(event.target instanceof Node) || !list.current?.contains(event.target)) list.current?.hidePopover();
    };
    window.addEventListener("scroll", close, true);
    window.addEventListener("resize", close);
    return () => {
      window.removeEventListener("scroll", close, true);
      window.removeEventListener("resize", close);
    };
  }, [isOpen]);

  const show = () => {
    const menu = list.current;
    const from = button.current?.getBoundingClientRect();
    if (!menu || !from) return;
    if (menu.matches(":popover-open")) return menu.hidePopover();
    menu.showPopover();
    const { offsetWidth: width, offsetHeight: height } = menu;
    const edge = 8;
    const below = from.bottom + 4;
    menu.style.left = `${Math.max(edge, Math.min(from.right - width, window.innerWidth - width - edge))}px`;
    menu.style.top = `${Math.max(edge, below + height + edge <= window.innerHeight ? below : from.top - height - 4)}px`;
    items()[0]?.focus({ preventScroll: true });
  };
  const close = () => {
    list.current?.hidePopover();
    button.current?.focus({ preventScroll: true });
  };
  const steer = (event: KeyboardEvent) => {
    const all = items();
    const at = all.indexOf(document.activeElement as HTMLElement);
    const to = { ArrowDown: at + 1, ArrowUp: at - 1, Home: 0, End: all.length - 1 }[event.key];
    if (to !== undefined) {
      event.preventDefault();
      all[(to + all.length) % all.length]?.focus();
    } else if (event.key === "Escape") {
      // Only the menu closes, not a dialog it is in.
      event.preventDefault();
      event.stopPropagation();
      close();
    } else if (event.key === "Tab") {
      close();
    }
  };
  if (options.length === 0) return null;
  return (
    <>
      <button ref={button} type="button" className="options" aria-haspopup="menu" aria-expanded={isOpen} aria-controls={id} aria-label={t("Options for %@", name)} disabled={disabled} onClick={show}>
        <MoreIcon />
      </button>
      <div ref={list} id={id} popover="auto" role="menu" aria-label={t("Options for %@", name)} className="options-menu" onKeyDown={steer}>
        {options.map((option) => {
          const shared = {
            role: "menuitem",
            tabIndex: -1,
            className: [option.isDestructive ? "destructive" : "", option.startsGroup ? "apart" : ""].join(" ").trim() || undefined,
            onClick: (event: MouseEvent) => {
              event.stopPropagation();
              // The button has the focus again before a dialog opens, so it gets it back from the dialog.
              close();
              option.onAct?.();
            },
          };
          return option.href ? (
            <a key={option.title} href={option.href} {...shared}>
              {option.title}
            </a>
          ) : (
            <button key={option.title} type="button" {...shared}>
              {option.title}
            </button>
          );
        })}
      </div>
    </>
  );
}
