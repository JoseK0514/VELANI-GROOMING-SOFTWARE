import type { Memory } from "./memory";
import { shapes } from "./motionShapes";

/**
 * How PomBop moves: the timings every transition shares, and the few
 * moments with a drawing in them. There is no React here. A moment is a
 * function from seconds to outlines, so the tests can look at any instant of
 * it, and the iPhone app holds the same functions in Swift.
 *
 * Decision record: docs/decisions/0014-motion.md.
 */

// MARK: Curves and timings

export type Curve = readonly [x1: number, y1: number, x2: number, y2: number];

export const curves = {
  /** Fast at first, then lies down. For anything that comes in. */
  arrive: [0.2, 0.8, 0.2, 1],
  /** Starts and stops gently. For what a person follows from one place to another. */
  glide: [0.45, 0.05, 0.25, 1],
  /** Gets out of the way. For anything that goes. */
  leave: [0.4, 0, 1, 1],
} as const satisfies Record<string, Curve>;

export interface Timing {
  readonly seconds: number;
  readonly curve: Curve;
}

/** One entry for each kind of transition. motion.css holds the same values as custom properties. */
export const timings = {
  /** A finger or a pointer goes down on something. */
  press: { seconds: 0.12, curve: curves.arrive },
  /** A button's label gives way to the work it started, and the other way round. */
  swap: { seconds: 0.18, curve: curves.glide },
  /** A notice, or a line of content that was being read, appears. */
  noticeIn: { seconds: 0.24, curve: curves.arrive },
  noticeOut: { seconds: 0.16, curve: curves.leave },
  /** A panel that covers the page. The iPhone's own sheets keep the system's timing. */
  sheetIn: { seconds: 0.32, curve: curves.arrive },
  sheetOut: { seconds: 0.2, curve: curves.leave },
  /** A row moves to another group, and the rows around it make room. */
  row: { seconds: 0.36, curve: curves.glide },
  /** What every movement above becomes when the person asked for less motion. */
  fade: { seconds: 0.18, curve: curves.glide },
} as const satisfies Record<string, Timing>;

/** How long a confirmation stays in the place of the button before the next step takes it. */
export const confirmationHold = 1.6;

/** How long each drawn moment lasts, in seconds. */
export const lengths = {
  pawCheck: 0.36,
  combedLine: 0.66,
  veloArrives: 1.2,
  veloLeaves: 2.4,
} as const;

const clamp = (value: number) => Math.min(1, Math.max(0, value));
const lerp = (from: number, to: number, amount: number) => from + (to - from) * amount;

/** Where a cubic curve stands after a share of its time. */
export function ease(curve: Curve, share: number): number {
  const x = clamp(share);
  if (x === 0 || x === 1) return x;
  const [x1, y1, x2, y2] = curve;
  let low = 0;
  let high = 1;
  for (let step = 0; step < 24; step += 1) {
    const middle = (low + high) / 2;
    const at = 3 * (1 - middle) ** 2 * middle * x1 + 3 * (1 - middle) * middle ** 2 * x2 + middle ** 3;
    if (at < x) low = middle;
    else high = middle;
  }
  const t = (low + high) / 2;
  return 3 * (1 - t) ** 2 * t * y1 + 3 * (1 - t) * t ** 2 * y2 + t ** 3;
}

/** How far a part has come at `time` when it moves from `start` to `end`. */
const span = (time: number, start: number, end: number, curve: Curve = curves.glide) => ease(curve, (time - start) / (end - start));

// MARK: Outlines

/** A start point, then three points for each curve: x, y, x, y and so on. */
export type Outline = number[];

export interface Piece {
  outline: Outline;
  opacity: number;
}

const outline = (text: string): Outline => (text.match(/-?[\d.]+/g) ?? []).map(Number);

const pad = outline(shapes.pad);

interface Placement {
  /** The point of the drawing that is put at x, y and turned around. */
  pivotX: number;
  pivotY: number;
  x: number;
  y: number;
  scale?: number;
  degrees?: number;
}

function place(shape: Outline, { pivotX, pivotY, x, y, scale = 1, degrees = 0 }: Placement): Outline {
  const cos = Math.cos((degrees * Math.PI) / 180) * scale;
  const sin = Math.sin((degrees * Math.PI) / 180) * scale;
  const placed: Outline = [];
  for (let index = 0; index < shape.length; index += 2) {
    const dx = (shape[index] ?? 0) - pivotX;
    const dy = (shape[index + 1] ?? 0) - pivotY;
    placed.push(dx * cos - dy * sin + x, dx * sin + dy * cos + y);
  }
  return placed;
}

/** What an SVG path's `d` says for an outline. */
export function pathData(shape: Outline, closed = true): string {
  const text = (value: number) => String(Math.round(value * 100) / 100);
  let data = `M${text(shape[0] ?? 0)} ${text(shape[1] ?? 0)}`;
  for (let index = 2; index < shape.length; index += 6) data += `C${shape.slice(index, index + 6).map(text).join(" ")}`;
  return closed ? `${data}Z` : data;
}

/** The share of a radius at which a curve's handles draw a quarter of a circle. */
const round = 0.5523;

// MARK: Velo

/**
 * Where Velo is at one instant. The official silhouette is moved as a whole and
 * never bent or redrawn, so at rest it is the supplied artwork.
 */
export interface Step {
  /** From where it stands at rest, in Velo's own widths. */
  x: number;
  y: number;
  /** Turned around its feet. */
  degrees: number;
  opacity: number;
}

/** One hop for each step of a trot. `share` is 0 when it stands. */
function trot(x: number, distance: number, share: number, opacity: number): Step {
  const hops = (distance / 0.45) * Math.PI;
  return { x, y: -0.05 * Math.abs(Math.sin(hops)) * share, degrees: 2.5 * Math.sin(hops) * share, opacity };
}

/** Velo trots in from the left, slows down and stands. */
export function veloArrives(time: number): Step {
  const slowing = 0.45;
  const from = 1.25;
  const speed = from / (lengths.veloArrives - slowing / 2);
  const rest = Math.max(0, lengths.veloArrives - time);
  const left = rest > slowing ? from - speed * time : (speed * rest * rest) / (2 * slowing);
  return trot(0 - left, left, clamp(left / 0.3), span(time, 0, 0.25));
}

/** Velo stands for a moment, gets going and trots out to the right. Nothing is left when it has gone. */
export function veloLeaves(time: number): Step {
  const going = Math.max(0, time - 0.35);
  const gettingUp = 0.35;
  const speed = 1.6;
  const distance = going < gettingUp ? (speed * going * going) / (2 * gettingUp) : speed * (going - gettingUp / 2);
  // Past the edge of its place there is nothing left to see.
  return trot(distance, distance, clamp(distance / 0.3), time >= lengths.veloLeaves ? 0 : 1);
}

// MARK: The paw and the check

interface Toe {
  x: number;
  y: number;
  /** Which way its long side points, from straight up. */
  degrees: number;
  /** Half the length of its straight part. A toe has none, a stroke is mostly that. */
  half: number;
  rx: number;
  ry: number;
}

/** The loader's four toes, from left to right. */
const toes: Toe[] = [
  { x: 5.4, y: 11, degrees: 0, half: 0, rx: 1.9, ry: 2.3 },
  { x: 9.5, y: 6.2, degrees: 0, half: 0, rx: 2, ry: 2.5 },
  { x: 14.5, y: 6.2, degrees: 0, half: 0, rx: 2, ry: 2.5 },
  { x: 18.6, y: 11, degrees: 0, half: 0, rx: 1.9, ry: 2.3 },
];

const stroke = (fromX: number, fromY: number, toX: number, toY: number): Toe => ({
  x: (fromX + toX) / 2,
  y: (fromY + toY) / 2,
  degrees: (Math.atan2(toX - fromX, fromY - toY) * 180) / Math.PI,
  half: Math.hypot(toX - fromX, toY - fromY) / 2,
  rx: 1.3,
  ry: 1.3,
});

/** The short arm of the check, then the long one in three parts, on the line of the app's check icon. */
const strokes: Toe[] = [stroke(9.5, 17, 5, 12.5), stroke(9.5, 17, 12.8, 13.7), stroke(12.6, 13.9, 16, 10.5), stroke(15.8, 10.7, 19, 7.5)];
const toeDelays = [0, 0.04, 0.07, 0.1];

function toeOutline({ x, y, degrees, half, rx, ry }: Toe): Outline {
  const angle = (degrees * Math.PI) / 180;
  const along = [Math.sin(angle), -Math.cos(angle)] as const;
  const across = [Math.cos(angle), Math.sin(angle)] as const;
  const at = (end: number, a: number, c: number) => [x + along[0] * (end * half + a * ry) + across[0] * c * rx, y + along[1] * (end * half + a * ry) + across[1] * c * rx];
  const k = round;
  return [
    at(1, 1, 0),
    at(1, 1, -k), at(1, k, -1), at(1, 0, -1),
    at(1, 0, -1), at(-1, 0, -1), at(-1, 0, -1),
    at(-1, -k, -1), at(-1, -1, -k), at(-1, -1, 0),
    at(-1, -1, k), at(-1, -k, 1), at(-1, 0, 1),
    at(-1, 0, 1), at(1, 0, 1), at(1, 0, 1),
    at(1, k, 1), at(1, 1, k), at(1, 1, 0),
  ].flat();
}

/** The drawing area of the paw and the check: left, top, width and height. */
export const pawBox = [0, 0, 24, 24] as const;

/** The server confirmed it: the paw that was working closes into a check. */
export function pawCheck(time: number): Piece[] {
  // The loader's parts are lit to different degrees. They all come up to full in the first tenth of a second.
  const opacity = lerp(0.6, 1, span(time, 0, 0.1));
  const sole = span(time, 0, 0.26);
  return [
    ...toes.map((toe, index) => {
      const delay = toeDelays[index] ?? 0;
      const end = strokes[index] ?? toe;
      const amount = span(time, delay, delay + 0.26);
      return {
        outline: toeOutline({
          x: lerp(toe.x, end.x, amount),
          y: lerp(toe.y, end.y, amount),
          degrees: lerp(toe.degrees, end.degrees, amount),
          half: lerp(toe.half, end.half, amount),
          rx: lerp(toe.rx, end.rx, amount),
          ry: lerp(toe.ry, end.ry, amount),
        }),
        opacity,
      };
    }),
    { outline: place(pad, { pivotX: 12, pivotY: 15.7, x: lerp(12, 9.5, sole), y: lerp(15.7, 17, sole), scale: lerp(1, 0.2, sole) }), opacity },
  ];
}

// MARK: The combed line

/** How tall the line is, in points. */
export const combedLineHeight = 9;
const standing = [62, 78, 54, 84, 66, 50, 74, 58];

/** A pet is ready: the short hairs along the bottom of its row are combed flat, then the line fades. */
export function combedLine(time: number, width: number): { hairs: Outline[]; opacity: number } {
  const count = Math.max(1, Math.round(width / 5));
  const step = width / count;
  const y = 7.5;
  const hairs: Outline[] = [];
  for (let index = 0; index < count; index += 1) {
    const flat = ease(curves.arrive, (time - 0.08 - (0.26 * index) / count) / 0.16);
    const angle = (lerp(standing[index % 8] ?? 60, 0, flat) * Math.PI) / 180;
    const length = lerp(4.6 + ((index * 3) % 4) * 0.55, step, flat);
    const x = index * step;
    const cos = Math.cos(angle) * length;
    const sin = Math.sin(angle) * length;
    hairs.push([x, y, x + cos * 0.4, y - sin * 0.62, x + cos * 0.75, y - sin * 0.95, x + cos + (1 - flat) * 1.6, y - sin]);
  }
  return { hairs, opacity: Math.min(span(time, 0, 0.08), 1 - span(time, 0.5, lengths.combedLine)) };
}

// MARK: Time

/**
 * Counts how long a drawing has played, from the frames the screen really
 * shows. When the screen stalls, such as while the keyboard leaves, the drawing
 * waits with it: nobody misses the start, and nothing jumps.
 */
export class MotionClock {
  /** The longest step between two frames, in seconds. */
  static readonly longestStep = 0.1;
  private last: number | undefined;
  private played = 0;

  /** The seconds played at a frame shown at `now`, also in seconds. */
  read(now: number): number {
    if (this.last !== undefined) this.played += Math.min(MotionClock.longestStep, Math.max(0, now - this.last));
    this.last = now;
    return this.played;
  }
}

// MARK: Rare means rare

/**
 * A moment that plays rarely. `whose` and `when` say how rarely:
 * - welcome: once for each person. `whose` is the person.
 * - emptyDay: once a day for each person in each salon. `whose` is the person
 *   and the salon, `when` the salon's date.
 * - goneHome: once a day for each location. `whose` is the location, `when`
 *   the salon's date.
 */
export type Rare = "welcome" | "emptyDay" | "goneHome";

const rareKey = (moment: Rare, whose: string) => `motion.${moment}.${whose}`;

/** Whether the moment has not played yet. Looking changes nothing, so a page may ask as often as it draws. */
export function isFirstTime(memory: Memory, moment: Rare, whose: string, when = "once"): boolean {
  return memory.read(rareKey(moment, whose)) !== when;
}

/** Call it when the moment is on the screen. */
export function markPlayed(memory: Memory, moment: Rare, whose: string, when = "once"): void {
  memory.write(rareKey(moment, whose), when);
}

/** Asks and marks in one step, for a moment that starts from something that happened. */
export function firstTime(memory: Memory, moment: Rare, whose: string, when = "once"): boolean {
  const isFirst = isFirstTime(memory, moment, whose, when);
  if (isFirst) markPlayed(memory, moment, whose, when);
  return isFirst;
}
