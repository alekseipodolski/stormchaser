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
