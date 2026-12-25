import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { PlainMemory } from "@/core/memory";
import * as motion from "@/core/motion";
import type { Piece, Step } from "@/core/motion";
import { shapes } from "@/core/motionShapes";

const root = new URL("..", import.meta.url).pathname;

/** The sum of every coordinate of each part, at one instant. The iPhone's MotionTests hold the same table. */
const instants: [name: string, time: number, parts: number[]][] = [
  ["pawCheck", 0, [309.3, 295.8, 390.8, 560.1, 551.7]],
  ["pawCheck", 0.1, [361.56, 329.03, 395.14, 560.1, 529.64]],
  ["pawCheck", 0.22, [410.08, 488.21, 484.93, 521.4, 509.24]],
  ["pawCheck", 0.36, [411.66, 503.5, 503.5, 503.5, 508.58]],
  ["combedLine", 0.08, [52554.36]],
  ["combedLine", 0.24, [53190.38]],
  ["combedLine", 0.36, [53719.51]],
];

const total = (outline: number[]) => outline.reduce((sum, value) => sum + value, 0);

/** Where Velo is at one instant: x, y, degrees and opacity. The iPhone's MotionTests hold the same table. */
const steps: [name: "veloArrives" | "veloLeaves", time: number, step: [number, number, number, number]][] = [
  ["veloArrives", 0, [-1.25, -0.0321, 1.607, 0]],
  ["veloArrives", 0.2, [-0.9936, -0.0304, 1.5197, 0.9728]],
  ["veloArrives", 0.5, [-0.609, -0.0448, -2.2391, 1]],
  ["veloArrives", 0.8, [-0.2279, -0.038, 1.8989, 1]],
  ["veloArrives", 1, [-0.057, -0.0037, 0.1839, 1]],
  ["veloArrives", 1.2, [0, 0, 0, 1]],
  ["veloLeaves", 0, [0, 0, 0, 1]],
  ["veloLeaves", 0.5, [0.0514, -0.003, 0.1506, 1]],
  ["veloLeaves", 0.9, [0.6, -0.0433, -2.1651, 1]],
  ["veloLeaves", 1.7, [1.88, -0.0265, 1.3248, 1]],
  ["veloLeaves", 2.3, [2.84, -0.0415, 2.0726, 1]],
];

const moves = { veloArrives: motion.veloArrives, veloLeaves: motion.veloLeaves };
const numbers = ({ x, y, degrees, opacity }: Step) => [x, y, degrees, opacity];

describe("motion", () => {
  it("draws the same outlines at the same instants on both apps", () => {
    for (const [name, time, parts] of instants) {
      const drawn = name === "combedLine" ? [total(motion.combedLine(time, 358).hairs.flat())] : motion.pawCheck(time).map((piece) => total(piece.outline));
      expect(drawn.length, name).toBe(parts.length);
      drawn.forEach((value, index) => expect(Math.abs(value - (parts[index] ?? 0)), `${name} ${time} part ${index}`).toBeLessThan(0.05));
    }
  });

  it("moves Velo the same way at the same instants on both apps", () => {
    for (const [name, time, step] of steps) {
      numbers(moves[name](time)).forEach((value, index) => expect(Math.abs(value - (step[index] ?? 0)), `${name} ${time} number ${index}`).toBeLessThan(0.0005));
    }
  });

  it("leaves Velo standing exactly as the artwork is", () => {
    for (const step of [motion.veloArrives(motion.lengths.veloArrives), motion.veloArrives(10), motion.veloLeaves(0)]) {
      for (const [index, value] of numbers(step).entries()) expect(value).toBeCloseTo(index === 3 ? 1 : 0, 10);
    }
  });

  it("holds the same outlines as the iPhone app", () => {
    const swift = readFileSync(join(root, "../ios/VelaniGroom/Motion/MotionShapes.swift"), "utf8");
    const theirs = Object.fromEntries([...swift.matchAll(/static let (\w+) = "([^"]+)"/g)].map((match) => [match[1], match[2]]));
    expect(theirs).toEqual(shapes);
  });

  it("holds the same timings as the iPhone app", () => {
    const swift = readFileSync(join(root, "../ios/VelaniGroom/Motion/Motion.swift"), "utf8");
    const theirs = Object.fromEntries(
      [...swift.matchAll(/static let (\w+) = MotionTiming\(seconds: ([\d.]+), curve: \.(\w+)\)/g)].map((match) => [
        match[1],
        { seconds: Number(match[2]), curve: motion.curves[match[3] as keyof typeof motion.curves] },
      ]),
    );
    expect(theirs).toEqual(motion.timings);
    const lengths = Object.fromEntries([...swift.matchAll(/static let (\w+) = ([\d.]+)$/gm)].map((match) => [match[1], Number(match[2])]));
    expect(lengths).toEqual({ ...motion.lengths, confirmationHold: motion.confirmationHold, longestStep: motion.MotionClock.longestStep });
  });

  it("holds the same timings in the styles", () => {
    const css = readFileSync(join(root, "src/app/motion.css"), "utf8");
    for (const [name, { seconds, curve }] of Object.entries(motion.timings)) {
      const property = `--motion-${name.replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`)}`;
      expect(css).toContain(`${property}: ${seconds}s cubic-bezier(${curve.join(", ")});`);
    }
  });

  it("begins and ends every curve where it should, and never turns back", () => {
    for (const curve of Object.values(motion.curves)) {
      expect(motion.ease(curve, 0)).toBe(0);
      expect(motion.ease(curve, 1)).toBe(1);
      let before = 0;
      for (let step = 1; step <= 100; step += 1) {
        const now = motion.ease(curve, step / 100);
        expect(now).toBeGreaterThanOrEqual(before);
        before = now;
      }
    }
  });

  it("starts the check on the loader's paw", () => {
    const [left, second, third, right, pad] = motion.pawCheck(0);
    const middle = (piece: Piece | undefined) => {
      const xs = piece?.outline.filter((_, index) => index % 2 === 0) ?? [];
      const ys = piece?.outline.filter((_, index) => index % 2 === 1) ?? [];
      return [(Math.min(...xs) + Math.max(...xs)) / 2, (Math.min(...ys) + Math.max(...ys)) / 2];
    };
    [
      [left, 5.4, 11],
      [second, 9.5, 6.2],
      [third, 14.5, 6.2],
      [right, 18.6, 11],
    ].forEach(([toe, x, y]) => {
      expect(middle(toe as Piece)[0]).toBeCloseTo(x as number);
      expect(middle(toe as Piece)[1]).toBeCloseTo(y as number);
    });
    expect(motion.pathData(pad?.outline ?? [])).toBe(shapes.pad);
  });

  it("stands still once a moment is over", () => {
    const { pawCheck, veloArrives, veloLeaves, combedLine } = motion.lengths;
    expect(motion.pawCheck(pawCheck + 5)).toEqual(motion.pawCheck(pawCheck));
    expect(motion.veloArrives(veloArrives + 5)).toEqual(motion.veloArrives(veloArrives));
    // Velo has gone: nothing is left to see, and it was out of its place before.
    expect(motion.veloLeaves(veloLeaves).opacity).toBe(0);
    expect(motion.veloLeaves(veloLeaves - 0.01).x).toBeGreaterThan(150 / 52);
    expect(motion.combedLine(combedLine, 358).opacity).toBe(0);
  });

  it("never jumps between two frames", () => {
    const frames = (seconds: number) => Array.from({ length: Math.ceil(seconds * 60) - 1 }, (_, index) => (index + 1) / 60);
    for (const time of frames(motion.lengths.pawCheck)) {
      const before = motion.pawCheck(time - 1 / 60);
      motion.pawCheck(time).forEach((piece, part) => {
        piece.outline.forEach((value, at) => expect(Math.abs(value - (before[part]?.outline[at] ?? value)), `paw ${time} part ${part}`).toBeLessThan(24 * 0.09));
      });
    }
    for (const name of ["veloArrives", "veloLeaves"] as const) {
      for (const time of frames(motion.lengths[name])) {
        const before = moves[name](time - 1 / 60);
        const now = moves[name](time);
        expect(Math.hypot(now.x - before.x, now.y - before.y), `${name} ${time}`).toBeLessThan(0.05);
        expect(Math.abs(now.degrees - before.degrees), `${name} ${time}`).toBeLessThan(1);
      }
    }
  });

  it("combs the line from left to right and leaves it flat", () => {
    const height = (hair: number[] | undefined) => 7.5 - (hair?.[7] ?? 7.5);
    const midway = motion.combedLine(0.24, 358).hairs;
    expect(height(midway[2])).toBeLessThan(0.3);
    expect(height(midway.at(-1))).toBeGreaterThan(2);
    for (const hair of motion.combedLine(0.5, 358).hairs) expect(height(hair)).toBeCloseTo(0);
  });

  it("plays a rare moment once for a person, and once a day for a location", () => {
    const memory = new PlainMemory();
    expect(motion.firstTime(memory, "welcome", "kiara")).toBe(true);
    expect(motion.firstTime(memory, "welcome", "kiara")).toBe(false);
    expect(motion.firstTime(memory, "welcome", "sonia")).toBe(true);
    expect(motion.firstTime(memory, "welcome", "kiara")).toBe(false);
    expect(motion.firstTime(memory, "goneHome", "norte", "2026-12-25")).toBe(true);
    expect(motion.firstTime(memory, "goneHome", "norte", "2026-12-25")).toBe(false);
    expect(motion.firstTime(memory, "goneHome", "norte", "2026-12-26")).toBe(true);
  });

  it("waits when the screen stalls, instead of jumping ahead", () => {
    const clock = new motion.MotionClock();
    expect(clock.read(10)).toBe(0);
    expect(clock.read(10.05)).toBeCloseTo(0.05);
    expect(clock.read(12.05)).toBeCloseTo(0.15);
    expect(clock.read(12.05)).toBeCloseTo(0.15);
    expect(clock.read(12.1)).toBeCloseTo(0.2);
  });

  it("trots in on the first look at an empty day, for each person, salon and date", () => {
    const memory = new PlainMemory();
    expect(motion.firstTime(memory, "emptyDay", "kiara.patitas", "2026-12-25")).toBe(true);
    expect(motion.firstTime(memory, "emptyDay", "kiara.patitas", "2026-12-25")).toBe(false);
    expect(motion.firstTime(memory, "emptyDay", "sonia.patitas", "2026-12-25")).toBe(true);
    expect(motion.firstTime(memory, "emptyDay", "kiara.luna", "2026-12-25")).toBe(true);
    expect(motion.firstTime(memory, "emptyDay", "kiara.patitas", "2026-12-26")).toBe(true);
    expect(motion.firstTime(memory, "emptyDay", "kiara.patitas", "2026-12-26")).toBe(false);
  });

  it("does not use a moment up by looking whether it has played", () => {
    const memory = new PlainMemory();
    expect(motion.isFirstTime(memory, "welcome", "kiara")).toBe(true);
    expect(motion.isFirstTime(memory, "welcome", "kiara")).toBe(true);
    motion.markPlayed(memory, "welcome", "kiara");
    expect(motion.isFirstTime(memory, "welcome", "kiara")).toBe(false);
  });
});
