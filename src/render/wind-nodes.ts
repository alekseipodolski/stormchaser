import {
  DataTexture, Data3DTexture, FloatType, HalfFloatType, LinearFilter, RedFormat, RepeatWrapping, RGFormat, Vector2, Vector3, Vector4,
} from 'three/webgpu';
import type { Node } from 'three/webgpu';
import {
  exp, float, Fn, If, int, ivec2, log, Loop, mix, renderGroup, select, texture, texture3D, uniform, uniformArray, vec2, vec3, vec4,
} from 'three/tsl';
import type { Vec2 } from '../atmosphere/types';
import { friction, gusts, inflow, mesocycloneDepth, mostSubvortices, rearFlank, subvortices, tornadoWind } from '../config/wind';
import { gustScale, latticeSize } from '../storm/gusts';
import type { StormState } from '../storm/types';
import { vortexProfile } from '../storm/vortex';
import { spacing as backgroundSpacing, windFrame } from '../storm/wind';
import type { WindField } from '../storm/wind';

// The wind and the pressure of src/storm/wind.ts for shaders, line by line the same formulas. Places are [east, north] in m
// from a point that the page chooses, `origin`, and the height. The CPU subtracts the origin with 64 bits. The GPU has 32,
// and the center of a storm that has moved 100 km would be known only to 8 mm.

type Float = Node<'float'>;
type Vector2Node = Node<'vec2'>;

/** The bows of a bent axis in `axisAt`: how much the angle of each grows from the ground up to the base. */
export const bowAngles = vec3(Math.PI, 2 * Math.PI, 3 * Math.PI);

/** 1 / 0! to 1 / 13! */
const inverseFactorials = Array.from({ length: 13 }).reduce<number[]>((all) => [...all, (all.at(-1) ?? 1) / all.length], [1]);

/**
 * Sine and cosine of the three angles at a share of the height, 0 to 1. The sine of a shader may be off by 0.0005 and more, 5 cm
 * for a bow of 100 m, which is too much for a thin rope. These are the first terms of the series, off by less than 1e-7.
 */
export function bowsAt(share: Float): { sine: Node<'vec3'>; cosine: Node<'vec3'> } {
  const angle = share.sub(0.5).mul(Math.PI).toVar();    // from the middle, so at most a quarter of a turn
  const square = angle.mul(angle).toVar();
  const series = (first: 0 | 1) => [12, 10, 8, 6, 4, 2].reduce<Float>((sum, power) => (
    sum.mul(square).negate().add(inverseFactorials[power - 2 + first] ?? NaN)), float(inverseFactorials[12 + first] ?? NaN));
  const sine = series(0).toVar();
  const cosine = series(1).mul(angle).negate().toVar();
  return {
    sine: vec3(sine, sine.mul(cosine).mul(2), sine.mul(float(3).sub(sine.mul(sine).mul(4)))),
    cosine: vec3(cosine, cosine.mul(cosine).mul(2).sub(1), cosine.mul(cosine.mul(cosine).mul(4).sub(3))),
  };
}

/** The tornado and its subvortices. */
const mostVortices = 1 + mostSubvortices;

/** From 0 to 1 while x goes from 0 to 1, as `ease` on the CPU. */
const ease = (x: Float): Float => x.smoothstep(0, 1);

/** `angularShare` of src/storm/vortex.ts. Shaders have no `expm1`, so near the axis the first terms of its series stand in. */
export function angularShare(xSquared: Float): Float {
  const { A, scale } = vortexProfile;
  const t = xSquared.mul(A).toVar();
  const series = float(1).sub(t.div(2).mul(float(1).sub(t.div(3).mul(float(1).sub(t.div(4).mul(float(1).sub(t.div(5))))))));
  const exact = exp(t.negate()).oneMinus().div(t.max(0.1));
  return select(t.lessThan(0.1), series, exact).mul(scale * A);
}

/** `value` minus as many periods as fit, so that a pattern stays where it is and its place needs few digits. */
function wrap(value: number, period: number): number {
  return value - Math.floor(value / period) * period;
}

/** For values that all materials share. They are sent once per call of the renderer. */
const shared = <T extends Node>(node: T & { setGroup(group: typeof renderGroup): T }): T => node.setGroup(renderGroup);

function frictionShare(z: Float): Float {
  const { height, roughness } = friction;
  return log(z.min(height).add(roughness).div(roughness)).div(Math.log((height + roughness) / roughness));
}

/** Gusts to the east and to the north as 16-bit floats. The pattern repeats. */
function gustPattern(noise: Uint16Array<ArrayBuffer>, width: number, height: number): Data3DTexture {
  const pattern = new Data3DTexture(noise, width, width, height);
  pattern.format = RGFormat;
  pattern.type = HalfFloatType;
  pattern.minFilter = LinearFilter;
  pattern.magFilter = LinearFilter;
  pattern.wrapS = RepeatWrapping;
  pattern.wrapT = RepeatWrapping;
  pattern.wrapR = RepeatWrapping;
  pattern.needsUpdate = true;
  return pattern;
}

/** `deficitShare` of src/storm/vortex.ts, with its table as a texture. */
export function createDeficitShare(): (x: Float) => Float {
  const { scale, table, tableEnd } = vortexProfile;
  const values = new DataTexture(Float32Array.from(table), table.length, 1, RedFormat, FloatType);
  values.needsUpdate = true;
  const node = texture(values);
  const cells = table.length - 1;
  const entry = (index: Float) => vec4(node.load(ivec2(int(index), 0))).x;
  return (x) => {
    const position = x.mul(cells / tableEnd).min(cells).toVar();
    const i = position.floor().toVar();
    const inside = mix(entry(i), entry(i.add(1).min(cells)), position.sub(i));
    return select(x.lessThan(tableEnd), inside, float(scale * scale / 2).div(x.mul(x).max(1)));
  };
}

/** Everything that shaders need to know about the wind. `update` puts in a new moment. */
export function createWindNodes() {
  const pos = shared(uniform(new Vector2()));
  const motion = shared(uniform(new Vector2()));
  const mesoV = shared(uniform(0));
  const mesoR = shared(uniform(1));
  const inflowSpeed = shared(uniform(0));
  const rfdPos = shared(uniform(new Vector2()));
  const rfdSpeed = shared(uniform(0));
  const gustOrigin = shared(uniform(new Vector3()));
  const topOffset = shared(uniform(new Vector2()));
  const [bendEast, bendNorth] = [shared(uniform(new Vector3())), shared(uniform(new Vector3()))];
  const base = shared(uniform(1));
  const vortexCount = shared(uniform(0, 'int'));
  const wholeSpeed = shared(uniform(0));  // `vm` of the tornado; the first vortex has it without what the subvortices took
  const axisPull = shared(uniform(new Vector2()));
  const vortexValues = Array.from({ length: mostVortices }, () => new Vector4(0, 0, 0, 1)); // east, north, vm, rm
  const vortices = uniformArray<'vec4'>(vortexValues, 'vec4');

  // Zeros until the first `update`. They are uploaded, because three.js puts a flat texture in the place of one that is not,
  // which WebGPU refuses for the gusts. They have the format and the filter of the later ones: the shader keeps its first.
  const noBackground = new DataTexture(new Float32Array(2), 1, 1, RGFormat, FloatType);
  noBackground.needsUpdate = true;
  const backgroundTable = texture(noBackground);
  const backgroundLast = shared(uniform(0)); // its highest level
  const lattice = texture3D(gustPattern(new Uint16Array(2), 1, 1));

  const deficitShare = createDeficitShare();

  /** Wind of the sounding, linear between the levels of the table. Read without a filter, which 32-bit textures may lack. */
  function background(z: Float): Vector2Node {
    const position = z.div(backgroundSpacing).min(backgroundLast).toVar();
    const i = position.floor().toVar();
    const level = (index: Float) => vec4(backgroundTable.load(ivec2(int(index), 0))).xy;
    return mix(level(i), level(i.add(1).min(backgroundLast)), position.sub(i));
  }

  const tornadoShare = (z: Float): Float => ease(z.sub(base).div(tornadoWind.fadeAbove)).oneMinus();
  /** `axisAt` in both directions. */
  const axisAt = (z: Float): Vector2Node => {
    const share = z.div(base).min(1).toVar();
    const bows = bowsAt(share).sine.toVar();
    return topOffset.mul(share).add(vec2(bendEast.dot(bows), bendNorth.dot(bows)));
  };

  /** `stormWindAt` */
  function stormWind(place: Vector2Node, z: Float): Vector2Node {
    const { full, top } = mesocycloneDepth;
    const fromCenter = place.sub(pos).toVar();
    const distanceSquared = fromCenter.dot(fromCenter).toVar();
    const turn = mesoV.div(mesoR).mul(angularShare(distanceSquared.div(mesoR.mul(mesoR))))
      .mul(float(top).sub(z).div(top - full).saturate());
    const pull = inflowSpeed.mul(2 / inflow.radius).div(distanceSquared.div(inflow.radius ** 2).add(1))
      .mul(ease(z.div(inflow.top)).oneMinus());
    const fromRfd = place.sub(rfdPos).toVar();
    const push = rfdSpeed.div(rearFlank.radius).mul(exp(fromRfd.dot(fromRfd).div(rearFlank.radius ** 2).oneMinus().div(2)))
      .mul(ease(z.div(rearFlank.top)).oneMinus());
    const left = vec2(fromCenter.y.negate(), fromCenter.x);
    return background(z.max(friction.height)).add(left.mul(turn)).sub(fromCenter.mul(pull)).add(fromRfd.mul(push))
      .mul(frictionShare(z));
  }

  /** `gustShare` for both components. One filtered read gives the blend of all eight points of the lattice. */
  function gustShares(place: Vector2Node, z: Float): Vector2Node {
    const position = vec3(place, z).sub(gustOrigin).div(gusts.size).toVar();
    const cell = position.floor().toVar();
    const share = position.sub(cell).smoothstep(0, 1);
    const size = vec3(latticeSize.width, latticeSize.width, latticeSize.height);
    return vec4(lattice.sample(cell.add(share).add(0.5).div(size)).level(int(0))).xy.mul(gustScale);
  }

  /** `windAt`: east, north and up, m/s. */
  const wind = Fn(([place, height]: [Vector2Node, Float]) => {
    const z = height.max(0).toVar();
    const horizontal = stormWind(place, z).toVar();
    const up = float(0).toVar();
    const free = float(1).toVar();
    If(vortexCount.greaterThan(0), () => {
      const strength = tornadoShare(z).toVar();
      const lean = axisAt(z).toVar();
      const inward = exp(z.div(-tornadoWind.inflowDepth)).mul(tornadoWind.inflowShare).toVar();
      const rise = z.div(tornadoWind.updraftDepth).min(1).mul(tornadoWind.updraftShare).toVar();
      const main = vortices.element(0);
      const fromAxis = place.sub(main.xy).sub(lean).toVar();
      const carriedRadius = main.w.mul(tornadoWind.carriedRadius);
      const carried = strength.mul(wholeSpeed).div(tornadoWind.carriedSpeed).min(1)
        .mul(exp(fromAxis.dot(fromAxis).div(carriedRadius.mul(carriedRadius)).negate())).toVar();
      free.assign(carried.oneMinus());
      horizontal.assign(mix(horizontal, motion, carried));
      Loop(vortexCount, ({ i }) => {
        const vortex = vortices.element(i).toVar();
        const d = place.sub(vortex.xy).sub(lean).toVar();
        const speed = strength.mul(vortex.z).toVar();
        const rSquared = d.dot(d).div(vortex.w.mul(vortex.w)).toVar();
        const spin = speed.div(vortex.w).mul(angularShare(rSquared));
        horizontal.addAssign(vec2(d.y.negate(), d.x).sub(d.mul(inward)).mul(spin));
        up.addAssign(speed.mul(rise).mul(exp(rSquared.negate())));
      });
      const stillRadius = main.w.mul(subvortices.still);
      const still = strength.mul(exp(fromAxis.dot(fromAxis).div(stillRadius.mul(stillRadius)).negate()));
      horizontal.subAssign(vec2(axisPull.y, axisPull.x.negate()).add(axisPull.mul(inward)).mul(still));
    });
    const gust = gustShares(place, z).mul(horizontal.length().mul(free));
    return vec3(horizontal.add(gust), up);
  });

  /** `pressureDeficitAt`, Pa. */
  const pressureDeficit = Fn(([place, height]: [Vector2Node, Float]) => {
    const z = height.max(0).toVar();
    const strength = tornadoShare(z).toVar();
    const lean = axisAt(z).toVar();
    const deficit = float(0).toVar();
    Loop(vortexCount, ({ i }) => {
      const vortex = vortices.element(i).toVar();
      const speed = strength.mul(i.equal(0).select(wholeSpeed, vortex.z)).toVar();
      const x = place.sub(vortex.xy).sub(lean).length().div(vortex.w).toVar();
      deficit.addAssign(speed.mul(speed).mul(vortexProfile.rho).mul(deficitShare(x)));
    });
    return deficit;
  });

  let current: WindField | null = null;

  function setField(field: WindField): void {
    current = field;
    const levels = field.backgroundU.length;
    const values = new Float32Array(2 * levels);
    for (let i = 0; i < levels; i++) {
      values[2 * i] = field.backgroundU[i] ?? NaN;
      values[2 * i + 1] = field.backgroundV[i] ?? NaN;
    }
    const table = new DataTexture(values, levels, 1, RGFormat, FloatType);
    table.needsUpdate = true;
    backgroundTable.value.dispose();
    backgroundTable.value = table;
    backgroundLast.value = levels - 1;

    const { east, north } = field.gusts;
    const noise = new Float16Array(2 * east.length);
    for (let i = 0; i < east.length; i++) {
      noise[2 * i] = east[i] ?? NaN;
      noise[2 * i + 1] = north[i] ?? NaN;
    }
    const { width, height } = latticeSize;
    const pattern = gustPattern(new Uint16Array(noise.buffer), width, height);
    lattice.value.dispose();
    lattice.value = pattern;
  }

  return {
    wind,
    pressureDeficit,
    pos: pos as Vector2Node,

    update(field: WindField, state: StormState, [east, north]: Vec2): void {
      if (field !== current) setField(field);
      const frame = windFrame(field, state);
      const relative = (point: Vec2, out: Vector2) => out.set(point[0] - east, point[1] - north);
      relative(frame.pos, pos.value);
      motion.value.set(...frame.motion);
      mesoV.value = frame.mesoV;
      mesoR.value = frame.mesoR;
      inflowSpeed.value = frame.inflowSpeed;
      relative(frame.rfdPos, rfdPos.value);
      rfdSpeed.value = frame.rfdSpeed;
      const [periodX, periodZ] = [latticeSize.width * gusts.size, latticeSize.height * gusts.size];
      gustOrigin.value.set(
        wrap(frame.gustOffset[0] - east, periodX), wrap(frame.gustOffset[1] - north, periodX), wrap(frame.gustOffset[2], periodZ),
      );
      topOffset.value.set(...frame.tornado?.topOffset ?? [0, 0]);
      bendEast.value.set(...frame.bend[0]);
      bendNorth.value.set(...frame.bend[1]);
      base.value = frame.tornado?.base ?? 1;
      vortexCount.value = frame.vortices.length;
      wholeSpeed.value = frame.tornado?.vm ?? 0;
      axisPull.value.set(...frame.pull);
      for (const [i, vortex] of frame.vortices.entries()) {
        vortexValues[i]?.set(vortex.east - east, vortex.north - north, vortex.vm, vortex.rm);
      }
    },
  };
}
