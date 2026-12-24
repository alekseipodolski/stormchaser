import type { ColorScale } from '../config/viewer';

/** Index of the band with this value, or -1 below the first one. NaN is in no band. */
export function bandOf({ bands }: ColorScale, value: number): number {
  let index = -1;
  for (const { from } of bands) {
    if (!(value >= from)) break;
    index++;
  }
  return index;
}

/** Red, green and blue of each band, 0 to 255, one after the other. */
export function bandChannels({ bands }: ColorScale): Uint8Array {
  return Uint8Array.from(bands.flatMap(({ color }) =>
    [1, 3, 5].map((start) => Number.parseInt(color.slice(start, start + 2), 16))));
}
