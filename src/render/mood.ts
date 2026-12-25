import { Vector3 } from 'three/webgpu';
import { uniform } from 'three/tsl';
import { ease } from '../atmosphere/numeric';
import { moods } from '../config/mood';
import type { Color, Mood } from '../config/mood';

/** The mood for a height of the sun, degrees. It has no jumps and no corners. */
export function moodAt(elevation: number): Mood {
  const next = moods.findIndex(([from]) => from > elevation);
  const after = moods[next] ?? moods.at(-1);
  const before = next < 0 ? after : moods[next - 1] ?? after;
  if (!before || !after) throw new Error('There is no mood.');
  const share = before === after ? 0 : ease((elevation - before[0]) / (after[0] - before[0]));
  const [a, b] = [before[1], after[1]];
  const mix = (x: number, y: number) => x + (y - x) * share;
  const colors = (x: Color, y: Color): Color => [mix(x[0], y[0]), mix(x[1], y[1]), mix(x[2], y[2])];
  return {
    shade: { color: colors(a.shade.color, b.shade.color), own: mix(a.shade.own, b.shade.own) },
    funnel: colors(a.funnel, b.funnel),
    sun: { strength: mix(a.sun.strength, b.sun.strength), tint: colors(a.sun.tint, b.sun.tint) },
    picture: {
      pale: mix(a.picture.pale, b.picture.pale), shadows: colors(a.picture.shadows, b.picture.shadows), lights: colors(a.picture.lights, b.picture.lights),
    },
  };
}

/** The mood of the picture as uniforms. `Sky` has it and sets it with the sun. */
export class MoodNodes {
  readonly shade = uniform(new Vector3());
  readonly own = uniform(1);
  readonly funnel = uniform(new Vector3(1, 1, 1));
  /** Color of the light of the low sun times its strength. */
  readonly sun = uniform(new Vector3());
  readonly pale = uniform(1);
  readonly shadows = uniform(new Vector3(1, 1, 1));
  readonly lights = uniform(new Vector3(1, 1, 1));

  /** `elevation` of the sun, radians. */
  set(elevation: number): void {
    const { shade, funnel, sun, picture } = moodAt(elevation * 180 / Math.PI);
    this.shade.value.fromArray(shade.color);
    this.own.value = shade.own;
    this.funnel.value.fromArray(funnel);
    this.sun.value.fromArray(sun.tint).multiplyScalar(sun.strength);
    this.pale.value = picture.pale;
    this.shadows.value.fromArray(picture.shadows);
    this.lights.value.fromArray(picture.lights);
  }
}
