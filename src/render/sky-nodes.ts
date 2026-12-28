import { DataTexture, DataUtils, HalfFloatType, LinearFilter } from 'three/webgpu';
import type { Node, Texture, UniformNode } from 'three/webgpu';
import {
  asin, atan, exp, float, Fn, If, int, Loop, max, min, mix, sin, sqrt, step, texture, uniform, uv, vec2, vec3, vec4,
} from 'three/tsl';
import { dusk } from '../config/mood';
import { air, groundAlbedo, sun, tables } from '../config/sky';
import type { SkyTables, Table } from './sky-model';

// The formulas of src/render/sky-model.ts for the GPU, and the two tables that depend on the camera and the sun.
// Everything runs in fragment shaders, so WebGL 2 needs nothing special.

const { planetRadius: R, top, rayleigh, ozone } = air;
const longest = top * (2 * R + top);
const { PI } = Math;

const vector = (color: readonly [number, number, number]) => vec3(...color);
/** klx outside the atmosphere. The tables that never change are for light of the strength 1. */
export const solarLight = vector(sun.color).mul(sun.illuminance);

type Float = Node<'float'>;
type Color3 = Node<'vec3'>;

/** What the tables of the view are drawn for. */
export interface SkyState {
  /** m, height of the camera above the ground. */
  readonly height: UniformNode<'float', number>;
  /** Sine of the elevation of the sun. */
  readonly muSun: UniformNode<'float', number>;
}

/** Light that a stretch of air adds, kcd/m², and the share of the light from behind it that passes. */
export interface Haze {
  readonly light: Color3;
  readonly transmittance: Color3;
}

/** 16-bit numbers, because WebGL 2 does not have to interpolate 32-bit ones. */
const toHalves = ({ data }: Table) => Uint16Array.from(data, (value) => DataUtils.toHalfFloat(value));

function toTexture(table: Table): DataTexture {
  const { width, height } = table;
  const result = new DataTexture(toHalves(table), width, height, undefined, HalfFloatType);
  result.minFilter = LinearFilter;
  result.magFilter = LinearFilter;
  result.needsUpdate = true;
  return result;
}

/** Texture coordinate at which 0 and 1 are the centers of the first and the last texel. */
const inset = (x: Float, size: number) => x.saturate().mul((size - 1) / size).add(0.5 / size);
/** The inverse, for drawing a table. */
const outset = (x: Float, size: number) => x.sub(0.5 / size).mul(size / (size - 1)).saturate();

const horizonSquared = (height: Float) => height.mul(height.add(2 * R));
const horizonSine = (height: Float) => sqrt(horizonSquared(height)).div(height.add(R)).negate();
/** How far the horizon is below the level of the eye, radians. */
const horizonDip = (height: Float) => atan(sqrt(horizonSquared(height)).div(R));

const distanceToTop = (height: Float, mu: Float) => {
  const b = height.add(R).mul(mu);
  return sqrt(b.mul(b).add(longest).sub(horizonSquared(height))).sub(b);
};
/** For rays that hit the ground. */
const distanceToGround = (height: Float, mu: Float) => {
  const b = height.add(R).mul(mu);
  return horizonSquared(height).div(sqrt(max(b.mul(b).sub(horizonSquared(height)), 0)).sub(b));
};

const angleCosine = (mu: Float, muSun: Float, cosAzimuth: Float) =>
  mu.mul(muSun).add(sqrt(max(mu.mul(mu).oneMinus().mul(muSun.mul(muSun).oneMinus()), 0)).mul(cosAzimuth));

const rayleighPhase = (nu: Float) => nu.mul(nu).add(1).mul(3 / (16 * PI));
const hazePhase = (nu: Float, g: Float) => {
  const square = g.mul(g);
  return nu.mul(nu).add(1).mul(3 / (8 * PI)).mul(square.oneMinus()).div(square.add(2)).div(square.add(1).sub(nu.mul(g).mul(2)).pow(1.5));
};

/** Coordinates of the tables that depend on the height and the sun, as in the model. */
const sunX = (muSun: Float) => muSun.sign().mul(sqrt(muSun.abs())).mul(0.5).add(0.5);
const heightY = (height: Float) => sqrt(height.div(top).saturate());

/** Reads the tables that never change. `muSun` is the sine of the elevation of the sun, in SkyState or elsewhere. */
export function createSkyReaders(source: SkyTables) {
  const transmittanceTable = toTexture(source.transmittance);
  const scatteringTable = toTexture(source.scattering);
  const ambientTable = toTexture(source.ambient);

  const transmittance = (height: Float, mu: Float): Color3 => {
    const { width, height: rows } = source.transmittance;
    const horizon = sqrt(horizonSquared(height));
    const shortest = height.oneMinus().add(top - 1);
    const d = distanceToTop(height, max(mu, horizonSine(height)));
    const x = d.sub(shortest).div(horizon.add(Math.sqrt(longest)).sub(shortest));
    return texture(transmittanceTable, vec2(inset(x, width), inset(horizon.div(Math.sqrt(longest)), rows))).level(int(0)).rgb;
  };
  const scattering = (height: Float, muSun: Float): Color3 => {
    const { width, height: rows } = source.scattering;
    return texture(scatteringTable, vec2(inset(sunX(muSun), width), inset(heightY(height), rows))).level(int(0)).rgb;
  };
  const ambient = (height: Float, muSun: Float, side: 'above' | 'below'): Color3 => {
    const { width, height: rows } = source.ambient;
    const y = inset(heightY(height), rows / 2).mul(0.5).add(side === 'above' ? 0 : 0.5);
    return texture(ambientTable, vec2(inset(sunX(muSun), width), y)).level(int(0)).rgb;
  };
  /** Per unit of sunlight outside the atmosphere. */
  const sunlight = (height: Float, muSun: Float): Color3 => {
    const share = muSun.sub(horizonSine(height)).div(2 * sun.angularRadius).add(0.5).saturate();
    return transmittance(height, muSun).mul(share.mul(share).mul(share.mul(-2).add(3)));
  };
  const haze = {
    scattering: uniform(source.haze.scattering), absorption: uniform(source.haze.absorption),
    scaleHeight: uniform(source.haze.scaleHeight), asymmetry: uniform(source.haze.asymmetry),
  };
  /** Changes to the tables of another day. They have the same sizes. */
  const setTables = (tablesOfDay: SkyTables): void => {
    for (const name of ['scattering', 'absorption', 'scaleHeight', 'asymmetry'] as const) haze[name].value = tablesOfDay.haze[name];
    for (const [into, table] of [
      [transmittanceTable, tablesOfDay.transmittance], [scatteringTable, tablesOfDay.scattering], [ambientTable, tablesOfDay.ambient],
    ] as const) {
      into.image.data = toHalves(table);
      into.needsUpdate = true;
    }
  };
  return { haze, setTables, transmittance, scattering, ambient, sunlight };
}

export type SkyReaders = ReturnType<typeof createSkyReaders>;


interface Ray { height: Float; mu: Float; muSun: Float; nu: Float }

/** Goes along a ray in steps that grow quadratically, as in the model. Has to be called inside `Fn`. */
function march(
  { height, mu }: Ray, distance: Float, steps: number, visit: (height: Float, way: Float, length: Float) => void,
): void {
  const r = height.add(R).toVar();
  Loop({ start: int(0), end: int(steps), type: 'int' }, ({ i }) => {
    const near = float(i).div(steps);
    const far = float(i).add(1).div(steps);
    const [a, b] = [distance.mul(near).mul(near), distance.mul(far).mul(far)];
    const t = a.add(b).mul(0.5).toVar();
    const change = t.mul(t).add(r.mul(mu).mul(t).mul(2));
    const h = max(horizonSquared(height).add(change).div(sqrt(r.mul(r).add(change)).add(R)), 0).toVar();
    visit(h, t, b.sub(a));
  });
}

/** What the air does to light per meter at a height. */
function medium(haze: SkyReaders['haze'], h: Float) {
  const scatteredR = vector(rayleigh.scattering).mul(exp(h.div(-rayleigh.scaleHeight))).toVar();
  const hazeDensity = exp(h.div(haze.scaleHeight).negate()).toVar();
  const ozoneDensity = max(h.sub(ozone.height).abs().div(ozone.halfWidth).oneMinus(), 0);
  return {
    scatteredR,
    scatteredH: hazeDensity.mul(haze.scattering).toVar(),
    loss: scatteredR.add(hazeDensity.mul(haze.scattering.add(haze.absorption)))
      .add(vector(ozone.absorption).mul(ozoneDensity)).toVar(),
  };
}

/** `integrate` of the model. Has to be called inside `Fn`. */
function integrate(read: SkyReaders, ray: Ray, distance: Float, steps: number): Haze {
  const { height, muSun, nu } = ray;
  const light = vec3(0).toVar();
  const through = vec3(1).toVar();
  const phaseR = rayleighPhase(nu).toVar();
  const phaseH = hazePhase(nu, read.haze.asymmetry).toVar();
  const r = height.add(R).toVar();
  march(ray, distance, steps, (h, t, length) => {
    const muSunHere = r.mul(muSun).add(t.mul(nu)).div(h.add(R)).toVar();
    const { scatteredR, scatteredH, loss } = medium(read.haze, h);
    const source = read.sunlight(h, muSunHere).mul(scatteredR.mul(phaseR).add(scatteredH.mul(phaseH)))
      .add(read.scattering(h, muSunHere).mul(scatteredR.add(scatteredH)));
    const passed = exp(loss.mul(length).negate()).toVar();
    light.addAssign(source.mul(through).mul(passed.oneMinus()).div(loss));
    through.mulAssign(passed);
  });
  return { light: light.mul(solarLight), transmittance: through };
}

// Both tables have the direction relative to the sun across, as sin(azimuth / 2), because the two sides of the sun look
// the same. Upwards they have the root of the angle to the horizon, as in section 5.3 of the paper.

const acrossSky = (cosAzimuth: Float) => sqrt(cosAzimuth.oneMinus().mul(0.5).saturate());
const cosineAcross = (x: Float) => x.mul(x).mul(-2).add(1);

/** Direction of a point of a table: `side` is 1 above the horizon and 0 below it, `s` goes from the horizon to the pole. */
const elevationAt = (dip: Float, side: Float, s: Float) =>
  s.mul(s).mul(mix(dip.sub(PI / 2), dip.add(PI / 2), side)).sub(dip);
const fromHorizon = (dip: Float, side: Float, elevation: Float) =>
  sqrt(elevation.add(dip).div(mix(dip.sub(PI / 2), dip.add(PI / 2), side)).saturate());

/**
 * Color of the table of the sky: the light from every direction without the disc of the sun, kcd/m². The fourth value is not physical: what the light
 * is multiplied by where it is drawn, 1 or at the horizon toward the sun more by `glow`, see `dusk.glow`.
 */
export function drawSkyView(read: SkyReaders, { height, muSun }: SkyState, glow: Float = float(0)): Node<'vec4'> {
  const { width, height: rows, steps } = tables.view;
  return Fn(() => {
    const dip = horizonDip(height).toVar();
    const cosAzimuth = cosineAcross(outset(uv().x, width)).toVar();
    // The halves do not share a texel, so that the horizon stays sharp.
    const isSky = step(0.5, uv().y).toVar();
    const s = mix(outset(uv().y.mul(2), rows / 2).oneMinus(), outset(uv().y.mul(2).sub(1), rows / 2), isSky);
    const elevation = elevationAt(dip, isSky, s).toVar();
    const mu = sin(elevation).toVar();
    const nu = angleCosine(mu, muSun, cosAzimuth).toVar();
    const distance = mix(distanceToGround(height, mu), distanceToTop(height, mu), isSky).toVar();
    const { light, transmittance } = integrate(read, { height, mu, muSun, nu }, distance, steps);
    const muSunThere = height.add(R).mul(muSun).add(distance.mul(nu)).div(R).toVar();
    const onGround = read.sunlight(float(0), muSunThere).mul(max(muSunThere, 0))
      .add(read.ambient(float(0), muSunThere, 'above'));
    const ground = onGround.mul(vector(groundAlbedo)).mul(solarLight).div(PI).mul(transmittance);
    const { height: low, azimuths } = dusk.glow;
    const more = glow.mul(exp(elevation.max(0).mul(-180 / PI / low))).mul(cosAzimuth.smoothstep(...azimuths)).mul(isSky).add(1);
    return vec4(light.add(ground.mul(isSky.oneMinus())), more);
  })();
}

/** Reads the table of the sky, all four values. `elevation` in radians. */
export function readSkyView(view: Texture, height: Float, elevation: Float, cosAzimuth: Float): Node<'vec4'> {
  const { width, height: rows } = tables.view;
  const dip = horizonDip(height);
  const isSky = step(dip.negate(), elevation);
  const s = fromHorizon(dip, isSky, elevation);
  const y = mix(inset(s.oneMinus(), rows / 2).mul(0.5), inset(s, rows / 2).mul(0.5).add(0.5), isSky);
  return texture(view, vec2(inset(acrossSky(cosAzimuth), width), y)).level(int(0));
}

const slices = tables.haze.columns * tables.haze.rows;

/** Size of the table of the haze: the tiles with the light, and above them the tiles with the transmittance. */
export const hazeSize = {
  width: tables.haze.width * tables.haze.columns,
  height: tables.haze.height * tables.haze.rows * 2,
};

/** Color of the table of the haze: the air from the camera to every distance in every direction. */
export function drawHaze(read: SkyReaders, { height, muSun }: SkyState): Node<'vec4'> {
  const { width, height: rows, columns, rows: tileRows, steps, range } = tables.haze;
  return Fn(() => {
    const tile = uv().mul(vec2(columns, tileRows * 2)).toVar();
    const inTile = tile.fract();
    const row = tile.y.floor().toVar();
    const slice = row.mod(tileRows).mul(columns).add(tile.x.floor());
    const share = slice.div(slices - 1);
    const distance = share.mul(share).mul(range).toVar();

    const dip = horizonDip(height).toVar();
    const y = outset(inTile.y, rows).mul(2).sub(1).toVar();
    const elevation = elevationAt(dip, step(0, y), y.abs());
    const mu = sin(elevation).toVar();
    const nu = angleCosine(mu, muSun, cosineAcross(outset(inTile.x, width))).toVar();
    const ray = { height, mu, muSun, nu };
    const color = vec3(0).toVar();
    If(row.lessThan(tileRows), () => {
      color.assign(integrate(read, ray, distance, steps).light);
    }).Else(() => {
      const depth = vec3(0).toVar();
      march(ray, distance, steps, (h, _, length) => depth.addAssign(medium(read.haze, h).loss.mul(length)));
      color.assign(exp(depth.negate()));
    });
    return vec4(color, 1);
  })();
}

/** Reads the table of the haze. */
export function readHaze(table: Texture, height: Float, elevation: Float, cosAzimuth: Float, distance: Float): Haze {
  const { width, height: rows, columns, rows: tileRows, range } = tables.haze;
  const dip = horizonDip(height);
  const side = step(dip.negate(), elevation);
  const y = fromHorizon(dip, side, elevation).mul(side.mul(2).sub(1)).mul(0.5).add(0.5);
  const inTile = vec2(inset(acrossSky(cosAzimuth), width), inset(y, rows)).toVar();

  const share = distance.div(range).saturate();
  const slice = min(sqrt(share).mul(slices - 1).floor(), slices - 2).toVar();
  // Linear in the distance, not in the slice, because haze close to the camera grows in proportion to the distance.
  const between = share.mul((slices - 1) ** 2).sub(slice.mul(slice)).div(slice.mul(2).add(1)).saturate().toVar();
  const at = (index: Float, half: 0 | 1) => {
    const corner = vec2(index.mod(columns), index.div(columns).floor().add(half * tileRows));
    return texture(table, corner.add(inTile).div(vec2(columns, tileRows * 2))).level(int(0)).rgb;
  };
  return {
    light: mix(at(slice, 0), at(slice.add(1), 0), between),
    transmittance: mix(at(slice, 1), at(slice.add(1), 1), between),
  };
}

/** The disc of the sun, kcd/m². `direction` and `toSun` are unit vectors. */
export function sunDisc(read: SkyReaders, height: Float, direction: Color3, toSun: Color3): Color3 {
  return Fn(() => {
    const color = vec3(0).toVar();
    // The distance between unit vectors is close to the angle, and more exact than the cosine.
    const x = direction.sub(toSun).length().div(sun.angularRadius).toVar();
    const edge = x.fwidth().max(1e-4).toVar();
    If(x.lessThan(edge.add(1)), () => {
      const middle = solarLight.div(PI * sun.angularRadius ** 2 * (1 - sun.limbDarkening / 3));
      const darkening = sqrt(max(x.mul(x).oneMinus(), 0)).oneMinus().mul(sun.limbDarkening).oneMinus();
      const full = read.transmittance(height, direction.y).mul(darkening).mul(middle);
      // The brightest channel is limited and the others follow, so the sun keeps its color.
      const brightest = max(full.r, max(full.g, full.b), 1e-6);
      const limited = full.mul(min(float(sun.maxLuminance).div(brightest), 1));
      const above = step(horizonSine(height), direction.y);
      color.assign(limited.mul(x.smoothstep(float(1).sub(edge), float(1).add(edge)).oneMinus()).mul(above));
    });
    return color;
  })();
}

/** Elevation and azimuth relative to the sun of a unit vector in scene axes. `toSun` has no vertical part. */
export function skyAngles(direction: Color3, sunHeading: Node<'vec2'>): { elevation: Float; cosAzimuth: Float } {
  const flat = direction.xz;
  return {
    elevation: asin(direction.y.clamp(-1, 1)),
    // Straight up and down every azimuth is the same direction.
    cosAzimuth: flat.dot(sunHeading).div(max(flat.length(), 1e-6)).clamp(-1, 1),
  };
}

