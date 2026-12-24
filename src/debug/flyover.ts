import { flyover as config } from '../config/benchmark';
import type { CameraPose } from '../render/coordinates';

const { cos, PI, sin } = Math;

/**
 * Camera of the benchmark at a moment of the flight, 0..1. The path is closed: 0 and 1 are the same point.
 * It depends on nothing else, so every machine sees the same pictures however many frames it draws.
 */
export function flyover(progress: number): CameraPose {
  const angle = 2 * PI * progress;
  const climb = (1 - cos(angle)) / 2; // 0 at the start, 1 halfway
  const { center: [east, north], radius, lowest, highest, lowPitch, highPitch } = config;
  return {
    // Starts at the south of the circle and goes counterclockwise. The height changes by equal factors in equal
    // steps of `climb`, so the flight spends time both near the ground and high above it.
    position: [
      east + radius * sin(angle),
      north - radius * cos(angle),
      lowest * (highest / lowest) ** climb,
    ],
    heading: PI / 2 - angle, // along the circle
    pitch: lowPitch + (highPitch - lowPitch) * climb,
  };
}

/** `?flyover=0.5` stops the camera of the ordinary page at this moment of the flight. null without a number in 0..1. */
export function parseFlyover(search: string): number | null {
  const text = new URLSearchParams(search).get('flyover');
  const progress = text ? Number(text) : NaN;
  return progress >= 0 && progress <= 1 ? progress : null;
}
