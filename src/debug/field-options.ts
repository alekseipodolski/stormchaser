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
