import { describe, expect, it } from "vitest";
import {
  linePath,
  averageInSlots,
  placeLabels,
  fitRange,
  valueExtent,
  mergePoints,
  pointsSince,
  toPoints,
  valueAt,
  yRange,
} from "../src/history";

describe("toPoints", () => {
  it("reads the state or an attribute, in ms", () => {
    const rows = [
      { s: "heat", a: { current_temperature: 20.5 }, lu: 10 },
      { s: "heat", a: { current_temperature: 21 }, lu: 20, lc: 15 },
    ];
    expect(toPoints(rows, "current_temperature")).toEqual([
      { t: 10000, v: 20.5 },
      { t: 15000, v: 21 },
    ]);
    expect(toPoints([{ s: "22.4", lu: 1 }])).toEqual([{ t: 1000, v: 22.4 }]);
  });
  it("skips rows without a number and converts", () => {
    const rows = [
      { s: "unavailable", lu: 1 },
      { s: "", lu: 2 },
      { s: "20", lu: 3 },
    ];
    expect(toPoints(rows, undefined, (v) => v * 2)).toEqual([
      { t: 3000, v: 40 },
    ]);
  });
});

describe("mergePoints", () => {
  it("sorts and lets later values win", () => {
    expect(
      mergePoints(
        [
          { t: 1, v: 1 },
          { t: 3, v: 3 },
        ],
        [
          { t: 2, v: 2 },
          { t: 3, v: 4 },
        ]
      )
    ).toEqual([
      { t: 1, v: 1 },
      { t: 2, v: 2 },
      { t: 3, v: 4 },
    ]);
  });
});

describe("pointsSince", () => {
  const points = [
    { t: 0, v: 18 },
    { t: 10, v: 19 },
    { t: 20, v: 20 },
  ];
  it("keeps the value at the start", () => {
    expect(pointsSince(points, 15)).toEqual([
      { t: 15, v: 19 },
      { t: 20, v: 20 },
    ]);
  });
  it("holds the last value after all points", () => {
    expect(pointsSince(points, 30)).toEqual([{ t: 30, v: 20 }]);
  });
  it("keeps a point at the start as it is", () => {
    expect(pointsSince(points, 10)).toEqual(points.slice(1));
  });
});

describe("valueAt", () => {
  it("gives the last value at or before a time", () => {
    const points = [
      { t: 0, v: 18 },
      { t: 10, v: 19 },
    ];
    expect(valueAt(points, 5)).toBe(18);
    expect(valueAt(points, 10)).toBe(19);
    expect(valueAt(points, -1)).toBeUndefined();
  });
});

describe("yRange", () => {
  it("rounds to whole degrees with a margin", () => {
    expect(yRange([[{ t: 0, v: 20.8 }], [{ t: 0, v: 22.3 }]])).toEqual([
      20, 23,
    ]);
  });
  it("is at least two degrees high", () => {
    expect(yRange([[{ t: 0, v: 21 }]])).toEqual([20, 22]);
  });
});

describe("linePath", () => {
  const points = [
    { t: 0, v: 20 },
    { t: 50, v: 22 },
  ];
  it("draws a line to the end", () => {
    expect(linePath(points, 0, 100, 20, 22)).toBe("M0,100L50,0H100");
  });
  it("draws steps", () => {
    expect(linePath(points, 0, 100, 20, 22, true)).toBe("M0,100H50V0H100");
  });
  it("draws nothing without points", () => {
    expect(linePath([], 0, 100, 20, 22)).toBe("");
  });
});

describe("linePath, smooth", () => {
  const points = [
    { t: 0, v: 20 },
    { t: 25, v: 22 },
    { t: 50, v: 21 },
  ];
  it("draws curves through the points", () => {
    const path = linePath(points, 0, 100, 20, 22, false, true);
    expect(path.startsWith("M0,100C")).toBe(true);
    expect(path).toContain(",25,0C");
    expect(path.endsWith(",50,50H100")).toBe(true);
  });
  it("never overshoots the points", () => {
    const ys = linePath(points, 0, 100, 20, 22, false, true)
      .split(/[MCH]/)
      .flatMap((part) => part.split(",").filter((_, i) => i % 2 === 1))
      .map(Number);
    expect(Math.min(...ys)).toBeGreaterThanOrEqual(0);
    expect(Math.max(...ys)).toBeLessThanOrEqual(100);
  });
  it("keeps steps stepped", () => {
    expect(linePath(points, 0, 100, 20, 22, true, true)).toBe(
      "M0,100H25V0H50V50H100"
    );
  });
  it("draws two points straight", () => {
    expect(linePath(points.slice(0, 2), 0, 100, 20, 22, false, true)).toBe(
      "M0,100L25,0H100"
    );
  });
});

describe("averageInSlots", () => {
  const points = [
    { t: 0, v: 20 },
    { t: 10, v: 22 },
    { t: 20, v: 21 },
    { t: 60, v: 23 },
    { t: 70, v: 25 },
  ];
  it("averages the readings in each slot", () => {
    expect(averageInSlots(points, 0, 100, 2)).toEqual([
      { t: 10, v: 21 },
      { t: 65, v: 24 },
    ]);
  });
  it("skips slots without readings", () => {
    expect(averageInSlots(points, 0, 100, 4)).toEqual([
      { t: 10, v: 21 },
      { t: 65, v: 24 },
    ]);
  });
  it("leaves fewer points than slots alone", () => {
    expect(averageInSlots(points, 0, 100, 10)).toEqual(points);
  });
});

describe("fitRange", () => {
  it("fits the values with a small margin", () => {
    const [low, high] = fitRange([
      { t: 0, v: 21 },
      { t: 1, v: 23 },
    ]);
    expect(low).toBeCloseTo(20.88);
    expect(high).toBeCloseTo(23.12);
  });
  it("is at least half a degree high", () => {
    const [low, high] = fitRange([{ t: 0, v: 21 }]);
    expect(high - low).toBeGreaterThanOrEqual(0.5);
    expect((low + high) / 2).toBeCloseTo(21);
  });
  it("has a default without points", () => {
    expect(fitRange([])).toEqual([0, 2]);
    expect(valueExtent([])).toBeUndefined();
  });
});

describe("placeLabels", () => {
  it("centres labels on their positions", () => {
    expect(placeLabels([30, 70], 100, 12)).toEqual([24, 64]);
  });
  it("keeps them in the box", () => {
    expect(placeLabels([0, 100], 100, 12)).toEqual([0, 88]);
  });
  it("pushes overlapping labels apart, in their order", () => {
    expect(placeLabels([50, 52, 48], 100, 12)).toEqual([54, 66, 42]);
  });
  it("moves them up from the bottom when needed", () => {
    expect(placeLabels([98, 99], 100, 12)).toEqual([76, 88]);
  });
});
