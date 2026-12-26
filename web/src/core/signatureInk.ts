export type Point = { x: number; y: number };
export type Size = { width: number; height: number };

/** How far one line has to reach, in points, to be meant as a signature. An X or an initial does; a tap or a hand that rests does not. */
export const shortestLine = 24;

/** How thick the ink is, in points. All of it stays on the pad, so a line that ends at the edge is not cut along its side. */
export const thickness = 2.5;
const edge = thickness / 2;

/** What stands on the pad: nothing, marks too small to be a signature, or a signature. */
export type PadMark = "empty" | "tooSmall" | "signed";

/** Where the pad looks at the drawing: the corner it starts at, and how large it draws it. */
export interface View {
  x: number;
  y: number;
  scale: number;
}

type Box = { left: number; top: number; right: number; bottom: number };

/** The line one hand is drawing now. */
interface Writing {
  /** The lines from here on are its own. A hand that leaves the pad and comes back starts another. */
  first: number;
  last: Point;
  view: View;
  box: Box;
}

/**
 * The ink of one signature.
 *
 * What is drawn, what is measured and what is saved are the same lines. A
 * finger that leaves the pad leaves no ink outside it, and a pad that changes
 * its size shows the whole drawing.
 */
export class SignatureInk {
  lines: Point[][] = [];
  private isSigned = false;
  private writing: Writing | undefined;

  /** What the lines that were finished add up to. */
  get mark(): PadMark {
    if (this.isSigned) return "signed";
    return (this.writing?.first ?? this.lines.length) === 0 ? "empty" : "tooSmall";
  }

  get isWriting(): boolean {
    return this.writing !== undefined;
  }

  start(at: Point, pad: Size): void {
    if (this.writing) return;
    const view = this.view(pad);
    const corner = placed({ x: edge, y: edge }, view);
    const end = placed({ x: pad.width - edge, y: pad.height - edge }, view);
    const box = { left: corner.x, top: corner.y, right: end.x, bottom: end.y };
    const from = placed(at, view);
    // A press on the very edge belongs to the pad.
    const point = { x: Math.min(Math.max(from.x, box.left), box.right), y: Math.min(Math.max(from.y, box.top), box.bottom) };
    this.writing = { first: this.lines.length, last: point, view, box };
    this.lines.push([point]);
  }

  move(to: Point): void {
    const { writing } = this;
    if (!writing) return;
    const from = writing.last;
    writing.last = placed(to, writing.view);
    if (writing.last.x === from.x && writing.last.y === from.y) return;
    const part = inside(from, writing.last, writing.box);
    if (!part) return;
    const [enters, leaves] = part;
    if (enters.x === from.x && enters.y === from.y) this.lines.at(-1)!.push(leaves);
    else this.lines.push([enters, leaves]);
  }

  /** The hand was lifted. One line of it that reaches far enough is a signature, and short ones do not add up. */
  end(): void {
    const { writing } = this;
    if (!writing) return;
    this.writing = undefined;
    if (this.lines.slice(writing.first).some((line) => reach(line) * writing.view.scale >= shortestLine - 0.001)) this.isSigned = true;
  }

  /** The system took the finger away, so what it drew does not count. */
  cancel(): void {
    if (this.writing) this.lines.length = this.writing.first;
    this.writing = undefined;
  }

  /**
   * How a pad of this size shows the drawing: as it was drawn when that fits.
   * On a smaller pad it moves over first, and is drawn smaller only when it is
   * larger than the pad itself.
   */
  view(pad: Size): View {
    const points = this.lines.flat();
    if (points.length === 0) return { x: 0, y: 0, scale: 1 };
    const { left, top, right, bottom } = bounds(points);
    const scale = Math.min(1, (pad.width - thickness) / Math.max(right - left, 1), (pad.height - thickness) / Math.max(bottom - top, 1));
    if (!(scale > 0)) return { x: 0, y: 0, scale: 1 };
    return { x: Math.max(0, right - (pad.width - edge) / scale), y: Math.max(0, bottom - (pad.height - edge) / scale), scale };
  }
}

/** The points of the ink itself: a smooth line that starts and ends where the hand did. A single press is a dot. */
export function smooth(line: readonly Point[]): Point[] {
  const steps = 8;
  const [first] = line;
  if (!first) return [];
  const ink = [first];
  for (let index = 1; index < line.length; index += 1) {
    const [start, bend, next] = [ink.at(-1)!, line[index - 1]!, line[index]!];
    const end = { x: (bend.x + next.x) / 2, y: (bend.y + next.y) / 2 };
    for (let step = 1; step <= steps; step += 1) {
      const t = step / steps;
      const at = (from: number, over: number, to: number) => (1 - t) ** 2 * from + 2 * (1 - t) * t * over + t ** 2 * to;
      ink.push({ x: at(start.x, bend.x, end.x), y: at(start.y, bend.y, end.y) });
    }
  }
  if (line.length > 1) ink.push(line.at(-1)!);
  return ink;
}

/** How far apart the ends of the space the ink covers are. A trembling finger draws a long line in one place, and that stays small. */
function reach(line: readonly Point[]): number {
  const { left, top, right, bottom } = bounds(smooth(line));
  return Math.hypot(right - left, bottom - top);
}

function bounds(points: readonly Point[]): Box {
  const box = { left: Infinity, top: Infinity, right: -Infinity, bottom: -Infinity };
  for (const { x, y } of points) {
    box.left = Math.min(box.left, x);
    box.top = Math.min(box.top, y);
    box.right = Math.max(box.right, x);
    box.bottom = Math.max(box.bottom, y);
  }
  return box;
}

const placed = (point: Point, view: View): Point => ({ x: view.x + point.x / view.scale, y: view.y + point.y / view.scale });

/** The part of a straight step that lies on the pad, from where it enters to where it leaves. */
function inside(from: Point, to: Point, box: Box): [Point, Point] | undefined {
  const [dx, dy] = [to.x - from.x, to.y - from.y];
  let [start, end] = [0, 1];
  for (const [step, room] of [
    [-dx, from.x - box.left],
    [dx, box.right - from.x],
    [-dy, from.y - box.top],
    [dy, box.bottom - from.y],
  ] as const) {
    if (step === 0) {
      if (room < 0) return undefined;
    } else if (step < 0) start = Math.max(start, room / step);
    else end = Math.min(end, room / step);
  }
  if (start > end) return undefined;
  const at = (share: number): Point => (share === 0 ? from : share === 1 ? to : { x: from.x + dx * share, y: from.y + dy * share });
  return [at(start), at(end)];
}
