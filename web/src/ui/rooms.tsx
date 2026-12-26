"use client";

import { Children, isValidElement, type ReactElement, type ReactNode, type RefObject, useLayoutEffect, useRef, useState } from "react";
import { timings } from "@/core/motion";

/**
 * Parts of a form that come and go. What stands under them slides with the
 * room they take, and never jumps. The look is in setup.css.
 */

interface Room {
  key: string;
  child: ReactElement;
  way: "stays" | "opens" | "closes";
}

const inside = (children: ReactNode) => Children.toArray(children).filter(isValidElement);

/** The rooms of now, with the ones that left still in their place until they have closed. */
function together(before: Room[], children: ReactNode): Room[] {
  const known = new Map(before.map((room) => [room.key, room]));
  const rooms = inside(children).map((child): Room => {
    const key = String(child.key);
    const room = known.get(key);
    return { key, child, way: room && room.way !== "closes" ? room.way : "opens" };
  });
  before.forEach((room, index) => {
    if (rooms.some((one) => one.key === room.key)) return;
    const above = before[index - 1]?.key;
    rooms.splice(rooms.findIndex((one) => one.key === above) + 1, 0, { ...room, way: "closes" });
  });
  return rooms;
}

/**
 * Opens a room for each child that comes and closes it when the child goes.
 * What is there from the start does not move. Every child needs a key, and in
 * a list `as` is "li".
 */
export function Rooms({ as: Tag = "div", quick = false, children }: { as?: "div" | "li"; /** For a line of words. */ quick?: boolean; children: ReactNode }) {
  const [held, setHeld] = useState(() => ({ children, rooms: inside(children).map((child): Room => ({ key: String(child.key), child, way: "stays" })) }));
  if (held.children !== children) setHeld({ children, rooms: together(held.rooms, children) });
  const closed = (key: string) => setHeld((now) => ({ ...now, rooms: now.rooms.filter((room) => room.key !== key || room.way !== "closes") }));
  return held.rooms.map(({ key, child, way }) => (
    <Tag
      key={key}
      className={`room ${way}${quick ? " quick" : ""}`}
      inert={way === "closes"}
      onAnimationEnd={(event) => {
        if (way === "closes" && event.target === event.currentTarget) closed(key);
      }}
    >
      <div>{child}</div>
    </Tag>
  ));
}

/** For a part whose content changes in place: when `what` changes, its height goes to the new one in the time of a row. */
export function useRoom<T extends HTMLElement>(what: string): RefObject<T | null> {
  const part = useRef<T>(null);
  const height = useRef<number>(undefined);
  useLayoutEffect(() => {
    const element = part.current;
    if (!element) return;
    // It also sees the height on its way, so a change in the middle goes on from there.
    const watch = new ResizeObserver(() => {
      height.current = element.offsetHeight;
    });
    watch.observe(element);
    return () => watch.disconnect();
  }, []);
  useLayoutEffect(() => {
    const element = part.current;
    const before = height.current;
    if (!element || before === undefined) return;
    for (const one of element.getAnimations()) if (one.id === "room") one.cancel();
    const after = element.offsetHeight;
    if (Math.abs(after - before) < 1 || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const { seconds, curve } = timings.row;
    element.animate(
      [
        { height: `${before}px`, overflow: "clip" },
        { height: `${after}px`, overflow: "clip" },
      ],
      { id: "room", duration: seconds * 1000, easing: `cubic-bezier(${curve.join(", ")})` },
    );
  }, [what]);
  return part;
}

/**
 * A part of a form with what is missing or wrong under it. While a person
 * types in it nothing below moves: new words wait until they leave the field,
 * and words that no longer apply leave their room empty.
 */
export function Noted({ note, tone = "bad", children }: { note: string | undefined; tone?: "bad" | "warning" | "quiet"; children: ReactNode }) {
  const [isTyping, setTyping] = useState(false);
  const [held, setHeld] = useState({ note, tone });
  if ((held.note !== note || held.tone !== tone) && (!isTyping || (held.note !== undefined && note !== undefined))) setHeld({ note, tone });
  return (
    <div className="group noted" onInput={() => setTyping(true)} onBlur={() => setTyping(false)}>
      {children}
      <Rooms quick>
        {held.note === undefined ? null : (
          <p key="note" className={`field-note ${held.tone}${note === undefined ? " over" : ""}`} role={held.tone === "bad" ? "alert" : undefined}>
            {held.note}
          </p>
        )}
      </Rooms>
    </div>
  );
}

/** Brings the first thing that is missing into view, once it is drawn. */
export function showMissing(within: ParentNode | null = document): void {
  // Trying to save ends the typing, also where the press on the button leaves the field focused.
  const field = document.activeElement;
  if (field instanceof HTMLInputElement || field instanceof HTMLTextAreaElement) {
    field.blur();
    field.focus({ preventScroll: true });
  }
  const isCalm = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  requestAnimationFrame(() => within?.querySelector(".field-note.bad")?.scrollIntoView({ block: "center", behavior: isCalm ? "auto" : "smooth" }));
}
