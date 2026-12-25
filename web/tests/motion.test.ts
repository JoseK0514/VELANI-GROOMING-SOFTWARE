import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { PlainMemory } from "@/core/memory";
import * as motion from "@/core/motion";
import type { Piece } from "@/core/motion";
import { shapes } from "@/core/motionShapes";

const root = new URL("..", import.meta.url).pathname;

/** The sum of every coordinate of each part, at one instant. The iPhone's MotionTests hold the same table. */
const instants: [name: string, time: number, parts: number[]][] = [
  ["pawCheck", 0, [309.3, 295.8, 390.8, 560.1, 551.7]],
  ["pawCheck", 0.1, [361.56, 329.03, 395.14, 560.1, 529.64]],
  ["pawCheck", 0.22, [410.08, 488.21, 484.93, 521.4, 509.24]],
  ["pawCheck", 0.36, [411.66, 503.5, 503.5, 503.5, 508.58]],
  ["settledDog", 0, [1450.8, 5124.7, 1256.9, 2637, 5109.2, 8411.61, 4124.39, 1601.96, 5223.1]],
  ["settledDog", 0.7, [1561.13, 5352.01, 1256.9, 2637, 5273.01, 10336.68, 5235.56, 2009.12, 5223.1]],
  ["settledDog", 1.1, [1797.56, 5431.51, 1256.9, 2637, 5330.3, 11008.68, 5627.64, 2178.83, 5223.1]],
  ["settledDog", 1.7, [1798.8, 5465.6, 1256.9, 2637, 5330.3, 11008.68, 5627.64, 2201.14, 5223.1]],
  ["settledCat", 0.7, [1692.44, 5352.01, 1256.9, 2637, 5273.01, 9551.44, 2660.88, 2110.78, 5223.1]],
  ["settledCat", 1.7, [1805.2, 5465.6, 1256.9, 2637, 5330.3, 10243.42, 2886.76, 2313.68, 5223.1]],
  ["homewardDog", 0, [3494, 2309, 1371.3, 2160, 3554, 5967.8, 5168.3, 8566.56, 4213.16, 1635.31]],
  ["homewardDog", 0.6, [3678.6, 2393.59, 1529.95, 2351.19, 3628.61, 6313.42, 5408.12, 9035.72, 4482.71, 1731.39]],
  ["homewardDog", 1.2, [5986.8, 4760.88, 4231.53, 4679.8, 5994.85, 12369.8, 9610.5, 16963.01, 9059.67, 3341.12]],
  ["homewardCat", 1.2, [5986.8, 4760.88, 5640.07, 4679.8, 5994.85, 12369.8, 9610.5, 15720.22, 4545.43, 3406.01]],
  ["firstBrush", 0, [16478.7, 4786.3, 3608.5, 1517.6]],
  ["firstBrush", 0.7, [16351.1, 4786.3, 3605.83, 1517.6]],
  ["firstBrush", 1.6, [16380.7, 5030.03, 3579.4, 1517.6]],
  ["firstBrush", 2, [15862.44, 5008.8, 3374.57, 1520.89]],
  ["firstBrush", 2.3, [15794.14, 5003.31, 3347.85, 1422.81]],
  ["combedLine", 0.08, [52554.36]],
  ["combedLine", 0.24, [53190.38]],
  ["combedLine", 0.36, [53719.51]],
];

const total = (outline: number[]) => outline.reduce((sum, value) => sum + value, 0);

const moments: Record<string, { box: readonly number[]; seconds: number; draw: (time: number) => Piece[] }> = {
  pawCheck: { box: motion.boxes.pawCheck, seconds: motion.lengths.pawCheck, draw: motion.pawCheck },
  settledDog: { box: motion.boxes.settledPet, seconds: motion.lengths.settledPet, draw: (time) => motion.settledPet(time, "dog") },
  settledCat: { box: motion.boxes.settledPet, seconds: motion.lengths.settledPet, draw: (time) => motion.settledPet(time, "cat") },
  homewardDog: { box: motion.boxes.homewardPet, seconds: motion.lengths.homewardPet, draw: (time) => motion.homewardPet(time, "dog") },
  homewardCat: { box: motion.boxes.homewardPet, seconds: motion.lengths.homewardPet, draw: (time) => motion.homewardPet(time, "cat") },
  firstBrush: { box: motion.boxes.firstBrush, seconds: motion.lengths.firstBrush, draw: motion.firstBrush },
};

describe("motion", () => {
  it("draws the same outlines at the same instants on both apps", () => {
    for (const [name, time, parts] of instants) {
      const drawn = name === "combedLine" ? [total(motion.combedLine(time, 358).hairs.flat())] : (moments[name]?.draw(time) ?? []).map((piece) => total(piece.outline));
      expect(drawn.length, name).toBe(parts.length);
      drawn.forEach((value, index) => expect(Math.abs(value - (parts[index] ?? 0)), `${name} ${time} part ${index}`).toBeLessThan(0.05));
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
    for (const { seconds, draw } of Object.values(moments)) {
      const resting = draw(seconds).map((piece) => piece.outline);
      if (seconds === motion.lengths.homewardPet) {
        // The pet has gone: nothing is left to see.
        expect(draw(seconds).every((piece) => piece.opacity === 0)).toBe(true);
      } else {
        expect(draw(seconds + 5).map((piece) => piece.outline)).toEqual(resting);
      }
    }
    expect(motion.combedLine(motion.lengths.combedLine, 358).opacity).toBe(0);
  });

  it("never jumps between two frames", () => {
    for (const [name, { box, seconds, draw }] of Object.entries(moments)) {
      const most = (box[2] ?? 0) * 0.09;
      let before = draw(0);
      for (let frame = 1; frame < seconds * 60; frame += 1) {
        const now = draw(frame / 60);
        now.forEach((piece, index) => {
          piece.outline.forEach((value, at) => {
            expect(Math.abs(value - (before[index]?.outline[at] ?? value)), `${name} frame ${frame} part ${index}`).toBeLessThan(most);
          });
        });
        before = now;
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
    expect(motion.firstTime(memory, "firstBrush", "kiara")).toBe(true);
    expect(motion.firstTime(memory, "firstBrush", "kiara")).toBe(false);
    expect(motion.firstTime(memory, "firstBrush", "sonia")).toBe(true);
    expect(motion.firstTime(memory, "firstBrush", "kiara")).toBe(false);
    expect(motion.firstTime(memory, "homewardPet", "norte", "2026-12-25")).toBe(true);
    expect(motion.firstTime(memory, "homewardPet", "norte", "2026-12-25")).toBe(false);
    expect(motion.firstTime(memory, "homewardPet", "norte", "2026-12-26")).toBe(true);
  });

  it("waits when the screen stalls, instead of jumping ahead", () => {
    const clock = new motion.MotionClock();
    expect(clock.read(10)).toBe(0);
    expect(clock.read(10.05)).toBeCloseTo(0.05);
    expect(clock.read(12.05)).toBeCloseTo(0.15);
    expect(clock.read(12.05)).toBeCloseTo(0.15);
    expect(clock.read(12.1)).toBeCloseTo(0.2);
  });

  it("lies down on the first look at an empty day, for each person, salon and date", () => {
    const memory = new PlainMemory();
    expect(motion.firstTime(memory, "settledPet", "kiara.patitas", "2026-12-25")).toBe(true);
    expect(motion.firstTime(memory, "settledPet", "kiara.patitas", "2026-12-25")).toBe(false);
    expect(motion.firstTime(memory, "settledPet", "sonia.patitas", "2026-12-25")).toBe(true);
    expect(motion.firstTime(memory, "settledPet", "kiara.luna", "2026-12-25")).toBe(true);
    expect(motion.firstTime(memory, "settledPet", "kiara.patitas", "2026-12-26")).toBe(true);
    expect(motion.firstTime(memory, "settledPet", "kiara.patitas", "2026-12-26")).toBe(false);
  });

  it("does not use a moment up by looking whether it has played", () => {
    const memory = new PlainMemory();
    expect(motion.isFirstTime(memory, "firstBrush", "kiara")).toBe(true);
    expect(motion.isFirstTime(memory, "firstBrush", "kiara")).toBe(true);
    motion.markPlayed(memory, "firstBrush", "kiara");
    expect(motion.isFirstTime(memory, "firstBrush", "kiara")).toBe(false);
  });
});
