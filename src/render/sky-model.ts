import { air, groundAlbedo, hazeDays, sun, tables } from '../config/sky';
import type { HazeOfDay } from '../config/sky';

// Scattering of sunlight in the clear air, on the CPU: Sébastien Hillaire, "A Scalable and Production Ready Sky and
// Atmosphere Rendering Technique", Computer Graphics Forum 39 (4), 2020, https://doi.org/10.1111/cgf.14050.
// The tables that never change are computed here, once. src/render/sky-nodes.ts has the same formulas for the GPU.
//
// A ray is given by the height of its start, `mu`, the sine of its elevation, `muSun`, the same for the sun, and `nu`,
// the cosine of the angle between the two. The planet is a sphere. Heights are kept instead of radii, because radii have
// an error of half a meter in the 32-bit numbers of the GPU.

const { cos, exp, max, min, PI, sqrt } = Math;
const { planetRadius: R, top, rayleigh, ozone } = air;

export type Rgb = [red: number, green: number, blue: number];
const channels = [0, 1, 2] as const;

/** The square of the longest way through the air from the ground, along the horizon. */
const longest = top * (2 * R + top);
/** Square of the distance to the horizon. */
const horizonSquared = (height: number) => height * (2 * R + height);

/** Sine of the elevation of the horizon: 0 at the ground, negative above it. */
export const horizonSine = (height: number) => -sqrt(horizonSquared(height)) / (R + height);

/** Distance to the top of the atmosphere. */
export function distanceToTop(height: number, mu: number): number {
  const b = (R + height) * mu;
  return sqrt(b * b + longest - horizonSquared(height)) - b;
}

/** Distance to the ground, or null if the ray misses it. */
export function distanceToGround(height: number, mu: number): number | null {
  const b = (R + height) * mu;
  const d = b * b - horizonSquared(height);
  return mu >= 0 || d < 0 ? null : horizonSquared(height) / (sqrt(d) - b);
}

// Densities relative to the greatest one, for heights from 0 up. The loops below call these millions of times when the
// page opens, so they create no objects.
const airDensity = (height: number) => exp(-height / rayleigh.scaleHeight);
const ozoneDensity = (height: number) => max(1 - Math.abs(height - ozone.height) / ozone.halfWidth, 0);

export const rayleighPhase = (nu: number) => 3 / (16 * PI) * (1 + nu * nu);

/** Cornette and Shanks (1992), section 3 of the paper. */
export function hazePhase(nu: number, g: number): number {
  return 3 / (8 * PI) * (1 - g * g) * (1 + nu * nu) / ((2 + g * g) * (1 + g * g - 2 * g * nu) ** 1.5);
}

/** Share of the light that is left after a distance along a ray, by direct summation. */
export function transmittanceAlong(haze: HazeOfDay, height: number, mu: number, distance: number, steps: number): Rgb {
  let [clear, hazy, ozonic] = [0, 0, 0];
  let near = 0;
  for (let i = 1; i <= steps; i++) {
    // Shorter steps near the start, where the air is usually denser.
    const far = distance * (i / steps) ** 2;
    const h = max(heightAlong(height, mu, (near + far) / 2), 0);
    clear += airDensity(h) * (far - near);
    hazy += exp(-h / haze.scaleHeight) * (far - near);
    ozonic += ozoneDensity(h) * (far - near);
    near = far;
  }
  const passed = (c: 0 | 1 | 2) =>
    exp(-clear * rayleigh.scattering[c] - hazy * (haze.scattering + haze.absorption) - ozonic * ozone.absorption[c]);
  return [passed(0), passed(1), passed(2)];
}

function heightAlong(height: number, mu: number, t: number): number {
  const r = R + height;
  const change = t * t + 2 * r * mu * t;
  return (horizonSquared(height) + change) / (sqrt(r * r + change) + R);
}

/** Colors on a grid, four numbers per point as textures want them, row by row. */
export interface Table {
  readonly width: number;
  readonly height: number;
  readonly data: Float32Array;
}

/** Reads a table between its points. `x` and `y` go from 0 at the first point to 1 at the last one. */
function read({ width, height, data }: Table, x: number, y: number, out: Rgb): Rgb {
  const px = min(max(x, 0), 1) * (width - 1);
  const py = min(max(y, 0), 1) * (height - 1);
  const i = min(px | 0, width - 2);
  const j = min(py | 0, height - 2);
  const fx = px - i;
  const fy = py - j;
  const at = 4 * (j * width + i);
  for (let k = 0; k < 3; k++) {
    const c = k as 0 | 1 | 2;
    const below = (data[at + c] ?? 0) * (1 - fx) + (data[at + 4 + c] ?? 0) * fx;
    const above = (data[at + 4 * width + c] ?? 0) * (1 - fx) + (data[at + 4 * width + 4 + c] ?? 0) * fx;
    out[c] = below * (1 - fy) + above * fy;
  }
  return out;
}

/**
 * How much light passes from the edge of the atmosphere to a height, for rays that miss the ground. The coordinates are
 * those of Bruneton and Neyret (2008), section 4: `x` the distance to the edge, `y` the distance to the horizon.
 */
function buildTransmittance(haze: HazeOfDay): Table {
  const { width, height: rows, steps } = tables.transmittance;
  const data = new Float32Array(4 * width * rows);
  for (let j = 0; j < rows; j++) {
    const horizon = sqrt(longest) * j / (rows - 1);
    const height = sqrt(horizon * horizon + R * R) - R;
    const [shortest, farthest] = [top - height, horizon + sqrt(longest)];
    for (let i = 0; i < width; i++) {
      const d = shortest + (farthest - shortest) * i / (width - 1);
      const mu = d === 0 ? 1 : (longest - horizon * horizon - d * d) / (2 * (R + height) * d);
      data.set([...transmittanceAlong(haze, height, min(mu, 1), d, steps), 1], 4 * (j * width + i));
    }
  }
  return { width, height: rows, data };
}

function readTransmittance(table: Table, height: number, mu: number, out: Rgb): Rgb {
  const horizon = sqrt(horizonSquared(height));
  const [shortest, farthest] = [top - height, horizon + sqrt(longest)];
  const d = distanceToTop(height, max(mu, horizonSine(height)));
  return read(table, (d - shortest) / (farthest - shortest), horizon / sqrt(longest), out);
}

/** Share of the disc of the sun above the horizon, roughly: the edge is smooth instead of round. */
function sunShare(height: number, muSun: number): number {
  const x = min(max((muSun - horizonSine(height)) / (2 * sun.angularRadius) + 0.5, 0), 1);
  return x * x * (3 - 2 * x);
}

/**
 * Coordinates of the tables that depend on the height and the sun: finer near the ground and with the sun near the
 * horizon, where the light changes fastest. `x` is 0.5 with the sun at the horizon.
 */
const sunX = (muSun: number) => 0.5 + 0.5 * Math.sign(muSun) * sqrt(Math.abs(muSun));
const heightY = (height: number) => sqrt(min(max(height, 0) / top, 1));
const sunFromX = (x: number) => (2 * x - 1) * Math.abs(2 * x - 1);
const heightFromY = (y: number) => y * y * top;

/** With the sun lower than this no part of the atmosphere is lit, and the tables stay 0. */
const darkSun = horizonSine(top) - 0.05;

export interface SkyTables {
  /** What the tables were computed for. */
  readonly haze: HazeOfDay;
  readonly transmittance: Table;
  /** Light scattered more than once, the same in all directions, per unit of sunlight, 1/sr. */
  readonly scattering: Table;
  /**
   * Light of the sky on a level surface per unit of sunlight. The lower half of the rows is for a surface facing up,
   * the upper half for one facing down, which is lit by the ground and by the air below it.
   */
  readonly ambient: Table;
}

interface Scattered {
  readonly light: Rgb;
  readonly transmittance: Rgb;
  /** Share of the light around the ray that would be scattered into it, f_ms in the paper. */
  readonly transfer: Rgb;
}

/**
 * Light scattered into a ray and what is left of the light at its end, by summation along the ray. Without `multiple`
 * it is single scattering with equal light in all directions, as in section 5.5.3 of the paper.
 */
function integrate(
  haze: HazeOfDay,
  transmittance: Table,
  multiple: Table | null,
  { height, mu, muSun, nu, distance, steps }: Ray & { distance: number; steps: number },
): Scattered {
  const light: Rgb = [0, 0, 0];
  const through: Rgb = [1, 1, 1];
  const transfer: Rgb = [0, 0, 0];
  const direct: Rgb = [0, 0, 0];
  const diffuse: Rgb = [0, 0, 0];
  const uniform = 1 / (4 * PI);
  const [phaseR, phaseH] = multiple ? [rayleighPhase(nu), hazePhase(nu, haze.asymmetry)] : [uniform, uniform];
  const hazeExtinction = haze.scattering + haze.absorption;
  for (let i = 0; i < steps; i++) {
    const near = distance * (i / steps) ** 2;
    const far = distance * ((i + 1) / steps) ** 2;
    const t = (near + far) / 2;
    const h = max(heightAlong(height, mu, t), 0);
    const muSunHere = ((R + height) * muSun + t * nu) / (R + h);
    const clear = airDensity(h);
    const hazy = exp(-h / haze.scaleHeight);
    const ozonic = ozoneDensity(h);
    const sh = hazy * haze.scattering;
    const share = sunShare(h, muSunHere);
    readTransmittance(transmittance, h, muSunHere, direct);
    if (multiple) read(multiple, sunX(muSunHere), heightY(h), diffuse);
    for (let k = 0; k < 3; k++) {
      const c = k as 0 | 1 | 2;
      const sr = clear * rayleigh.scattering[c];
      const source = share * direct[c] * (sr * phaseR + sh * phaseH) + diffuse[c] * (sr + sh);
      const loss = sr + hazy * hazeExtinction + ozonic * ozone.absorption[c];
      const passed = exp(-loss * (far - near));
      const weight = through[c] * (1 - passed) / loss;
      light[c] += source * weight;
      transfer[c] += (sr + sh) * weight;
      through[c] *= passed;
    }
  }
  return { light, transmittance: through, transfer };
}

export interface Ray {
  /** m above the ground. */
  readonly height: number;
  /** Sine of the elevation of the ray. */
  readonly mu: number;
  /** Sine of the elevation of the sun. */
  readonly muSun: number;
  /** Cosine of the angle between the ray and the sun. */
  readonly nu: number;
}

/** Directions evenly spread over the sphere or one half of it. The other side of the sun gives the same light. */
function directions(muSun: number, from: number, to: number, zeniths: number): Pick<Ray, 'mu' | 'nu'>[] {
  const { azimuths } = tables.scattering;
  return Array.from({ length: zeniths * azimuths }, (_, k) => {
    const mu = from + (to - from) * (Math.floor(k / azimuths) + 0.5) / zeniths;
    const azimuth = PI * (k % azimuths + 0.5) / azimuths;
    return { mu, nu: mu * muSun + sqrt((1 - mu * mu) * max(1 - muSun * muSun, 0)) * cos(azimuth) };
  });
}

/** Light that the ground sends back in all directions, 1/sr, per unit of sunlight, with the light of the sky on it. */
function groundLight(transmittance: Table, muSun: number, sky: Rgb): Rgb {
  const direct = readTransmittance(transmittance, 0, muSun, [0, 0, 0]);
  const share = sunShare(0, muSun) * max(muSun, 0);
  return channels.map((c) => groundAlbedo[c] / PI * (share * direct[c] + sky[c])) as Rgb;
}

/** Equations 5 to 10 of the paper: the second scattering exactly, all later ones as a geometric series. */
function buildScattering(haze: HazeOfDay, transmittance: Table): Table {
  const { width, height: rows, steps, zeniths } = tables.scattering;
  const data = new Float32Array(4 * width * rows);
  for (let i = 0; i < width; i++) {
    const muSun = sunFromX(i / (width - 1));
    if (muSun < darkSun) continue;
    const rays = directions(muSun, -1, 1, zeniths);
    const ground = groundLight(transmittance, muSun, [0, 0, 0]);
    for (let j = 0; j < rows; j++) {
      const height = heightFromY(j / (rows - 1));
      const second: Rgb = [0, 0, 0];
      const transfer: Rgb = [0, 0, 0];
      for (const ray of rays) {
        const toGround = distanceToGround(height, ray.mu);
        const distance = toGround ?? distanceToTop(height, ray.mu);
        const result = integrate(haze, transmittance, null, { height, muSun, ...ray, distance, steps });
        for (const c of channels) {
          second[c] += (result.light[c] + (toGround === null ? 0 : ground[c] * result.transmittance[c])) / rays.length;
          transfer[c] += result.transfer[c] / rays.length;
        }
      }
      data.set([...channels.map((c) => second[c] / (1 - transfer[c])), 1], 4 * (j * width + i));
    }
  }
  return { width, height: rows, data };
}

function buildAmbient(haze: HazeOfDay, transmittance: Table, scattering: Table): Table {
  const { width, height: levels, steps, zeniths } = tables.scattering;
  const data = new Float32Array(4 * width * levels * 2);
  for (let i = 0; i < width; i++) {
    const muSun = sunFromX(i / (width - 1));
    if (muSun < darkSun) continue;
    let ground: Rgb = [0, 0, 0];
    for (const [half, from, to] of [[0, 0, 1], [1, -1, 0]] as const) {
      const rays = directions(muSun, from, to, zeniths);
      for (let j = 0; j < levels; j++) {
        const height = heightFromY(j / (levels - 1));
        const sum: Rgb = [0, 0, 0];
        for (const ray of rays) {
          const toGround = distanceToGround(height, ray.mu);
          const distance = toGround ?? distanceToTop(height, ray.mu);
          const { light, transmittance: through } = distance === 0 ? { light: [0, 0, 0], transmittance: [1, 1, 1] } as const
            : integrate(haze, transmittance, scattering, { height, muSun, ...ray, distance, steps });
          for (const c of channels) {
            const radiance = light[c] + (toGround === null ? 0 : ground[c] * through[c]);
            sum[c] += radiance * Math.abs(ray.mu) * 2 * PI / rays.length;
          }
        }
        if (half === 0 && j === 0) ground = groundLight(transmittance, muSun, sum);
        data.set([...sum, 1], 4 * ((half * levels + j) * width + i));
      }
    }
  }
  return { width, height: levels * 2, data };
}

export function buildSkyTables(haze: HazeOfDay = hazeDays.clear): SkyTables {
  const transmittance = buildTransmittance(haze);
  const scattering = buildScattering(haze, transmittance);
  return { haze, transmittance, scattering, ambient: buildAmbient(haze, transmittance, scattering) };
}

/** The tables are for sunlight of the strength 1. This turns their values into klx or kcd/m². */
const inKilolux = (color: Rgb) => channels.map((c) => color[c] * sun.color[c] * sun.illuminance) as Rgb;

/** Sunlight on a surface facing the sun, klx, in clear air. */
export function sunlight({ transmittance }: SkyTables, height: number, muSun: number): Rgb {
  const share = sunShare(height, muSun);
  const direct = readTransmittance(transmittance, height, muSun, [0, 0, 0]);
  return inKilolux([direct[0] * share, direct[1] * share, direct[2] * share]);
}

/** Light of the clear sky on a level surface facing up, and of the ground and the air on one facing down, klx. */
export function ambientLight({ ambient }: SkyTables, height: number, muSun: number): { above: Rgb; below: Rgb } {
  const { width, height: rows, data } = ambient;
  const half = (index: 0 | 1): Table => ({ width, height: rows / 2, data: data.subarray(index * data.length / 2, (index + 1) * data.length / 2) });
  const at = (index: 0 | 1) => inKilolux(read(half(index), sunX(muSun), heightY(height), [0, 0, 0]));
  return { above: at(0), below: at(1) };
}

/** Light that comes along a ray, kcd/m², and the share of the light from its end that arrives. For checks of the GPU. */
export function lightAlong(sky: SkyTables, ray: Ray, distance: number, steps: number): { light: Rgb; transmittance: Rgb } {
  const { light, transmittance } = integrate(sky.haze, sky.transmittance, sky.scattering, { ...ray, distance, steps });
  return { light: inKilolux(light), transmittance };
}

/** Light of the clear sky in a direction without the disc of the sun, or of the ground below the horizon, kcd/m². */
export function skyLight(sky: SkyTables, ray: Ray, steps: number): Rgb {
  const toGround = distanceToGround(ray.height, ray.mu);
  const { light, transmittance } = lightAlong(sky, ray, toGround ?? distanceToTop(ray.height, ray.mu), steps);
  if (toGround === null) return light;
  const muSunThere = ((R + ray.height) * ray.muSun + toGround * ray.nu) / R;
  const direct = sunlight(sky, 0, muSunThere);
  const { above } = ambientLight(sky, 0, muSunThere);
  return channels.map((c) => light[c]
    + groundAlbedo[c] / PI * (direct[c] * max(muSunThere, 0) + above[c]) * transmittance[c]) as Rgb;
}

/**
 * How much sunlight the air at a height scatters once, for one unit of light that was scattered before: `clear` by the molecules and `hazy`
 * by the haze, both still without their phase functions, in luminance. s = clear * rayleighPhase + hazy * hazePhase gives the share
 * s / (1 + s) of the light of this air that a shadow takes away.
 */
export function scatteredOnce({ haze, transmittance, scattering }: SkyTables, height: number, muSun: number): { clear: number; hazy: number } {
  const direct = readTransmittance(transmittance, height, muSun, [0, 0, 0]);
  const diffuse = read(scattering, sunX(muSun), heightY(height), [0, 0, 0]);
  const sh = haze.scattering * exp(-height / haze.scaleHeight);
  const sr = channels.map((c) => airDensity(height) * rayleigh.scattering[c]) as Rgb;
  const sum = (part: (c: 0 | 1 | 2) => number) => luminance(inKilolux(channels.map(part) as Rgb));
  const before = sum((c) => diffuse[c] * (sr[c] + sh));
  if (before <= 0) return { clear: 0, hazy: 0 };
  const share = sunShare(height, muSun) / before;
  return { clear: share * sum((c) => direct[c] * sr[c]), hazy: share * sum((c) => direct[c] * sh) };
}

/** Cosine of the angle between two directions given by the sines of their elevations and their difference in azimuth. */
export const angleCosine = (mu: number, muSun: number, azimuth: number) =>
  mu * muSun + sqrt((1 - mu * mu) * (1 - muSun * muSun)) * cos(azimuth);

/** Rec. 709: the brightness that the eye sees, in the unit of the color. */
export const luminance = ([red, green, blue]: Readonly<Rgb>) => 0.2126 * red + 0.7152 * green + 0.0722 * blue;
