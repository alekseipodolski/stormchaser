import type { GeneratedDay } from '../atmosphere/types';
import { moistureOfDays, startDay } from '../config/day';
import { randomAt, streams } from '../storm/random';

/** Everything that decides how a run goes. The settings change it in place. */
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

/** Whether rain hides the tornado of a run. */
export function isWrapped(seed: number): boolean {
  const qv0 = moistureOf(seed);
  const chance = moistureOfDays.find((day) => day.qv0 === qv0)?.wrapped ?? 0;
  // This number too is chosen for the seeds 1 and 17, which stay open.
  return randomAt(seed, streams.day, 1, 0, 1, 0) < chance;
}

/** Whether low cloud covers the sky around the storm of a run. */
export function isOvercast(seed: number): boolean {
  const qv0 = moistureOf(seed);
  const chance = moistureOfDays.find((day) => day.qv0 === qv0)?.overcast ?? 0;
  // Chosen for the seeds 1 and 17 like the others.
  return randomAt(seed, streams.day, 2, 0, 1, 0) < chance;
}

/** The day of a seed, with nothing changed by hand. */
export function dayOf(seed: number): GeneratedDay {
  return { qv0: moistureOf(seed), hodograph: { ...startDay.hodograph }, wrapped: isWrapped(seed), overcast: isOvercast(seed) };
}

/** The day that this run gets with another seed. What was changed by hand stays. */
export function dayWith({ seed, day }: RunSettings, another: number): GeneratedDay {
  return {
    ...day,
    qv0: day.qv0 === moistureOf(seed) ? moistureOf(another) : day.qv0,
    wrapped: day.wrapped === isWrapped(seed) ? isWrapped(another) : day.wrapped ?? false,
    overcast: day.overcast === isOvercast(seed) ? isOvercast(another) : day.overcast ?? false,
  };
}

/**
 * Settings of a new run. The seed comes from `?seed=`; a missing or wrong one gives the default. `?rain=wrapped` hides the tornado
 * in rain and `?rain=open` does not, whatever the seed says. `?sky=overcast` and `?sky=open` do the same for the low cloud.
 */
export function createRun(search: string): RunSettings {
  const parameters = new URLSearchParams(search);
  const seed = parseSeed(parameters.get('seed') ?? '') ?? defaultSeed;
  const rain = parameters.get('rain');
  const sky = parameters.get('sky');
  return {
    seed,
    day: {
      ...dayOf(seed),
      wrapped: rain === 'wrapped' || (rain !== 'open' && isWrapped(seed)),
      overcast: sky === 'overcast' || (sky !== 'open' && isOvercast(seed)),
    },
  };
}

/** The same address with another seed. */
export function withSeed(href: string, seed: number): string {
  const url = new URL(href);
  url.searchParams.set('seed', String(seed));
  return url.href;
}
