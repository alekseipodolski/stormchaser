import type { CameraPose } from '../render/coordinates';

const degree = Math.PI / 180;

/**
 * `?camera=0,0,10000,270,-5` puts the camera of the ordinary page at a place, for pictures that can be repeated: east,
 * north and up in m, then the heading clockwise from north and the pitch up from the horizon in degrees. null without
 * five numbers.
 */
export function parseCamera(search: string): CameraPose | null {
  const parts = new URLSearchParams(search).get('camera')?.split(',') ?? [];
  const [east, north, up, heading, pitch] = parts.map((part) => part.trim() === '' ? NaN : Number(part));
  if (parts.length !== 5 || pitch === undefined || heading === undefined || up === undefined || north === undefined
    || east === undefined || ![east, north, up, heading, pitch].every(Number.isFinite)) return null;
  return { position: [east, north, up], heading: heading * degree, pitch: pitch * degree };
}
