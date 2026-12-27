export interface Trembling {
  /** Mean over the area and the frames, levels of green out of 255. */
  readonly mean: number;
  readonly p99: number;
  /** Share of the values of at least 4 levels, %. */
  readonly share: number;
  /** The largest value of every pixel. */
  readonly worst: Uint8Array;
}

/**
 * How much the same pixels jump over frames in a row: |2b - a - c| / 2 of the frame b between a and c, so that a slow steady change
 * counts as nothing. Runs in the page, where its source text is sent, so it may use nothing from outside.
 */
export function trembling(frames: readonly Uint8Array[]): Trembling {
  const pixels = frames[0]?.length ?? 0;
  const worst = new Uint8Array(pixels);
  const counts = new Float64Array(256);
  let sum = 0;
  for (let f = 1; f < frames.length - 1; f++) {
    const [a, b, c] = [frames[f - 1] ?? worst, frames[f] ?? worst, frames[f + 1] ?? worst];
    for (let i = 0; i < pixels; i++) {
      const jump = Math.abs(2 * (b[i] ?? 0) - (a[i] ?? 0) - (c[i] ?? 0)) / 2;
      sum += jump;
      const level = Math.floor(jump);
      counts[level] = (counts[level] ?? 0) + 1;
      if (level > (worst[i] ?? 0)) worst[i] = level;
    }
  }
  const all = pixels * (frames.length - 2);
  let [p99, above] = [255, counts[255] ?? 0];
  while (p99 > 0 && above < all * 0.01) above += counts[--p99] ?? 0;
  return { mean: sum / all, p99, share: 100 * counts.slice(4).reduce((total, count) => total + count, 0) / all, worst };
}
