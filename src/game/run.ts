import type { GeneratedDay } from '../atmosphere/types';
import { startDay } from '../config/day';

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

/** Settings of a new run. The seed comes from `?seed=`; a missing or wrong one gives the default. */
export function createRun(search: string): RunSettings {
  return {
    seed: parseSeed(new URLSearchParams(search).get('seed') ?? '') ?? defaultSeed,
    day: { qv0: startDay.qv0, hodograph: { ...startDay.hodograph } },
  };
}

/** The same address with another seed. */
export function withSeed(href: string, seed: number): string {
  const url = new URL(href);
  url.searchParams.set('seed', String(seed));
  return url.href;
}
