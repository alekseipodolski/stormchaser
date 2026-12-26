import type { Vector3 } from 'three/webgpu';
import { at, ease } from '../atmosphere/numeric';
import type { SunPosition } from '../atmosphere/sun';
import type { Vec3 } from '../atmosphere/types';
import { cloudOptics } from '../config/cloud-drawing';
import { overcast } from '../config/overcast';
import { exposure as clearDay, opening as config } from '../config/sky';
import { cloudBox, cloudShape, cloudShapeAt } from '../storm/cloud';
import type { CloudFrame } from '../storm/cloud';
import type { StormRun } from '../storm/moment';
import type { Cloud } from './cloud';
import { directions, reflection } from './cloud-light';
import { fromScene } from './coordinates';
import type { Sky } from './sky';

// The exposure under the cloud, docs/SPEC.md section 10. It is computed from the light that falls around the camera and never
// from the picture: so it is the same in every run, does not wait for the GPU, and does not change when the camera turns.

const { exp, hypot, max, min } = Math;

const shape = new Float64Array(6);

/**
 * Optical thickness of the cloud from a place in a direction, a unit vector. The surface is taken without its lumps and is
 * blurred over a step, so that the result changes smoothly with the place.
 */
function thickness(frame: CloudFrame, box: { from: Vec3; to: Vec3 }, from: Vec3, direction: Vec3, steps: number): number {
  let [near, far] = [0, Infinity];
  for (const axis of [0, 1, 2] as const) {
    const way = Math.abs(direction[axis]) < 1e-6 ? 1e-6 : direction[axis];
    const [a, b] = [(box.from[axis] - from[axis]) / way, (box.to[axis] - from[axis]) / way];
    near = max(near, min(a, b));
    far = min(far, max(a, b));
  }
  if (!(far > near)) return 0;
  const step = (far - near) / steps;
  let sum = 0;
  for (let i = 0; i < steps; i++) {
    const way = near + (i + 0.5) * step;
    cloudShapeAt(frame, from[0] + direction[0] * way, from[1] + direction[1] * way, from[2] + direction[2] * way, shape);
    const surface = at(shape, cloudShape.distance);
    sum += at(shape, cloudShape.density) * ease((step / 2 - surface) / (at(shape, cloudShape.edge) + step));
  }
  return sum * step * cloudOptics.extinction;
}

const passing = (depth: number) => 1 / (1 + reflection * depth);

/** Places around the camera, m. The mean over them changes slowly where the shadow has an edge. */
const around = [
  [0, 0] as const,
  ...Array.from({ length: config.ring.places }, (_, i) => {
    const angle = 2 * Math.PI * i / config.ring.places;
    return [config.ring.radius * Math.sin(angle), config.ring.radius * Math.cos(angle)] as const;
  }),
];

/**
 * Share of the light of a clear day that reaches the surroundings of a place, 0..1. `sunPart` is how much of that light comes
 * straight from the sun. The place is relative to the ground, like the frame.
 */
export function lightShare(frame: CloudFrame, [east, north, up]: Vec3, sun: SunPosition, sunPart: number): number {
  const box = cloudBox(frame);
  const flat = Math.cos(sun.apparentElevation);
  const toSun: Vec3 = [Math.sin(sun.azimuth) * flat, Math.cos(sun.azimuth) * flat, Math.sin(sun.apparentElevation)];
  let sum = 0;
  for (const [x, y] of around) {
    const place: Vec3 = [east + x, north + y, up];
    if (sunPart > 0) sum += sunPart * passing(thickness(frame, box, place, toSun, config.sunSteps));
    for (const { x: dx, y: dy, up: dz, share } of directions) {
      sum += (1 - sunPart) * share * passing(thickness(frame, box, place, [dx, dy, dz], config.skySteps));
    }
  }
  return min(sum / around.length, 1); // the sum may be more by a rounding error
}

/** What the exposure of a clear day is multiplied by, 1 or more. `level` is the light of that day on the ground, klx. */
export function openingFor(share: number, level: number): number {
  const { darkest } = clearDay;
  const lit = max(share * level, darkest) / max(level, darkest); // at night it stays dark, as without the cloud
  return max(config.from / lit, 1) ** config.adaptation;
}

/** What the light depends on in one frame. */
export interface Surroundings {
  readonly run: StormRun;
  readonly time: number;            // of the storm, s
  readonly place: Vec3;             // of the camera
  readonly sun: SunPosition;        // `Sky.setTime` makes a new object
}

/** Follows the light with a delay, in steps of the logarithm like the eye. */
export class Adaptation {
  #opening = 1;
  #last: Surroundings | null = null;

  /**
   * The opening for this frame, `seconds` after the previous one. A fast storm is followed in its own time, so it looks the
   * same at every speed. It changes at once in the first frame, after a jump, and while the storm stands still: then the
   * picture depends only on the moment, the place and the sun.
   */
  follow(target: number, now: Surroundings, seconds: number): number {
    const last = this.#last;
    this.#last = now;
    const passed = last ? now.time - last.time : 0;
    const isNew = !last || last.run !== now.run || last.sun !== now.sun || passed <= 0 || passed > config.jumpTime
      || hypot(...now.place.map((x, i) => x - (last.place[i] ?? NaN))) > config.jumpDistance;
    if (isNew) this.#opening = target;
    else {
      const time = target > this.#opening ? config.time.toDark : config.time.toLight;
      this.#opening *= (target / this.#opening) ** (1 - exp(-max(passed, seconds) / time));
    }
    return this.#opening;
  }
}

/** The exposure of the picture: that of the sky, opened under the cloud. */
export class Exposure {
  readonly #sky: Sky;
  readonly #cloud: Cloud | null;
  readonly #adaptation = new Adaptation();

  constructor(sky: Sky, cloud: Cloud | null) {
    this.#sky = sky;
    this.#cloud = cloud;
  }

  /** What the light is multiplied by before the tone mapping. Call it once a frame with the time since the previous one, s. */
  follow(camera: Vector3, seconds: number): number {
    const shown = this.#cloud?.shown;
    if (!shown) return this.#sky.exposure;
    const { moment: { run, state: { time } }, frame, origin } = shown;
    const [east, north, up] = fromScene(camera);
    const place: Vec3 = [east + origin[0], north + origin[1], up];
    const [from, to] = overcast.edge.from;
    this.#sky.cover(1 - ease((hypot(place[0] - frame.pos[0], place[1] - frame.pos[1]) - from) / (to - from)));
    const { exposure, daylight: { level, sunPart }, sun } = this.#sky;
    const target = openingFor(lightShare(frame, place, sun, sunPart), level);
    return exposure * this.#adaptation.follow(target, { run, time, place, sun }, seconds);
  }
}
