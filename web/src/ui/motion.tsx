"use client";

import { type ReactNode, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import { flushSync } from "react-dom";
import * as motion from "@/core/motion";
import type { Memory } from "@/core/memory";
import type { Rare } from "@/core/motion";
import { Paw } from "./parts";

/**
 * The moments of the app that have a drawing in them. Each one plays once,
 * stops, and then costs nothing. Under Reduce Motion it shows its last frame
 * from the start. The drawings are decoration: put words beside them.
 */

const lessMotion = "(prefers-reduced-motion: reduce)";

export function useLessMotion(): boolean {
  return useSyncExternalStore(
    (changed) => {
      const query = window.matchMedia(lessMotion);
      query.addEventListener("change", changed);
      return () => query.removeEventListener("change", changed);
    },
    () => window.matchMedia(lessMotion).matches,
    () => false,
  );
}

/** What every moment understands. */
export interface Playing {
  /** False shows the last frame, for a moment that has played already. */
  play?: boolean;
  /** Holds one instant, in seconds. For pictures. */
  at?: number;
}

/**
 * Calls `draw` with the seconds since `element` came into view, once for each
 * frame the screen shows, up to `seconds`. If the element leaves the screen
 * the moment is over.
 */
export function run(element: Element, seconds: number, draw: (time: number) => void, ended?: () => void): () => void {
  let frame = 0;
  let clock: motion.MotionClock | undefined;
  const end = () => {
    cancelAnimationFrame(frame);
    watch.disconnect();
    draw(seconds);
    ended?.();
  };
  const next = (now: number) => {
    clock ??= new motion.MotionClock();
    const time = clock.read(now / 1000);
    if (time >= seconds) return end();
    draw(time);
    frame = requestAnimationFrame(next);
  };
  const watch = new IntersectionObserver((entries) => {
    const isSeen = entries.at(-1)?.isIntersecting ?? false;
    if (isSeen && !clock) frame = requestAnimationFrame(next);
    else if (!isSeen && clock) end();
  });
  watch.observe(element);
  return () => {
    cancelAnimationFrame(frame);
    watch.disconnect();
  };
}

/** The paw closing into a check. */
function ClosingPaw({ play = true, at }: Playing) {
  const less = useLessMotion();
  const [isOver, setIsOver] = useState(false);
  const svg = useRef<SVGSVGElement>(null);
  const seconds = motion.lengths.pawCheck;
  const plays = at === undefined && play && !less && !isOver;
  useEffect(() => {
    const element = svg.current;
    if (!plays || !element) return;
    const paths = Array.from(element.children);
    const draw = (time: number) => {
      motion.pawCheck(time).forEach((piece, index) => {
        paths[index]?.setAttribute("opacity", String(piece.opacity));
        paths[index]?.setAttribute("d", motion.pathData(piece.outline));
      });
    };
    return run(element, seconds, draw, () => setIsOver(true));
  }, [plays, seconds]);
  const fades = at === undefined && play && less;
  return (
    <svg ref={svg} className={`paw motion-check${fades ? " motion-fades" : ""}`} viewBox={motion.pawBox.join(" ")} aria-hidden="true" focusable="false">
      {motion.pawCheck(at ?? (plays ? 0 : seconds)).map((piece, index) => (
        <path key={index} d={motion.pathData(piece.outline)} opacity={piece.opacity} />
      ))}
    </svg>
  );
}

interface Once {
  memory: Memory;
  moment: Rare;
  whose: string;
  when?: string;
  /** Gets true the first time, and false whenever the moment has played already. */
  children: (plays: boolean) => ReactNode;
}

/**
 * Draws a rare moment and remembers that it was shown. The answer is there
 * from the first draw and holds while the page stays open, so nothing moves.
 */
export function PlayedOnce(once: Once) {
  return <PlayedOnceFor key={`${once.whose} ${once.when}`} {...once} />;
}

function PlayedOnceFor({ memory, moment, whose, when, children }: Once) {
  const [plays] = useState(() => motion.isFirstTime(memory, moment, whose, when));
  useEffect(() => {
    motion.markPlayed(memory, moment, whose, when);
  }, [memory, moment, whose, when]);
  return children(plays);
}

/**
 * The paw that works until the server answers, then closes into a check.
 * Give it `done` only once the server has confirmed. A check that was there
 * from the start does not play; `play` says otherwise where the paw was shown
 * by another part.
 */
export function PawCheck({ done, play, at }: Playing & { done: boolean }) {
  const [hasWorked, setHasWorked] = useState(!done);
  if (!done && !hasWorked) setHasWorked(true);
  if (!done) return <Paw />;
  return <ClosingPaw play={play ?? hasWorked} at={at} />;
}

/**
 * What is being saved and then what was saved, in the place of the button that
 * started it. The paw stays where it is while the words change beside it.
 * What was saved reads the same everywhere: a green check, the first sentence
 * in bold, and any `detail` after it in the quieter color.
 */
export function SavingLine({ working, done, detail, isDone, at }: { working: string; done: string; detail?: string; isDone: boolean; at?: number }) {
  return (
    <div className={`working motion-saving${isDone ? " done" : ""}`}>
      <span className="hidden-words" role="status">
        {isDone ? [done, detail].filter(Boolean).join(" ") : working}
      </span>
      <PawCheck done={isDone} at={at} />
      {/* Both take up room, so the line is as wide as the longer one from the start. */}
      <span className="motion-words" aria-hidden="true">
        <span>{working}</span>
        <span>
          <strong>{done}</strong>
          {detail ? ` ${detail}` : null}
        </span>
      </span>
    </div>
  );
}

/**
 * Short hairs along the bottom of a row are combed flat from left to right,
 * then fade. It waits until the row has arrived in its new group. Put it
 * inside a row with the class `motion-row`, and only for a pet that became
 * ready while the person was looking.
 */
export function CombedLine({ play = true, at }: Playing) {
  const less = useLessMotion();
  const svg = useRef<SVGSVGElement>(null);
  useLayoutEffect(() => {
    const element = svg.current;
    const path = element?.firstElementChild;
    if (!element || !path) return;
    const width = element.getBoundingClientRect().width;
    const draw = (time: number) => {
      const { hairs, opacity } = motion.combedLine(time, width);
      path.setAttribute("opacity", String(opacity));
      path.setAttribute("d", opacity === 0 ? "" : hairs.map((hair) => motion.pathData(hair, false)).join(""));
    };
    if (at !== undefined) return draw(at);
    const wait = motion.timings.row.seconds;
    if (play && !less) return run(element, wait + motion.lengths.combedLine, (time) => (time < wait ? undefined : draw(time - wait)));
  }, [play, at, less]);
  return (
    <svg ref={svg} className="motion-combed" height={motion.combedLineHeight} aria-hidden="true" focusable="false">
      <path />
    </svg>
  );
}

/** Fades and lifts what is inside when it appears: a notice, a confirmation, a line that was being read. */
export function Arriving({ children }: { children: ReactNode }) {
  return <div className="motion-arriving">{children}</div>;
}

const identifier = (name = "") => name.replace(/[^\w-]/g, "_");

/** Where the latest press began. It can begin before the rows move. */
let pressedAt: { x: number; y: number } | undefined;
if (typeof document !== "undefined") {
  document.addEventListener("pointerdown", ({ clientX, clientY }) => (pressedAt = { x: clientX, y: clientY }), { capture: true, passive: true });
}

/**
 * Makes a change that moves rows, and shows where each one went. Every row
 * carries `data-moves` with the pet's own name for it, such as the visit's
 * number. Every group's title and card carry `data-makes-room` with the
 * group's name. What lies over the list, such as the bar with the places of the
 * app, carries `data-stays`. A browser without view transitions makes the
 * change at once.
 */
export function moveRows(change: () => void): void {
  // Behind an open dialog nobody sees it, so it waits until the dialog has gone.
  if (document.querySelector("dialog[open], dialog.parting")) {
    window.setTimeout(() => moveRows(change), 60);
    return;
  }
  if (!document.startViewTransition || document.visibilityState !== "visible") {
    change();
    return;
  }
  const root = document.documentElement;
  const named = new Set<HTMLElement>();
  const cameFrom = new Map<string, string | undefined>();
  const rows = new Map<string, { row: HTMLElement; from: DOMRect; to: DOMRect }>();
  const name = () => {
    // With less motion nothing travels: the page fades from one state to the other.
    if (window.matchMedia(lessMotion).matches) return;
    for (const element of document.querySelectorAll<HTMLElement>("[data-makes-room]")) {
      element.style.viewTransitionName = `room-${identifier(element.dataset.makesRoom)}-${element.tagName.toLowerCase()}`;
      named.add(element);
    }
    for (const element of document.querySelectorAll<HTMLElement>("[data-stays]")) {
      element.style.viewTransitionName = `stays-${identifier(element.dataset.stays)}`;
      element.style.setProperty("view-transition-class", "over");
      named.add(element);
    }
    for (const element of document.querySelectorAll<HTMLElement>("[data-moves]")) {
      const row = identifier(element.dataset.moves);
      const group = element.closest<HTMLElement>("[data-makes-room]")?.dataset.makesRoom;
      element.style.viewTransitionName = `row-${row}`;
      // The row that changes group passes over the ones that make room for it.
      element.style.setProperty("view-transition-class", cameFrom.has(row) && cameFrom.get(row) !== group ? "travels" : "stays");
      cameFrom.set(row, group);
      const to = element.getBoundingClientRect();
      rows.set(row, { row: element, from: rows.get(row)?.from ?? to, to });
      named.add(element);
    }
  };
  name();
  root.classList.add("motion-moving");
  const transition = document.startViewTransition(() => {
    flushSync(change);
    name();
  });
  let began = 0;
  transition.ready.then(
    () => {
      began = performance.now();
    },
    () => {},
  );
  // The browser sends no press to what it shows moving, so the press goes to what the person sees there.
  const press = (event: MouseEvent) => {
    if (began === 0) return;
    const { seconds, curve } = motion.timings.row;
    const way = motion.ease(curve, Math.min(1, (performance.now() - began) / 1000 / seconds));
    const between = (from: number, to: number) => from + (to - from) * way;
    const isAt = (from: DOMRect, to: DOMRect) =>
      event.clientX >= between(from.left, to.left) &&
      event.clientX <= between(from.right, to.right) &&
      event.clientY >= between(from.top, to.top) &&
      event.clientY <= between(from.bottom, to.bottom);
    const over = [...named].filter((element) => element.dataset.stays !== undefined);
    const button =
      over.flatMap((element) => [...element.querySelectorAll<HTMLElement>("button, a")]).find((one) => isAt(one.getBoundingClientRect(), one.getBoundingClientRect())) ??
      [...rows.values()].find(({ from, to }) => isAt(from, to))?.row.querySelector<HTMLElement>("button, a");
    if (!button) return;
    event.stopPropagation();
    event.preventDefault();
    transition.skipTransition();
    button.click();
  };
  const listen = (event: MouseEvent) => {
    // A press that began elsewhere was dragged here, and it opens nothing.
    const wasDragged = pressedAt && Math.hypot(event.clientX - pressedAt.x, event.clientY - pressedAt.y) > 10;
    if (event.isTrusted && !wasDragged) press(event);
  };
  document.addEventListener("click", listen, true);
  const tidy = () => {
    document.removeEventListener("click", listen, true);
    for (const element of named) {
      element.style.viewTransitionName = "";
      element.style.removeProperty("view-transition-class");
    }
    root.classList.remove("motion-moving");
  };
  transition.finished.then(tidy, tidy);
}
