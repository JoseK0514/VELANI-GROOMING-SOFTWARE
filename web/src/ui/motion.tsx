"use client";

import { type ReactNode, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import { flushSync } from "react-dom";
import * as motion from "@/core/motion";
import type { Memory } from "@/core/memory";
import type { Piece, Rare, Species } from "@/core/motion";
import { Paw } from "./parts";

/**
 * The moments of the app that have a drawing in them. Each one plays once,
 * stops, and then costs nothing. Under Reduce Motion it shows its last frame
 * from the start. The drawings are decoration: put words beside them.
 */

const lessMotion = "(prefers-reduced-motion: reduce)";

function useLessMotion(): boolean {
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
interface Playing {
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
function run(element: Element, seconds: number, draw: (time: number) => void, ended?: () => void): () => void {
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

/** The narrowest line of page between two parts, in points, so it holds at small sizes. */
const gap = (perUnit: number) => Math.max(2.6, 1.4 / perUnit);

function Drawing({
  box,
  width,
  seconds,
  frame,
  play = true,
  at,
  className = "",
}: Playing & {
  box: readonly [number, number, number, number];
  width: number;
  seconds: number;
  frame: (time: number) => Piece[];
  className?: string;
}) {
  const less = useLessMotion();
  const [isOver, setIsOver] = useState(false);
  const svg = useRef<SVGSVGElement>(null);
  const plays = at === undefined && play && !less && !isOver;
  const latest = useRef(frame);
  useEffect(() => {
    latest.current = frame;
  }, [frame]);

  useEffect(() => {
    const element = svg.current;
    if (!plays || !element) return;
    const groups = Array.from(element.children);
    const draw = (time: number) => {
      latest.current(time).forEach((piece, index) => {
        const group = groups[index];
        group?.setAttribute("opacity", String(piece.opacity));
        const data = motion.pathData(piece.outline, !piece.isLine);
        for (const path of group?.children ?? []) path.setAttribute("d", data);
      });
    };
    return run(element, seconds, draw, () => setIsOver(true));
  }, [plays, seconds]);

  const line = gap(width / box[2]);
  const fades = at === undefined && play && less;
  return (
    <svg
      ref={svg}
      className={`motion-drawing ${fades ? "motion-fades" : ""} ${className}`}
      width={width}
      height={(width * box[3]) / box[2]}
      viewBox={box.join(" ")}
      aria-hidden="true"
      focusable="false"
    >
      {frame(at ?? (plays ? 0 : seconds)).map((piece, index) => {
        const data = motion.pathData(piece.outline, !piece.isLine);
        return (
          <g key={index} opacity={piece.opacity}>
            {piece.apart ? <path className="motion-apart" d={data} strokeWidth={line * 2} /> : null}
            {piece.isLine ? <path className="motion-line" d={data} strokeWidth={line} /> : <path className={`motion-${piece.ink}`} d={data} />}
          </g>
        );
      })}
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

/** One pet's head, still. For the place of a pet that has no photo. */
export function PetHead({ species = "dog", width = 40 }: { species?: Species; width?: number }) {
  return <Drawing box={motion.boxes.petHead[species]} width={width} seconds={0} frame={() => motion.petHead(species)} play={false} />;
}

/** The day is empty: the pet lies down and closes its eyes. */
export function SettledPet({ species = "dog", width = 164, ...playing }: Playing & { species?: Species; width?: number }) {
  return <Drawing key={species} box={motion.boxes.settledPet} width={width} seconds={motion.lengths.settledPet} frame={(time) => motion.settledPet(time, species)} {...playing} />;
}

/** The last pet of the day walks out to the right. The space it crossed stays, empty. */
export function HomewardPet({ species = "dog", width = 150, ...playing }: Playing & { species?: Species; width?: number }) {
  return (
    <Drawing key={species} className="motion-homeward" box={motion.boxes.homewardPet} width={width} seconds={motion.lengths.homewardPet} frame={(time) => motion.homewardPet(time, species)} {...playing} />
  );
}

/** The first sign-in: a scruffy dog is combed smooth and gets its bandana. */
export function FirstBrush({ width = 112, ...playing }: Playing & { width?: number }) {
  return <Drawing box={motion.boxes.firstBrush} width={width} seconds={motion.lengths.firstBrush} frame={motion.firstBrush} {...playing} />;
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
  return <Drawing className="paw motion-check" box={motion.boxes.pawCheck} width={22} seconds={motion.lengths.pawCheck} frame={motion.pawCheck} play={play ?? hasWorked} at={at} />;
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
    if (event.isTrusted) press(event);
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
