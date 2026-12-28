import { forwardFlank } from '../config/cloud';
import { towerFoot } from '../config/rain';
import { hazeDays } from '../config/sky';
import type { HazeKind } from '../config/sky';
import type { FieldOptions } from '../render/field';

/**
 * `?grid&wind=25&grass=0.5`: the distance grid, an even wind of this speed, m/s, instead of that of the storm, and the
 * share of the blades that is drawn, 0 to 1.
 */
export function parseFieldOptions(search: string): FieldOptions {
  const parameters = new URLSearchParams(search);
  const number = (name: string) => Number(parameters.get(name) || NaN);
  const speed = number('wind');
  const blades = number('grass');
  return {
    grid: parameters.has('grid'),
    ...(speed >= 0 && speed < Infinity ? { windSpeed: speed } : {}),
    ...(blades >= 0 && blades <= 1 ? { blades } : {}),
  };
}

/** `?cloud=0` leaves out the cloud, its shadow and its cost, for tests and pictures of something else. */
export function isCloudDrawn(search: string): boolean {
  return new URLSearchParams(search).get('cloud') !== '0';
}

/** `?cumulus=0` leaves out the small clouds around the storm, to compare the pictures. */
export function isCumulusDrawn(search: string): boolean {
  return new URLSearchParams(search).get('cumulus') !== '0';
}

/** `?cirrus=0` leaves out the thin ice cloud high above, to compare the pictures. */
export function isCirrusDrawn(search: string): boolean {
  return new URLSearchParams(search).get('cirrus') !== '0';
}

/** `?foot=1` and `?shelf=1`: the trials `towerFoot` of src/config/rain.ts and `sheetShorter` of src/config/cloud.ts, 0 without them. */
export function parseTrial(search: string, name: 'foot' | 'shelf'): boolean {
  const chosen = new URLSearchParams(search).get(name);
  const isOn = name === 'foot' ? towerFoot.isOn : forwardFlank.sheetShorter.isOn;
  return chosen === '0' || chosen === '1' ? chosen === '1' : isOn;
}

/** `?haze=clear`, `usual` or `thick`: the air of another day, to compare the pictures. null without it or with another word. */
export function parseHaze(search: string): HazeKind | null {
  const name = new URLSearchParams(search).get('haze') ?? '';
  return Object.hasOwn(hazeDays, name) ? name as HazeKind : null;
}
