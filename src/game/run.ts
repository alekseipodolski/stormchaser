import type { GeneratedDay } from '../atmosphere/types';
import { moistureOfDays, startDay } from '../config/day';
import { randomAt, streams } from '../storm/random';

/** Everything that decides how a run goes. The debug panel changes it in place. */
export interface RunSettings {
  seed: number;
  day: GeneratedDay;
}

/** Fixed, so that a link without a seed also gives the same run to everyone. */
export const defaultSeed = 1;
/** Seeds are unsigned 32-bit integers. */
const maxSeed = 2 ** 32 - 1;

/** Reads a seed written as a plain decimal integer. null if it is anything else or does not fit. */
export function parseSeed(text: string): number | null {
  const seed = /^\d+$/.test(text) ? Number(text) : Infinity;
  return seed <= maxSeed ? seed : null;
}

/** Moisture of the day of a run, kg/kg. */
export function moistureOf(seed: number): number {
  // The number 13 is chosen so that the seeds 1 and 17, of the pictures and links made before, keep the usual day and their storms.
  let left = randomAt(seed, streams.day, 0, 0, 13, 0) * moistureOfDays.reduce((sum, { share }) => sum + share, 0);
  for (const { qv0, share } of moistureOfDays) {
    if (left < share) return qv0;
    left -= share;
  }
  return startDay.qv0;
}

/** The moisture that this run gets with another seed: that of its day, or the same one if it was changed by hand. */
export function moistureWith({ seed, day }: RunSettings, another: number): number {
  return day.qv0 === moistureOf(seed) ? moistureOf(another) : day.qv0;
}

/** Settings of a new run. The seed comes from `?seed=`; a missing or wrong one gives the default. */
export function createRun(search: string): RunSettings {
  const seed = parseSeed(new URLSearchParams(search).get('seed') ?? '') ?? defaultSeed;
  return {
    seed,
    day: { qv0: moistureOf(seed), hodograph: { ...startDay.hodograph } },
  };
}

/** The same address with another seed. */
export function withSeed(href: string, seed: number): string {
  const url = new URL(href);
  url.searchParams.set('seed', String(seed));
  return url.href;
}
