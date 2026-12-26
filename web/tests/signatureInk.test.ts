import { describe, expect, it } from "vitest";
import { SignatureInk, smooth, thickness } from "@/core/signatureInk";

type Place = [number, number];
const wide = { width: 448, height: 176 };
const narrow = { width: 288, height: 176 };
/** Ink stops this far from the edge, so all of its thickness is on the pad. */
const edge = thickness / 2;

const line = (ink: SignatureInk, places: Place[], pad = wide) => {
  const [first, ...rest] = places.map(([x, y]) => ({ x, y }));
  ink.start(first!, pad);
  for (const point of rest) ink.move(point);
  ink.end();
};
const drawn = (lines: Place[][], pad = wide) => {
  const ink = new SignatureInk();
  for (const places of lines) line(ink, places, pad);
  return ink;
};
/** Where the ink of each line lies on a pad of this size. */
const shown = (ink: SignatureInk, pad = wide) => {
  const view = ink.view(pad);
  return ink.lines.map((one) => {
    const points = smooth(one).map(({ x, y }) => ({ x: (x - view.x) * view.scale, y: (y - view.y) * view.scale }));
    const [xs, ys] = [points.map(({ x }) => x), points.map(({ y }) => y)];
    return { left: Math.min(...xs), right: Math.max(...xs), top: Math.min(...ys), bottom: Math.max(...ys) };
  });
};
const longest = (ink: SignatureInk, pad = wide) => Math.max(...shown(ink, pad).map((one) => Math.hypot(one.right - one.left, one.bottom - one.top)));

describe("A signature is one line drawn on purpose", () => {
  it.each<[string, Place[][]]>([
    ["a tap", [[[50, 50]]]],
    ["a finger that rests and trembles", [Array.from({ length: 200 }, (_, index) => [50 + (index % 5), 50 + (index % 3)] as Place)]],
    ["a line of 23 points", [[[50, 50], [73, 50]]]],
    ["many dots", [[[10, 50]], [[60, 50]], [[110, 50]], [[160, 50]]]],
    ["short lines that would add up", [[[50, 50], [65, 50]], [[70, 50], [85, 50]], [[90, 50], [105, 50]]]],
    ["a turn that reaches 24 only between two samples", [[[50, 50], [74, 50], [50, 50]]]],
  ])("is not %s", (_, lines) => {
    expect(drawn(lines).mark).toBe("tooSmall");
  });

  it.each<[string, Place[][]]>([
    ["a line of 24 points with only two samples", [[[50, 50], [74, 50]]]],
    ["a line of 24 points between two odd places", [[[74.3, 50.7], [98.3, 50.7]]]],
    ["an X", [[[50, 50], [70, 70]], [[70, 50], [50, 70]]]],
    ["an initial", [[[50, 80], [50, 50], [60, 65], [70, 50], [70, 80]]]],
    ["a small loop", [[[50, 50], [70, 45], [70, 65], [50, 65], [50, 50]]]],
    ["a line after a dot", [[[50, 50]], [[50, 60], [50, 90]]]],
    ["a line before a dot", [[[50, 60], [50, 90]], [[80, 50]]]],
  ])("is %s", (_, lines) => {
    const ink = drawn(lines);
    expect(ink.mark).toBe("signed");
    expect(longest(ink)).toBeGreaterThanOrEqual(23.999);
  });

  it("reaches the place where the hand was lifted", () => {
    expect(shown(drawn([[[50, 50], [74, 50]]]))[0]).toMatchObject({ left: 50, right: 74 });
  });

  it("is empty until the first line is finished", () => {
    const ink = new SignatureInk();
    ink.start({ x: 10, y: 10 }, wide);
    expect([ink.mark, ink.isWriting]).toEqual(["empty", true]);
  });
});

describe("Only ink on the pad counts", () => {
  it.each<[string, Place[]]>([
    ["left", [[4, 80], [-60, 80]]],
    ["right", [[444, 80], [520, 80]]],
    ["top", [[200, 4], [200, -60]]],
    ["bottom", [[200, 172], [200, 240]]],
    ["corner", [[4, 4], [-60, -60]]],
  ])("does not count what was drawn past the %s", (_, places) => {
    const ink = drawn([places]);
    expect([ink.mark, longest(ink) < 6]).toEqual(["tooSmall", true]);
  });

  it.each<[string, Place[]]>([
    ["left", [[24 + edge, 80], [-60, 80]]],
    ["right", [[424 - edge, 80], [520, 80]]],
    ["top", [[200, 24 + edge], [200, -60]]],
    ["bottom", [[200, 152 - edge], [200, 240]]],
  ])("counts 24 points that end at the %s edge", (_, places) => {
    const ink = drawn([places]);
    expect(ink.mark).toBe("signed");
    expect(longest(ink)).toBeCloseTo(24, 3);
  });

  it("starts another line when the hand comes back, and does not add the two", () => {
    const ink = drawn([[[15, 80], [-40, 80], [-40, 120], [15, 120]]]);
    expect([ink.lines.length, ink.mark]).toEqual([2, "tooSmall"]);
    expect(shown(ink).every((one) => one.left >= edge)).toBe(true);
  });

  it("shows the part of a quick step that crosses the pad", () => {
    const ink = drawn([[[10, 170], [-20, 100], [500, 100]]]);
    expect(ink.mark).toBe("signed");
    expect(shown(ink).at(-1)).toMatchObject({ left: edge, right: 448 - edge });
  });

  it("puts a press on the border on the pad", () => {
    expect(drawn([[[-1, 177]]]).lines).toEqual([[{ x: edge, y: 176 - edge }]]);
  });
});

describe("One hand draws one line", () => {
  it("lets no second finger start a line or stretch the first", () => {
    const ink = new SignatureInk();
    ink.start({ x: 50, y: 50 }, wide);
    ink.start({ x: 200, y: 50 }, wide);
    ink.end();
    expect([ink.lines.length, ink.mark]).toEqual([1, "tooSmall"]);
  });

  it("leaves nothing of a line that was taken away", () => {
    const ink = drawn([[[50, 50]]]);
    ink.start({ x: 60, y: 60 }, wide);
    ink.move({ x: 160, y: 60 });
    ink.cancel();
    expect([ink.lines.length, ink.mark, ink.isWriting]).toEqual([1, "tooSmall", false]);
    ink.move({ x: 300, y: 60 });
    ink.end();
    expect([ink.lines.length, ink.mark]).toEqual([1, "tooSmall"]);
  });
});

describe("The pad changes its size", () => {
  it("shows the whole signature on a narrower pad, as large as before when it fits", () => {
    const ink = drawn([[[330, 80], [427, 60]]]);
    expect(ink.view(narrow).scale).toBe(1);
    const [one] = shown(ink, narrow);
    expect([one!.left >= edge, one!.right <= narrow.width - edge]).toEqual([true, true]);
    expect(longest(ink, narrow)).toBeCloseTo(longest(ink), 6);
  });

  it("draws it smaller only when it is larger than the pad", () => {
    const ink = drawn([[[10, 20], [440, 160]]]);
    const [one] = shown(ink, narrow);
    expect([one!.left, one!.right]).toEqual([expect.closeTo(edge, 6), expect.closeTo(288 - edge, 6)]);
    expect([one!.top >= edge, one!.bottom <= 176 - edge]).toEqual([true, true]);
  });

  it("looks the same as before when it is wide again", () => {
    const ink = drawn([[[330, 80], [427, 60]]]);
    const before = shown(ink);
    ink.view(narrow);
    expect(shown(ink)).toEqual(before);
  });

  it("stays a signature that is seen when a dot is added on the narrower pad", () => {
    const ink = drawn([[[330, 80], [427, 60]]]);
    line(ink, [[20, 20]], narrow);
    expect([ink.lines.length, ink.mark]).toEqual([2, "signed"]);
    expect(longest(ink, narrow)).toBeGreaterThan(90);
    expect(shown(ink, narrow)[1]).toMatchObject({ left: 20, top: 20 });
  });

  it("keeps its place under the finger while a line is added on the narrower pad", () => {
    const ink = drawn([[[10, 20], [440, 160]]]);
    ink.start({ x: 30, y: 30 }, narrow);
    const before = ink.view(narrow);
    ink.move({ x: 280, y: 170 });
    ink.move({ x: 400, y: 300 });
    ink.end();
    const after = ink.view(narrow);
    expect(after.x).toBeCloseTo(before.x, 6);
    expect(after.y).toBeCloseTo(before.y, 6);
    expect(after.scale).toBeCloseTo(before.scale, 9);
  });

  it("asks a new line for the same 24 points under the finger when the drawing is shown smaller", () => {
    const ink = drawn([[[1, 80]], [[447, 80]]]);
    line(ink, [[50, 50], [73, 50]], narrow);
    expect(ink.mark).toBe("tooSmall");
    line(ink, [[50, 100], [74, 100]], narrow);
    expect(ink.mark).toBe("signed");
  });
});
