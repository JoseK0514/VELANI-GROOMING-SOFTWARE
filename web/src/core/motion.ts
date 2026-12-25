import type { Memory } from "./memory";
import { shapes } from "./motionShapes";

/**
 * How VELANI Groom moves: the timings every transition shares, and the few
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
  settledPet: 1.7,
  homewardPet: 2.4,
  firstBrush: 2.3,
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

export type Species = "dog" | "cat";

export interface Piece {
  outline: Outline;
  /** The pet's own color, the page showing through, or the orange. */
  ink: "ink" | "paper" | "accent";
  /** A thin line of page around it, so it stands apart from what it lies on. */
  apart?: boolean;
  /** A line and not a filled shape. */
  isLine?: boolean;
  opacity: number;
}

const outline = (text: string): Outline => (text.match(/-?[\d.]+/g) ?? []).map(Number);

const drawn = Object.fromEntries(Object.entries(shapes).map(([name, text]) => [name, outline(text)])) as Record<keyof typeof shapes, Outline>;

const mix = (from: Outline, to: Outline, amount: number): Outline => from.map((value, index) => lerp(value, to[index] ?? value, amount));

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

const piece = (shape: Outline, ink: Piece["ink"] = "ink", more: Partial<Piece> = {}): Piece => ({ outline: shape, ink, opacity: 1, ...more });

/** The share of a radius at which a curve's handles draw a quarter of a circle. */
const round = 0.5523;

/** An open eye is a disc. A closed one is the line of the lid, at rest. */
function eye(x: number, y: number, closed: number): Outline {
  const r = 3.4;
  const k = r * round;
  const open = [x - r, y, x - r, y - k, x - k, y - r, x, y - r, x + k, y - r, x + r, y - k, x + r, y, x + r, y + k, x + k, y + r, x, y + r, x - k, y + r, x - r, y + k, x - r, y];
  if (closed === 0) return open;
  const w = 5.6;
  const lid = [
    -w, 0, -w * 0.6, 2.6, -w * 0.3, 3.2, 0, 3.2, w * 0.3, 3.2, w * 0.6, 2.6, w, 0,
    w * 0.85, 4.4, w * 0.45, 6, 0, 6, -w * 0.45, 6, -w * 0.85, 4.4, -w, 0,
  ].map((value, index) => value + (index % 2 === 0 ? x + 2 : y + 1.5));
  return mix(open, lid, closed);
}

// MARK: The pets

/** Where the head joins the neck, in the head's own drawing. */
const neck = { pivotX: 54, pivotY: 70 };

function head(species: Species, at: { x: number; y: number; degrees: number }, closed: number, earDegrees: number): Piece[] {
  const isCat = species === "cat";
  const placement = { ...neck, ...at, scale: isCat ? 0.6 : 0.62 };
  const ear = place(isCat ? drawn.catEar : drawn.ear, { pivotX: 52, pivotY: 32, x: 52, y: 32, degrees: earDegrees });
  return [
    piece(place(isCat ? drawn.catHead : drawn.dogHead, placement)),
    piece(place(ear, placement), "ink", { apart: true }),
    piece(place(isCat ? eye(81, 44, closed) : eye(77, 40, closed), placement), "paper"),
  ];
}

/** Every moment's drawing area: left, top, width and height in its own units. */
export const boxes = {
  petHead: { dog: [28, 8, 84, 84], cat: [25, 4, 84, 84] },
  pawCheck: [0, 0, 24, 24],
  settledPet: [-18, 4, 164, 90],
  homewardPet: [-4, 0, 400, 106],
  firstBrush: [12, 8, 100, 112],
} as const;

/** A dog's or a cat's head, still. For the place of one pet that has no photo. */
export function petHead(species: Species): Piece[] {
  const isCat = species === "cat";
  return [
    piece(isCat ? drawn.catHead : drawn.dogHead),
    piece(isCat ? drawn.catEar : drawn.ear, "ink", { apart: true }),
    piece(isCat ? eye(81, 44, 0) : eye(77, 40, 0), "paper"),
  ];
}

/** The day is empty: a pet that was watching the door puts its chin on its paws. */
export function settledPet(time: number, species: Species = "dog"): Piece[] {
  const isCat = species === "cat";
  const down = span(time, 0.35, 1.05);
  const tail = span(time, 0.5, 1.15);
  const closed = span(time, 1, 1.25);
  // The last tenth of the way down is one breath out, after the eyes have closed.
  const breath = span(time, 1.2, 1.7);
  return [
    piece(isCat ? mix(drawn.catTail, drawn.catTailResting, tail) : mix(drawn.dogTail, drawn.dogTailResting, tail)),
    piece(mix(drawn.lyingBody, drawn.restingBody, down * 0.9 + breath * 0.1)),
    piece(drawn.haunch, "paper", { isLine: true }),
    piece(drawn.hindPaw, "ink", { apart: true }),
    piece(mix(drawn.lyingBandana, drawn.restingBandana, down), "accent", { apart: true }),
    ...head(species, { x: lerp(87, 97, down), y: lerp(43, isCat ? 73 : 69, down), degrees: lerp(-4, 7, down) }, closed, lerp(0, -3, down)),
    piece(drawn.frontPaw, "ink", { apart: true }),
  ];
}

/** How far the body travels while a paw goes round once. A paw on the floor stays where it is. */
const stride = 76;
const speed = 230;

/** How far a pet has walked: it stands for a moment, gets going, then keeps its pace. */
export function walked(time: number): number {
  const going = Math.max(0, time - 0.45);
  const gettingUp = 0.35;
  return going < gettingUp ? (speed * going * going) / (2 * gettingUp) : speed * (going - gettingUp / 2);
}

function legOutline(hipX: number, hipY: number, footX: number, footY: number, kneeX: number, width: number): Outline {
  const f = 4;
  const kneeY = (hipY + footY) / 2 + 2;
  return [
    hipX - width, hipY,
    hipX - width, hipY + 12, kneeX - f - 1.5, kneeY, footX - f, footY - 3,
    footX - f, footY - 1, footX - f, footY, footX - f + 1.5, footY,
    footX, footY, footX + f + 1, footY, footX + f + 3, footY,
    footX + f + 6, footY, footX + f + 4, footY - 6, footX + f + 0.5, footY - 9,
    kneeX + f + 1.5, kneeY, hipX + width, hipY + 12, hipX + width, hipY,
    hipX + width * 0.5, hipY - 2, hipX - width * 0.5, hipY - 2, hipX - width, hipY,
  ];
}

const floor = 104;

function leg(hipX: number, hipY: number, turn: number, isFront: boolean, walking: number): Outline {
  const width = isFront ? 8 : 10;
  const stillX = hipX + (isFront ? 1 : -2);
  const still = legOutline(hipX, hipY, stillX, floor, (hipX + stillX) / 2 + (isFront ? 1 : -4), width);
  if (walking === 0) return still;
  const lift = Math.max(0, Math.sin(turn));
  const footX = hipX + (stride / 4) * Math.cos(turn);
  const kneeX = (hipX + footX) / 2 + (isFront ? 3 + lift * 5 : -5 - lift * 3);
  return mix(still, legOutline(hipX, hipY, footX, floor - lift * 8, kneeX, width), walking);
}

/** The last pet of the day walks out. Nothing is left when it has gone. */
export function homewardPet(time: number, species: Species = "dog"): Piece[] {
  const isCat = species === "cat";
  const distance = walked(time);
  const walking = clamp(distance / 20);
  const turn = (distance / stride) * 2 * Math.PI;
  const step = Math.abs(Math.sin(turn)) * walking;
  const rise = -1.6 * step;
  const shift = (shape: Outline, y = 0) => place(shape, { pivotX: 0, pivotY: 0, x: distance, y });
  const tail = place(isCat ? drawn.standingCatTail : drawn.standingDogTail, { pivotX: 30, pivotY: 54, x: 30, y: 54, degrees: Math.sin(turn) * 5 * walking });
  // Past the edge of the drawing there is nothing left to draw.
  const opacity = time >= lengths.homewardPet ? 0 : 1;
  return [
    piece(shift(leg(96, 62, turn, true, walking))),
    piece(shift(leg(36, 62, turn + Math.PI, false, walking))),
    piece(shift(tail, rise)),
    piece(shift(leg(29, 60, turn, false, walking))),
    piece(shift(leg(100, 60, turn + Math.PI, true, walking))),
    piece(shift(drawn.standingBody, rise)),
    piece(shift(drawn.standingBandana, rise), "accent", { apart: true }),
    ...head(species, { x: 95 + distance, y: 37 + rise * 0.7, degrees: -3 + Math.sin(2 * turn) * 1.2 * walking }, 0, -5 * step),
  ].map((one) => ({ ...one, opacity }));
}

/** Every point lies down when the comb reaches it. The comb goes from the beard back, with the coat. */
function combed(rough: Outline, smooth: Outline, time: number): Outline {
  const lying: Outline = [];
  for (let index = 0; index < rough.length; index += 2) {
    const x = smooth[index] ?? 0;
    const y = smooth[index + 1] ?? 0;
    const reached = 0.35 + clamp((108 - x) / 88) * 0.75;
    const amount = ease(curves.arrive, (time - reached) / 0.3);
    lying.push(lerp(rough[index] ?? x, x, amount), lerp(rough[index + 1] ?? y, y, amount));
  }
  return lying;
}

/** The first sign-in: a scruffy dog is combed smooth and gets its bandana. */
export function firstBrush(time: number): Piece[] {
  const tied = span(time, 1.45, 1.8, curves.arrive);
  const chin = -4 * span(time, 1.75, 2.15);
  const blink = Math.max(0, 1 - Math.abs(time - 2) / 0.09);
  const sit = (shape: Outline) => place(shape, { pivotX: 55, pivotY: 125, x: 55, y: 125, degrees: chin });
  return [
    piece(sit(combed(drawn.bustRough, drawn.bust, time))),
    piece(sit(mix(drawn.bandanaFolded, drawn.bandana, tied)), "accent", { apart: true, opacity: span(time, 1.45, 1.55, curves.arrive) }),
    piece(sit(combed(drawn.earRough, drawn.ear, time)), "ink", { apart: true }),
    piece(sit(eye(77, 40, blink)), "paper"),
  ];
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

/** The server confirmed it: the paw that was working closes into a check. */
export function pawCheck(time: number): Piece[] {
  // The loader's parts are lit to different degrees. They all come up to full in the first tenth of a second.
  const opacity = lerp(0.6, 1, span(time, 0, 0.1));
  const pad = span(time, 0, 0.26);
  return [
    ...toes.map((toe, index) => {
      const delay = toeDelays[index] ?? 0;
      const end = strokes[index] ?? toe;
      const amount = span(time, delay, delay + 0.26);
      return piece(
        toeOutline({
          x: lerp(toe.x, end.x, amount),
          y: lerp(toe.y, end.y, amount),
          degrees: lerp(toe.degrees, end.degrees, amount),
          half: lerp(toe.half, end.half, amount),
          rx: lerp(toe.rx, end.rx, amount),
          ry: lerp(toe.ry, end.ry, amount),
        }),
        "ink",
        { opacity },
      );
    }),
    piece(place(drawn.pad, { pivotX: 12, pivotY: 15.7, x: lerp(12, 9.5, pad), y: lerp(15.7, 17, pad), scale: lerp(1, 0.2, pad) }), "ink", { opacity }),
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
 * - firstBrush: once for each person. `whose` is the person.
 * - settledPet: once a day for each person in each salon. `whose` is the person
 *   and the salon, `when` the salon's date.
 * - homewardPet: once a day for each location. `whose` is the location, `when`
 *   the salon's date.
 */
export type Rare = "firstBrush" | "settledPet" | "homewardPet";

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
