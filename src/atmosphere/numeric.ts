/** An element of an array. A wrong index gives NaN, which spoils the result visibly instead of passing for a zero. */
export function at(values: Float64Array, index: number): number {
  return values[index] ?? NaN;
}

/** Linear interpolation of `ys` at `x`. `xs` increases; outside it the value of the nearest end is returned. */
export function interpolate(x: number, xs: Float64Array, ys: Float64Array): number {
  const next = xs.findIndex((value) => value > x);
  if (next === 0) return at(ys, 0);
  if (next === -1) return at(ys, ys.length - 1);
  const x0 = at(xs, next - 1);
  const y0 = at(ys, next - 1);
  return y0 + (at(ys, next) - y0) * (x - x0) / (at(xs, next) - x0);
}

/** From 0 to 1 while x goes from 0 to 1, with zero slope at both ends. Constant outside. */
export function ease(x: number): number {
  const share = Math.min(Math.max(x, 0), 1);
  return share * share * (3 - 2 * share);
}
