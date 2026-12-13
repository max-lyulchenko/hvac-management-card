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
 * The lowest and highest values of `points`, or undefined without any.
 */
export const valueExtent = (
  points: readonly Point[]
): [number, number] | undefined =>
  points.length === 0
    ? undefined
    : [
        Math.min(...points.map((point) => point.v)),
        Math.max(...points.map((point) => point.v)),
      ];

/**
 * The range of the y axis fitted to `points`: their lowest and highest
 * values, with a small margin so that the line is not cut off. At least half
 * a degree high, around the middle.
 */
export const fitRange = (points: readonly Point[]): [number, number] => {
  const extent = valueExtent(points);
  if (!extent) {
    return [0, 2];
  }
  let [low, high] = extent;
  if (high - low < 0.5) {
    const middle = (low + high) / 2;
    low = middle - 0.25;
    high = middle + 0.25;
  }
  const margin = (high - low) * 0.06;
  return [low - margin, high + margin];
};

/**
 * The points averaged in `count` equal slots of time from `start` to `end`:
 * one point per slot with readings, at their mean time and value. So a
 * sensor that reports often is drawn with as much detail as the graph is
 * wide, not more. Fewer points than slots are left alone.
 */
export const averageInSlots = (
  points: readonly Point[],
  start: number,
  end: number,
  count: number
): Point[] => {
  if (count < 1 || end <= start || points.length <= count) {
    return [...points];
  }
  const size = (end - start) / count;
  const slots: { t: number; v: number; n: number }[] = [];
  let last = -1;
  for (const point of points) {
    const slot = Math.min(
      count - 1,
      Math.max(0, Math.floor((point.t - start) / size))
    );
    if (slot !== last) {
      slots.push({ t: 0, v: 0, n: 0 });
      last = slot;
    }
    const current = slots[slots.length - 1];
    current.t += point.t;
    current.v += point.v;
    current.n++;
  }
  return slots.map((slot) => ({ t: slot.t / slot.n, v: slot.v / slot.n }));
};

/**
 * An SVG path of `points` in a 100 × 100 box, from `start` to `end` and from
 * `low` to `high`. The line goes on to `end` at its last value. A stepped
 * path holds each value until the next one, as a setpoint does; a smooth path
 * is a curve through the points that never overshoots them (monotone cubic).
 */
export const linePath = (
  points: readonly Point[],
  start: number,
  end: number,
  low: number,
  high: number,
  stepped = false,
  smooth = false
): string => {
  if (points.length === 0 || end <= start || high <= low) {
    return "";
  }
  const x = (t: number) =>
    round(((Math.min(Math.max(t, start), end) - start) / (end - start)) * 100);
  const y = (v: number) => round(100 - ((v - low) / (high - low)) * 100);
  const xy = points.map((point) => [x(point.t), y(point.v)] as const);
  let path = `M${xy[0][0]},${xy[0][1]}`;
  if (smooth && !stepped && xy.length > 2) {
    path += monotoneCurve(xy);
  } else {
    for (const [px, py] of xy.slice(1)) {
      path += stepped ? `H${px}V${py}` : `L${px},${py}`;
    }
  }
  return `${path}H${x(end)}`;
};

/**
 * The cubic segments of a monotone curve through `xy` (Fritsch–Butland):
 * it stays between each pair of points, so it shows no peak that was not
 * measured.
 */
const monotoneCurve = (xy: readonly (readonly [number, number])[]): string => {
  const n = xy.length;
  const h: number[] = [];
  const d: number[] = [];
  for (let i = 0; i < n - 1; i++) {
    h.push(xy[i + 1][0] - xy[i][0]);
    d.push(h[i] > 0 ? (xy[i + 1][1] - xy[i][1]) / h[i] : 0);
  }
  const m: number[] = [d[0]];
  for (let i = 1; i < n - 1; i++) {
    if (d[i - 1] * d[i] <= 0 || h[i - 1] <= 0 || h[i] <= 0) {
      m.push(0);
    } else {
      const w1 = 2 * h[i] + h[i - 1];
      const w2 = h[i] + 2 * h[i - 1];
      m.push((w1 + w2) / (w1 / d[i - 1] + w2 / d[i]));
    }
  }
  m.push(d[n - 2]);
  let path = "";
  for (let i = 0; i < n - 1; i++) {
    const [x0, y0] = xy[i];
    const [x1, y1] = xy[i + 1];
    const third = h[i] / 3;
    path += `C${round(x0 + third)},${round(y0 + m[i] * third)},${round(
      x1 - third
    )},${round(y1 - m[i + 1] * third)},${x1},${y1}`;
  }
  return path;
};

const round = (value: number) => Math.round(value * 100) / 100;

/**
 * The tops of labels `size` px high, each as near as possible to be centred
 * on its wanted position `centers[i]` in a box `height` px high, without
 * two overlapping (when they fit). In the order of `centers`.
 */
export const placeLabels = (
  centers: readonly number[],
  height: number,
  size: number
): number[] => {
  const max = Math.max(0, height - size);
  const order = centers
    .map((center, index) => ({ index, top: center - size / 2 }))
    .sort((a, b) => a.top - b.top);
  // Downwards: each below the one before; then upwards: within the box
  order.forEach((label, i) => {
    label.top = Math.min(max, Math.max(0, label.top));
    if (i > 0) {
      label.top = Math.max(label.top, order[i - 1].top + size);
    }
  });
  for (let i = order.length - 1; i >= 0; i--) {
    const limit = i === order.length - 1 ? max : order[i + 1].top - size;
    order[i].top = Math.max(0, Math.min(order[i].top, limit));
  }
  const tops: number[] = [];
  for (const label of order) {
    tops[label.index] = Math.round(label.top);
  }
  return tops;
};
