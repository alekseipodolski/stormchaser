import { Vector3 } from 'three/webgpu';
import { uniform } from 'three/tsl';
import { ease } from '../atmosphere/numeric';
import { dullTeal, moods } from '../config/mood';
import type { Color, Mood } from '../config/mood';
import { luminance } from './sky-model';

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
    sun: { strength: mix(a.sun.strength, b.sun.strength), tint: colors(a.sun.tint, b.sun.tint) },
    funnel: mix(a.funnel, b.funnel),
    field: mix(a.field, b.field),
    picture: {
      contrast: mix(a.picture.contrast, b.picture.contrast),
      pale: mix(a.picture.pale, b.picture.pale), shadows: colors(a.picture.shadows, b.picture.shadows), lights: colors(a.picture.lights, b.picture.lights),
    },
  };
}

/** `mood` with the colors of the proposal `dullTeal`, for a height of the sun in degrees and the CAPE of the day in J/kg. */
export function dullMood(mood: Mood, elevation: number, cape: number): Mood {
  const { strong, weak, cape: [least, most], from: [low, high] } = dullTeal;
  const strength = ease((cape - least) / (most - least));
  const share = ease((elevation - low) / (high - low));
  const bright = luminance(mood.shade.color);
  const toward = (now: number, forWeak: number, forStrong: number) => now + (forWeak + (forStrong - forWeak) * strength - now) * share;
  const colors = (now: Color, a: Color, b: Color, scale = 1): Color =>
    [toward(now[0], a[0] * scale, b[0] * scale), toward(now[1], a[1] * scale, b[1] * scale), toward(now[2], a[2] * scale, b[2] * scale)];
  const { shade, picture } = mood;
  return {
    ...mood,
    shade: { ...shade, color: colors(shade.color, weak.color, strong.color, bright) },
    picture: { ...picture, pale: toward(picture.pale, weak.pale, strong.pale), shadows: colors(picture.shadows, weak.shadows, strong.shadows) },
  };
}

/** The mood of the picture as uniforms. `Sky` has it and sets it with the sun. */
export class MoodNodes {
  readonly shade = uniform(new Vector3());
  readonly own = uniform(1);
  /** Color of the light of the low sun times its strength. */
  readonly sun = uniform(new Vector3());
  readonly funnel = uniform(1);
  readonly field = uniform(1);
  readonly contrast = uniform(1);
  readonly pale = uniform(1);
  readonly shadows = uniform(new Vector3(1, 1, 1));
  readonly lights = uniform(new Vector3(1, 1, 1));

  #elevation = 0;
  #dullCape: number | null = null;

  /** Takes the colors of the proposal `dullTeal` for a day with this CAPE, J/kg. */
  makeDull(cape: number): void {
    if (cape === this.#dullCape) return;
    this.#dullCape = cape;
    this.set(this.#elevation);
  }

  /** `elevation` of the sun, radians. */
  set(elevation: number): void {
    this.#elevation = elevation;
    const degrees = elevation * 180 / Math.PI;
    const mood = moodAt(degrees);
    const { shade, sun, funnel, field, picture } = this.#dullCape === null ? mood : dullMood(mood, degrees, this.#dullCape);
    this.shade.value.fromArray(shade.color);
    this.own.value = shade.own;
    this.sun.value.fromArray(sun.tint).multiplyScalar(sun.strength);
    this.funnel.value = funnel;
    this.field.value = field;
    this.contrast.value = picture.contrast;
    this.pale.value = picture.pale;
    this.shadows.value.fromArray(picture.shadows);
    this.lights.value.fromArray(picture.lights);
  }
}
