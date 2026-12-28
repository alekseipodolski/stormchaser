import { Vector3 } from 'three/webgpu';
import { uniform } from 'three/tsl';
import { ease, interpolate } from '../atmosphere/numeric';
import { dayColors, dusk, moods } from '../config/mood';
import type { Color, Mood } from '../config/mood';
import { luminance } from './sky-model';

/** The mood of the list for a height of the sun, degrees. */
function listedMood(elevation: number): Mood {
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

/** How far the dusk is, 0..1, see `dusk`, for a height of the sun in degrees. */
export const duskShare = (elevation: number): number => ease((dusk.sun[0] - elevation) / (dusk.sun[0] - dusk.sun[1]));

const glowHeights = Float64Array.from(dusk.glow.times, ([elevation]) => elevation);
const glowTimes = Float64Array.from(dusk.glow.times, ([, more]) => more);
const liftHeights = Float64Array.from(dusk.field, ([elevation]) => elevation);
const liftLogs = Float64Array.from(dusk.field, ([, times]) => Math.log(times));

/** `dusk.field` for a height of the sun in degrees. Its logarithm is linear in between, because the light falls like that too. */
export const fieldLift = (elevation: number): number => Math.exp(interpolate(elevation, liftHeights, liftLogs));

/** The mood for a height of the sun, degrees, and the CAPE of the day, J/kg. It has no jumps and no corners. */
export function moodAt(elevation: number, cape: number): Mood {
  const mood = listedMood(elevation);
  const { strong, weak, cape: [least, most], from: [low, high] } = dayColors;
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
  /** See `dusk`: times the light on the field, times the exposure, `dusk.glow`, how much more light comes up from the land to the storm, times the light in the body of the funnel, and how far `dusk.land` is. */
  readonly lift = uniform(1);
  exposure = 1;
  readonly glow = uniform(0);
  readonly fromLand = uniform(0);
  readonly body = uniform(1);
  readonly land = uniform(0);
  readonly contrast = uniform(1);
  readonly pale = uniform(1);
  readonly shadows = uniform(new Vector3(1, 1, 1));
  readonly lights = uniform(new Vector3(1, 1, 1));

  #elevation = 0;
  /** A strong day until a storm is shown. */
  #cape: number = dayColors.cape[1];

  /** `cape` of the day, J/kg. */
  setDay(cape: number): void {
    if (cape === this.#cape) return;
    this.#cape = cape;
    this.set(this.#elevation);
  }

  /** `elevation` of the sun, radians. */
  set(elevation: number): void {
    this.#elevation = elevation;
    const { shade, sun, funnel, field, picture } = moodAt(elevation * 180 / Math.PI, this.#cape);
    this.shade.value.fromArray(shade.color);
    this.own.value = shade.own;
    this.sun.value.fromArray(sun.tint).multiplyScalar(sun.strength);
    this.funnel.value = funnel;
    const degrees = elevation * 180 / Math.PI;
    const [lift, sunk] = [fieldLift(degrees), duskShare(degrees)];
    this.field.value = field;
    this.lift.value = lift;
    this.glow.value = interpolate(degrees, glowHeights, glowTimes);
    this.exposure = dusk.exposure ** sunk;
    this.fromLand.value = dusk.fromLand.share * (lift - 1);
    this.body.value = dusk.funnel ** sunk;
    this.land.value = sunk;
    this.contrast.value = picture.contrast;
    this.pale.value = picture.pale;
    this.shadows.value.fromArray(picture.shadows);
    this.lights.value.fromArray(picture.lights);
  }
}
