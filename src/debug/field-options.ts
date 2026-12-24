import type { FieldOptions } from '../render/field';

/** `?grid&wind=25`: the distance grid, and an even wind of this speed, m/s, instead of that of the storm. */
export function parseFieldOptions(search: string): FieldOptions {
  const parameters = new URLSearchParams(search);
  const text = parameters.get('wind');
  const speed = text ? Number(text) : NaN;
  return { grid: parameters.has('grid'), ...(speed >= 0 && speed < Infinity ? { windSpeed: speed } : {}) };
}
