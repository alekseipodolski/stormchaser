import type { FieldOptions } from '../render/field';

/** A number of at least 0, or undefined. */
function parseAmount(text: string | null): number | undefined {
  const value = text ? Number(text) : NaN;
  return value >= 0 && value < Infinity ? value : undefined;
}

/** `?grid&wind=25&time=20`: the distance grid, the speed of the wind in m/s, and the second at which the field stands still. */
export function parseFieldOptions(search: string): FieldOptions {
  const parameters = new URLSearchParams(search);
  const windSpeed = parseAmount(parameters.get('wind'));
  const time = parseAmount(parameters.get('time'));
  return {
    grid: parameters.has('grid'),
    ...(windSpeed === undefined ? {} : { windSpeed }),
    ...(time === undefined ? {} : { time }),
  };
}
