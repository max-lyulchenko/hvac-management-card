// The temperature graph: history rows of Home Assistant turned into points,
// and points into SVG paths. Kept apart from the card to test it.

/** A row of history/stream, in its compressed form. */
export interface CompressedState {
  s: string;
  a?: Record<string, unknown>;
  lu: number;
  lc?: number;
}

/** A value at a time, in ms. */
export interface Point {
  t: number;
  v: number;
}

/**
 * The points of history rows: the number in `attribute`, or the state when
 * no attribute is given. Rows without a number are skipped.
 */
export const toPoints = (
  rows: readonly CompressedState[],
  attribute?: string,
  convert: (value: number) => number = (value) => value
): Point[] => {
  const points: Point[] = [];
  for (const row of rows) {
    const raw = attribute ? row.a?.[attribute] : row.s;
    const value = typeof raw === "number" ? raw : Number(raw);
    if (raw === undefined || raw === null || raw === "" || isNaN(value)) {
      continue;
    }
    points.push({ t: (row.lc ?? row.lu) * 1000, v: convert(value) });
  }
  return points;
};

/** `points` and `more` in time order, a later value winning on equal times. */
export const mergePoints = (
  points: readonly Point[],
  more: readonly Point[]
): Point[] => {
  const byTime = new Map<number, number>();
  for (const point of [...points, ...more]) {
    byTime.set(point.t, point.v);
  }
  return [...byTime.entries()]
    .sort(([a], [b]) => a - b)
    .map(([t, v]) => ({ t, v }));
};

/**
 * The points from `start` on: the last point before it is kept, moved to
 * `start`, as the value then.
 */
export const pointsSince = (
  points: readonly Point[],
  start: number
): Point[] => {
  let first = points.findIndex((point) => point.t >= start);
  if (first === -1) {
    first = points.length;
  }
  const visible = points.slice(first);
  if (first > 0 && (visible.length === 0 || visible[0].t > start)) {
    visible.unshift({ t: start, v: points[first - 1].v });
  }
  return visible;
};

/** The value at `time`: that of the last point at or before it. */
export const valueAt = (
  points: readonly Point[],
  time: number
): number | undefined => {
  let value: number | undefined;
  for (const point of points) {
    if (point.t > time) {
      break;
    }
    value = point.v;
  }
  return value;
};

/**
 * The range of the y axis for `series`: whole degrees around their values,
 * at least two degrees high.
 */
export const yRange = (
  series: readonly (readonly Point[])[]
): [number, number] => {
  const values = series.flat().map((point) => point.v);
  if (values.length === 0) {
    return [0, 2];
  }
  const low = Math.floor(Math.min(...values) - 0.5);
  const high = Math.max(Math.ceil(Math.max(...values) + 0.5), low + 2);
  return [low, high];
};

/**
 * An SVG path of `points` in a 100 × 100 box, from `start` to `end` and from
 * `low` to `high`. The line goes on to `end` at its last value. A stepped
 * path holds each value until the next one, as a setpoint does.
 */
export const linePath = (
  points: readonly Point[],
  start: number,
  end: number,
  low: number,
  high: number,
  stepped = false
): string => {
  if (points.length === 0 || end <= start || high <= low) {
    return "";
  }
  const x = (t: number) =>
    round(((Math.min(Math.max(t, start), end) - start) / (end - start)) * 100);
  const y = (v: number) => round(100 - ((v - low) / (high - low)) * 100);
  let path = `M${x(points[0].t)},${y(points[0].v)}`;
  for (const point of points.slice(1)) {
    path += stepped
      ? `H${x(point.t)}V${y(point.v)}`
      : `L${x(point.t)},${y(point.v)}`;
  }
  return `${path}H${x(end)}`;
};

const round = (value: number) => Math.round(value * 100) / 100;
