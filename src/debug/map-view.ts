import type { Vec2 } from '../atmosphere/types';

/** What part of the ground the map shows. North is up, east is right. */
export interface MapView {
  readonly center: Vec2;        // m
  readonly scale: number;       // m per CSS pixel
  readonly width: number; readonly height: number;  // CSS pixels
}

/** Position on the map, CSS pixels right and down from its corner. */
export function toScreen({ center, scale, width, height }: MapView, [east, north]: Vec2): [x: number, y: number] {
  return [width / 2 + (east - center[0]) / scale, height / 2 - (north - center[1]) / scale];
}

export function toGround({ center, scale, width, height }: MapView, x: number, y: number): [east: number, north: number] {
  return [center[0] + (x - width / 2) * scale, center[1] - (y - height / 2) * scale];
}

/** Changes the scale so that the point under (x, y) stays where it is. */
export function zoomAt(view: MapView, scale: number, x: number, y: number): MapView {
  const [east, north] = toGround(view, x, y);
  return { ...view, scale, center: [east - (x - view.width / 2) * scale, north + (y - view.height / 2) * scale] };
}

/** The scale at which a square with this side, m, just fits. */
export function scaleFor(size: number, width: number, height: number): number {
  return size / Math.min(width, height);
}

/** The smallest of 1, 2, 5, 10, 20, 50, ... that is not below `least`. */
export function roundStep(least: number): number {
  const power = 10 ** Math.floor(Math.log10(least));
  return power * ([1, 2, 5].find((factor) => factor * power >= least) ?? 10);
}

/** The multiples of `step` from `from` to `to`. */
export function multiples(step: number, from: number, to: number): number[] {
  const first = Math.ceil(from / step);
  const last = Math.floor(to / step);
  return Array.from({ length: Math.max(last - first + 1, 0) }, (_, i) => (first + i) * step);
}
