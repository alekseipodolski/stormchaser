import {
  Data3DTexture, LinearFilter, RepeatWrapping, RGBAFormat, UnsignedByteType, Vector2, Vector3, Vector4,
} from 'three/webgpu';
import type { Node } from 'three/webgpu';
import { atan, cos, exp, float, Fn, If, int, Loop, mix, renderGroup, sin, sqrt, texture3D, uniform, uniformArray, vec2, vec3, vec4 } from 'three/tsl';
import type { Vec2 } from '../atmosphere/types';
import {
  anvil as anvilConfig, clearSlot, cloudDensity, cloudDetail, flankingLine, forwardFlank, mammatus, plates as platesConfig, rearFolds, tailCloud, tiers,
  tower as towerConfig, unevenStorm, wallCloud,
} from '../config/cloud';
import { anvilVeil, cloudDrawing, lowSun } from '../config/cloud-drawing';
import { cloudBox, cloudFrame } from '../storm/cloud';
import type { CloudField, CloudFrame, Lowering } from '../storm/cloud';
import { noiseSize } from '../storm/cloud-noise';
import type { StormState } from '../storm/types';

// The shape of the cloud of src/storm/cloud.ts for shaders, line by line the same formulas. A `place` is [east, north, up] in
// m from the mesocyclone at the ground. The CPU subtracts the mesocyclone with 64 bits, so nothing is lost far from the origin.

type Float = Node<'float'>;
type Vector2Node = Node<'vec2'>;
type Vector3Node = Node<'vec3'>;

const { PI } = Math;

/** What `cloudShapeAt` writes, and `clear`, the result of `cloudDistanceAt`. */
export interface CloudShapeNodes {
  readonly distance: Float;
  readonly lumps: Float;
  readonly edge: Float;
  readonly density: Float;
  readonly spread: Float;
  readonly tail: Float;
  readonly pouches: Float;
  /** A ray can go this far without looking, m; 0 or less near the cloud. */
  readonly clear: Float;
}

/** What the detail is read for. Without any of it, it is that of the CPU. */
export interface DetailUse {
  /** Distance from the eye, m: with the finest detail that only the picture has, and without what is too small to be seen or left out by `smallSizes`. */
  readonly reach?: Float;
  /** A variable to which the slope of the lumps of the underside toward `toOpen` is added, 1/m. */
  readonly rising?: Float;
  /** A variable to which it is added how wild the cloud is here, 0 to 1. */
  readonly wildness?: Float;
  /** For light that has gone through the cloud: of the lumps of the underside only the middle size. */
  readonly isRough?: boolean;
  /** `tail` of the shape. Without it there is no tail cloud here. */
  readonly tail?: Float;
  /** `pouches` of the shape. Without it the anvil has no mammatus here. */
  readonly pouches?: Float;
}

/** From 0 to 1 while x goes from 0 to 1, as `ease` on the CPU. */
const ease = (x: Float): Float => x.smoothstep(0, 1);

function join(a: Float, b: Float, width: number | Float): Float {
  const wide = typeof width === 'number' ? float(width) : width;
  const near = wide.sub(a.sub(b).abs()).max(0).toVar();
  return a.min(b).sub(near.mul(near).div(wide.mul(4)));
}

const cut = (a: Float, b: Float, width: number | Float): Float => join(a.negate(), b.negate(), width).negate();

function capsule(x: Float, y: Float, radius: Float, length: Float, widening: number): Float {
  const across = y.abs().toVar();
  const cosine = Math.sqrt(1 - widening * widening);
  const along = x.mul(cosine).add(across.mul(widening)).toVar();
  const end = x.sub(length).toVar();
  return along.lessThanEqual(0).select(
    sqrt(x.mul(x).add(y.mul(y))).sub(radius),
    along.greaterThanEqual(length.mul(cosine)).select(
      sqrt(end.mul(end).add(y.mul(y))).sub(radius).sub(length.mul(widening)),
      across.mul(cosine).sub(x.mul(widening)).sub(radius),
    ),
  ).toVar();
}

/** `value` minus as many periods as fit, so that a pattern stays where it is and its place needs few digits. */
function wrap(value: number, period: number): number {
  return value - Math.floor(value / period) * period;
}

const { smallSizes } = cloudDrawing;

/** Steepest slope of the lumps, 1 / texel, that the texture can hold. */
const steepest = 0.5;

const slopeByte = (change: number) => Math.round(Math.min(Math.max(change / 255 / steepest, -1), 1) * 127.5 + 127.5); // over two texels

/**
 * Both noises and the slope of the lumps along x and y at each texel, so that light can fall on them. One texture, because whoever reads the
 * slope has read the lumps at the same place.
 */
function withSlopes(data: Uint8Array, size: number): Uint8Array {
  const all = new Uint8Array(size ** 3 * 4);
  const lumps = (x: number, y: number, z: number) => data[((z * size + (y + size) % size) * size + (x + size) % size) * 2] ?? 0;
  for (let i = 0; i < size ** 3; i++) {
    const [x, y, z] = [i % size, Math.floor(i / size) % size, Math.floor(i / size ** 2)];
    all.set([
      data[2 * i] ?? 0, data[2 * i + 1] ?? 0, slopeByte(lumps(x + 1, y, z) - lumps(x - 1, y, z)), slopeByte(lumps(x, y + 1, z) - lumps(x, y - 1, z)),
    ], 4 * i);
  }
  return all;
}

function noiseTexture(data: Uint8Array, size: number): Data3DTexture {
  const pattern = new Data3DTexture(data as Uint8Array<ArrayBuffer>, size, size, size);
  pattern.format = RGBAFormat;
  pattern.type = UnsignedByteType;
  pattern.minFilter = LinearFilter;
  pattern.magFilter = LinearFilter;
  pattern.wrapS = RepeatWrapping;
  pattern.wrapT = RepeatWrapping;
  pattern.wrapR = RepeatWrapping;
  pattern.unpackAlignment = 1;
  pattern.needsUpdate = true;
  return pattern;
}

// Values that all materials share. They are sent once per call of the renderer.
const number = (value = 0) => uniform(value).setGroup(renderGroup);
const pair = () => uniform(new Vector2()).setGroup(renderGroup);
const triple = () => uniform(new Vector3()).setGroup(renderGroup);

export type CloudNodes = ReturnType<typeof createCloudNodes>;

/** Everything that shaders need to know about the shape of the cloud. Without a first `update` there is no cloud. */
export function createCloudNodes() {
  const pos = pair();                   // of the mesocyclone in the scene, east and north
  const base = number();
  const topHeight = number();           // the EL
  const scale = number(1);
  const steepness = number(1);
  const stormSlope = number(1);
  const lean = pair();
  const toOpen = pair();
  const anvilWind = pair();
  const bottom = number();
  const ragged = number();
  const edge = number(1);
  const tower = uniform(new Vector4()).setGroup(renderGroup); // x, y, radius, top
  const lineValues = Array.from({ length: flankingLine.towers }, () => new Vector4());
  const line = uniformArray<'vec4'>(lineValues, 'vec4');
  const lineAlong = pair();
  const flank = {
    place: pair(), along: pair(), length: number(1), radius: number(), widening: number(), heavy: pair(), reach: number(1),
    rise: number(), top: number(), shoulder: number(1), edge: number(1), behind: number(), roof: number(), lid: number(1), beyond: number(), steep: number(1), column: uniform(new Vector2()), columnRadius: number(), rounded: number(), bay: number(), neck: number(),
  };
  const anvil = { place: pair(), radius: number(), length: number(1), overRain: number(), thickness: number(), density: number(), pouches: number(), behind: number(), neck: number(1), folds: number(1), merge: number(1) };
  /** `CloudFrame.waves`: `x`, `y` and `z` are the three waves. */
  const rimWaves = { east: triple(), north: triple(), start: triple(), rim: number() };
  /** x and y from the mesocyclone, radius, bottom. */
  const wall = uniform(new Vector4()).setGroup(renderGroup);
  const collar = uniform(new Vector4()).setGroup(renderGroup);
  const wallTop = number();
  const wallLumps = number();
  const tierLumps = number();
  const wallTilt = number();
  const wallSide = pair();
  const tail = {
    along: pair(), length: number(1), radius: number(), full: number(), height: number(), bend: number(), sway: number(), rise: number(), arch: number(),
    root: number(1), lumps: number(),
    comesIn: number(),
  };
  const plates = number();
  const slot = { radius: number(), halfWidth: number(1), top: number(), middle: pair(), end: pair() };
  const towerTurn = pair();
  const wallTurn = pair();
  /** How far the detail has moved, reduced to one tile: of the large lumps and of the small ones, and then of those of the base. */
  const tiles = [cloudDetail.coarseTile, cloudDetail.fineTile] as const;
  const wispShares = [1 - cloudDetail.fineWisps, cloudDetail.fineWisps] as const;
  const rises = [number(), number()] as const;
  const drifts = [pair(), pair()] as const; // along the wind of the anvil and across it
  const areaDrift = pair(); // the same for the large areas
  const pouchDrift = number(); // the same along it for the mammatus, which are not drawn out
  const baseTiles = [cloudDetail.baseTile, cloudDetail.finestTile] as const;
  const baseRises = [number(), number()] as const;
  const comesIn = [number(), number(), number()] as const; // the bands of the base, for the tiles of the small and the smallest lumps, and the tiers
  const plateRise = number(); // of the bands of the tower, reduced to one of them
  const present = number();
  /** The box of `cloudBox`, from the mesocyclone. */
  const from = triple();
  const to = triple();
  const noise = texture3D(noiseTexture(new Uint8Array(4 * 4 ** 3), 4));

  function loweringDistance(lowering: Node<'vec4'>, away: Float, z: Float): Float {
    const { slope, widest } = wallCloud;
    const side = away.sub(lowering.z).sub(z.sub(lowering.w).max(0).mul(slope).min(widest)).div(Math.sqrt(1 + slope * slope)).toVar();
    return cut(side, lowering.w.sub(z), 100).max(z.sub(wallTop));
  }

  function wallDistance(x: Float, y: Float, z: Float): Float {
    const [once, twice] = wallCloud.lopsided;
    const offset = vec2(x, y).sub(wall.xy).toVar();
    const away = offset.length().toVar();
    offset.divAssign(away.max(wall.z));
    const along = offset.dot(wallSide).toVar();
    const across = offset.y.mul(wallSide.x).sub(offset.x.mul(wallSide.y)).toVar();
    const wider = wall.z.mul(along.mul(once).add(along.mul(along).sub(across.mul(across)).mul(twice)));
    return loweringDistance(wall, away.sub(wider), z.add(wallTilt.mul(along).mul(away.div(wall.z.max(1)).min(1))).toVar()).toVar();
  }

  /** `alongTail` */
  function alongTail(x: Float, y: Float): Vector2Node {
    const away = vec2(x, y).sub(wall.xy).toVar();
    const way = away.dot(tail.along).sub(wall.z).toVar();
    const share = way.div(tail.length).clamp(0, 1).toVar();
    const right = tail.bend.mul(share).add(tail.sway.mul(4).mul(share.oneMinus())).mul(share);
    return vec2(way, away.y.mul(tail.along.x).sub(away.x.mul(tail.along.y)).add(right)).toVar();
  }

  /** `tailDistance`, and there `tailSize` and the share of the way. */
  function tailAt(x: Float, y: Float, z: Float): { toTail: Float; size: Float; share: Float } {
    const { halfWidth, halfHeight, into, climb, root, thinner: { evenly, from: tornFrom, torn } } = tailCloud;
    const at = alongTail(x, y);
    const within = at.x.clamp(wall.z.mul(-into), tail.length).toVar();
    const share = within.max(0).div(tail.length).toVar();
    const higher = tail.rise.add(tail.arch.mul(4).mul(share.oneMinus())).mul(share);
    const up = z.sub(tail.height).sub(higher).add(within.min(0).mul(climb)).toVar();
    const atRoot = share.div(root.reach).oneMinus().max(0).toVar();
    const flat = vec2(at.y.div(atRoot.mul(root.wider).add(1)), at.x.sub(within)).mul(halfHeight / halfWidth);
    up.divAssign(up.greaterThan(0).select(tail.root.sub(1).mul(atRoot).add(1), 1));
    const size = tail.radius.sub(tail.full.mul(share.mul(evenly).add(ease(share.sub(tornFrom).div(1 - tornFrom)).mul(torn)))).toVar();
    return { toTail: vec3(flat, up).length().sub(size).toVar(), size, share };
  }

  /** How much of the tiers there is at a distance from the middle. */
  const nearAt = (r: Float): Float => ease(r.div(wall.z.max(1)).sub(tiers.reach[0]).div(tiers.reach[1] - tiers.reach[0])).oneMinus();

  /** `wavesAt` */
  const wavesAt = (at: Vector2Node): Vector3Node => sin(rimWaves.east.mul(at.x).add(rimWaves.north.mul(at.y)).add(rimWaves.start));
  /** `cutBy` */
  const cutBy = (shares: readonly [number, number, number], at: Vector3Node): Float => at.dot(vec3(...shares)).mul(0.5).add(0.5);

  /**
   * `cloudShapeAt` and `cloudDistanceAt`, whose `climb` it takes. Has to be called inside `Fn`. Farther than `within`, m, from the surface it leaves out all but
   * `distance`, `clear`, `tail` and nearly `spread`, which saves half of the work: there is no cloud there. `drawn`: for the picture, where the rim of the
   * sheet over the rain dissolves, see `sheetRim`.
   */
  function shapeAt(place: Vector3Node, climb: Float = float(1), within?: Float, drawn = false): CloudShapeNodes {
    const { x, y, z } = place;
    const up = z.sub(base).toVar();
    const side = vec2(x, y).sub(tower.xy).sub(lean.mul(up)).length().sub(tower.z).toVar();
    const upright = cut(side, z.sub(tower.w), tower.z.mul(towerConfig.shoulder)).toVar();
    const main = upright.toVar();
    const toBottom = bottom.sub(z).toVar();
    for (let i = 0; i < flankingLine.towers; i++) {
      const one = line.element(i);
      const dz = z.sub(z.clamp(bottom, one.w.sub(one.z).max(bottom)));
      const round = vec3(vec2(x, y).sub(one.xy), dz).length().sub(one.z).toVar();
      upright.assign(join(upright, cut(round, toBottom, flankingLine.foot).toVar(), flankingLine.merge));
    }

    const fromFlank = vec2(x, y).sub(flank.place).toVar();
    const alongFlank = fromFlank.dot(flank.along).toVar();
    const core = capsule(alongFlank, fromFlank.y.mul(flank.along.x).sub(fromFlank.x.mul(flank.along.y)).toVar(), flank.radius, flank.length, 0);
    const fromHeavy = vec2(x, y).sub(flank.heavy).div(flank.reach).toVar();
    const underside = flank.rise.mul(fromHeavy.dot(fromHeavy).min(1)).add(scale.mul(cloudDetail.flankLumps)).sub(up);
    const { bumps, ragged: rugged } = forwardFlank.sheet;
    const column = mix(core, vec2(x, y).sub(flank.column).length().sub(flank.columnRadius), flank.rounded).sub(flank.widening.mul(up)).div(flank.steep).toVar();
    const long = sin(x.div(2300).add(y.div(3100))).toVar();
    const uneven = long.mul(0.6).add(sin(y.div(900).sub(x.div(1300))).mul(0.4));
    const sheetOnly = cut(core.sub(flank.beyond).sub(long.mul(rugged)).div(1.5).toVar(), up.sub(flank.lid).sub(uneven.mul(bumps)).toVar(), 700).toVar();
    const sides = cut(cut(join(column, sheetOnly, forwardFlank.toTower).toVar(), alongFlank.add(flank.behind).negate().toVar(), forwardFlank.corner).toVar(),
      underside.toVar(), anvil.folds.oneMinus().mul(700).max(1)).toVar();
    const rainy = cut(sides, z.sub(flank.top), flank.shoulder).toVar();

    const fromAnvil = vec2(x, y).sub(anvil.place).toVar();
    const downwind = fromAnvil.dot(anvilWind).toVar();
    const across = fromAnvil.y.mul(anvilWind.x).sub(fromAnvil.x.mul(anvilWind.y)).toVar();
    const overRain = cut(core.sub(anvil.overRain).toVar(), alongFlank.add(anvil.behind).negate().toVar(), anvilConfig.corner).toVar();
    const smoothRim = join(capsule(downwind, across, anvil.radius, anvil.length, anvilConfig.widening), overRain, anvilConfig.edge).toVar();
    const farDown = ease(downwind.div(anvilConfig.farDown)).toVar();
    const inward = smoothRim.div(-anvilConfig.edge).clamp(0, 1).toVar();
    const flatAt = (toRim: Float, inside: Float): Float => toRim.max(z.sub(topHeight)).max(
      topHeight.sub(z).sub(anvil.thickness.mul(inside).mul(inside.negate().add(2)).div(downwind.max(0).div(anvilConfig.thinning).add(1))),
    );
    const flat = flatAt(smoothRim, inward).toVar();
    const slack = float(0).toVar();
    If(rimWaves.rim.greaterThan(0).and(flat.lessThan(anvil.neck.add(cloudDetail.towerLumps))).and(smoothRim.greaterThan(rimWaves.rim.add(anvilConfig.edge).negate())), () => {
      const rim = rimWaves.rim.mul(farDown.oneMinus()).mul(cutBy(unevenStorm.rim.shares, wavesAt(vec2(x, y)))).add(smoothRim).toVar();
      inward.assign(rim.div(-anvilConfig.edge).clamp(0, 1));
      slack.assign(flat.negate());
      flat.assign(flatAt(rim, inward));
      slack.addAssign(flat);
    });

    const forward = vec2(x, y).dot(slot.middle).toVar();
    const sideways = y.mul(slot.middle.x).sub(x.mul(slot.middle.y)).abs().toVar();
    const arc = slot.end.x.mul(sideways).greaterThan(slot.end.y.mul(forward)).select(
      vec2(forward, sideways).sub(slot.end.mul(slot.radius)).length(),
      vec2(x, y).length().sub(slot.radius).abs(),
    );
    const gap = arc.sub(slot.halfWidth).max(z.sub(slot.top)).toVar();
    const toWall = wallDistance(x, y, z);
    const toCollar = loweringDistance(collar, vec2(x, y).sub(collar.xy).length(), z).toVar();

    const body = join(upright, rainy, anvil.merge).toVar();
    body.assign(cut(body, bottom.sub(z).toVar(), 100));
    body.assign(cut(body, gap.negate(), clearSlot.edge));
    const [middle, outer] = wallCloud.lumpsFrom;
    const { toTail, size: tailSize, share: alongIt } = tailAt(x, y, z);
    const torn = ease(body.sub(toWall).div(wallCloud.merge)).mul(ease(vec2(x, y).length().div(wall.z.max(1)).sub(middle).div(outer - middle)));
    const inTail = ease(body.min(toWall).sub(toTail).div(tailCloud.blend)).toVar();
    const rimLumps = wallLumps.max(ragged).sub(ragged).toVar();
    const beside = ragged.add(rimLumps.mul(torn).max(tierLumps.sub(ragged).mul(nearAt(vec2(x, y).length()))));
    const onTail = tailSize.max(0).mul(tailCloud.lumpsOfSize).add(mix(float(tailCloud.scraps[0]), tailCloud.scraps[1], alongIt));
    const least = mix(beside, tail.lumps.min(onTail), inTail).toVar();
    body.assign(join(body, join(toWall, toCollar, wallCloud.merge).toVar(), wallCloud.merge));
    body.assign(join(body, toTail, tailCloud.merge));

    const { towerLumps, lowLumps, flankLumps, anvilLumps, billows, billowLumps, billowReach, billowDepth, baseDepth, flankDepth, mix: blend } = cloudDetail;
    const flare = scale.mul(anvilConfig.flare).toVar();
    const rounding = mix(flare, anvil.neck, ease(topHeight.sub(z).div(anvilConfig.neckFrom))).toVar();
    const joined = join(body, flat, rounding).toVar();
    const soft = ease(body.min(flat).sub(joined).div(anvilConfig.neckSoft)).mul(anvil.folds.oneMinus()).toVar();
    const spread = upright.sub(rainy.add(blend).min(flat)).div(2 * blend).add(0.5).clamp(0, 1).max(soft).toVar();
    const icy = rainy.sub(flat).div(2 * blend).add(0.5).clamp(0, 1).toVar();
    const [thin, thick] = anvilConfig.rainFlareTo;
    const wide = scale.mul(anvilConfig.rainFlare).toVar();
    const close = wide.sub(sides.sub(flat).abs()).max(0).toVar();
    const filled = close.mul(close).div(wide.mul(4)).mul(ease(topHeight.sub(z).div(anvilConfig.rainFlareFrom))).mul(ease(upright.sub(sides).div(anvilConfig.rainFlareFrom)))
      .mul(ease(inward.sub(thin).div(thick - thin)).oneMinus()).mul(farDown);
    const distance = joined.sub(filled).toVar();
    const [lumps, soften, density, pouches] = [float(0).toVar(), float(1).toVar(), float(1).toVar(), float(0).toVar()];
    const nearSurface = () => {
      const sheet = anvil.density.sub(cloudDensity.flank).mul(icy).add(cloudDensity.flank);
      const [rough, calmed] = cloudDetail.flankCalm;
      const smooth = icy.max(ease(up.div(flank.top.sub(base).max(1)).sub(rough).div(calmed - rough)));
      const { height: [begin, full, less, end], share: ofThem } = mammatus.overRain;
      const upSide = up.div(flank.top.sub(base).max(1));
      const onSide = ease(upSide.sub(begin).div(full - begin)).mul(ease(upSide.sub(less).div(end - less)).oneMinus()).mul(anvil.folds).mul(ofThem);
      const [lowest, whole] = mammatus.underAnvil;
      const onAnvil = ease(inward.sub(mammatus.rim[0]).div(mammatus.rim[1] - mammatus.rim[0])).mul(icy.max(ease(upSide.sub(lowest).div(whole - lowest))));
      const hanging = onSide.max(onAnvil).mul(ease(topHeight.sub(z).sub(mammatus.under[0]).div(mammatus.under[1] - mammatus.under[0])));
      const toRear = ease(downwind.div(anvil.radius.max(1)).sub(rearFolds.from[0]).div(rearFolds.from[1] - rearFolds.from[0])).oneMinus().mul(icy.oneMinus()).mul(anvil.folds);
      const folded = toRear.mul(ease(upSide.sub(rearFolds.height[0]).div(rearFolds.height[1] - rearFolds.height[0])));
      const hung = hanging.mul(toRear.oneMinus()).sub(folded).mul(anvil.pouches)
        .mul(ease(upright.sub(mammatus.besides[0]).div(mammatus.besides[1] - mammatus.besides[0]))).toVar();
      const [none, many] = cloudDetail.lowHeads;
      const onLow = ease(upSide.sub(none).div(many - none)).mul(icy.oneMinus()).mul(anvil.folds.oneMinus()).toVar();
      const nearTower = ease(upright.sub(billowReach[0]).div(billowReach[1] - billowReach[0])).oneMinus().mul(billows);
      const heads = mix(nearTower, 1, onLow).mul(soft.oneMinus())
        .mul(ease(topHeight.sub(z).sub(billowDepth[0]).div(billowDepth[1] - billowDepth[0]))).mul(hung.abs().oneMinus()).toVar();
      const streaky = spread.mul(heads.oneMinus()).toVar();
      const frayed = icy.mul(ease(inward.div(anvilConfig.frayed)).oneMinus()).mul(anvilConfig.frays)
        .mul(ease(topHeight.sub(z).div(anvilConfig.fraysBelow).add(0.5))).mul(farDown);
      const calmLumps = smooth.mul(anvilLumps - flankLumps).add(flankLumps).add(frayed).toVar();
      const isRear = hung.lessThan(0);
      const sheetLumps = mix(calmLumps.max(mix(float(billowLumps), lowLumps, onLow)).sub(calmLumps).mul(heads).add(calmLumps), isRear.select(float(rearFolds.lumps), mammatus.lumps), hung.abs());
      const sheetEdge = mix(scale.mul(cloudDensity.anvilEdge).max(edge).sub(flank.edge).mul(icy).add(flank.edge), isRear.select(float(rearFolds.edge), mammatus.edge), hung.abs()).toVar();
      const fromLid = up.div(flank.lid.max(1)).toVar();
      sheetEdge.addAssign(onLow.mul(forwardFlank.sheet.soft).mul(ease(fromLid.sub(0.3).div(0.6)).mul(ease(fromLid.sub(1.1).div(0.6)).oneMinus()).max(ease(core.div(forwardFlank.sheet.wide)))));
      const besideTower = ease(main.sub(upright).div(flankingLine.merge).sub(0.25)).toVar();
      const heaps = besideTower.mul(flankingLine.lumps - 1).add(1).mul(towerLumps).toVar();
      const sized = sheetLumps.sub(heaps).mul(spread).add(heaps).mul(scale);
      const uprightDepth = besideTower.mul(flankingLine.lumpsFrom - baseDepth).add(baseDepth);
      const above = ease(z.sub(bottom).div(mix(uprightDepth, flankDepth, spread))).toVar();
      const opened = slot.top.sub(bottom).add(clearSlot.edge).div(2 * clearSlot.edge).clamp(0, 1);
      const calm = ease(gap.div(-clearSlot.calmWithin).add(1)).mul(ease(bottom.sub(z).div(clearSlot.calmDepth).add(1))).mul(opened).mul(clearSlot.calm);
      const uprightEdge = edge.mul(above.mul(1 - cloudDensity.baseEdge).add(cloudDensity.baseEdge))
        .mul(ease(alongIt.sub(tailCloud.edge.from).div(1 - tailCloud.edge.from)).mul(inTail).mul(tailCloud.edge.share - 1).add(1)).toVar();
      lumps.assign(least.add(sized.max(least).sub(least).mul(above).mul(calm.oneMinus())));
      soften.assign(uprightEdge.add(sheetEdge.sub(uprightEdge).mul(streaky)));
      density.assign(sheet.sub(1).mul(streaky).add(1).mul(present));
      if (drawn) {
        const { sheetRim } = forwardFlank;
        const [touching, apart] = sheetRim.besideTower;
        const outward = alongFlank.max(alongFlank.mul(-sheetRim.behind)).div(flank.length).clamp(0, 1);
        const toBorder = core.sub(outward.oneMinus().mul(flank.beyond)).add(uneven.mul(sheetRim.torn));
        const where = ease(column.min(main).sub(touching).div(apart - touching)).mul(ease(fromLid.sub(1.4).div(0.6)).oneMinus()).mul(anvil.folds.oneMinus());
        density.mulAssign(exp(toBorder.sub(sheetRim.from).max(0).div(-sheetRim.fades).mul(where)));
      }
      spread.assign(streaky);
      pouches.assign(hung);
    };
    if (within) If(distance.lessThan(within), nearSurface);
    else nearSurface();
    const free = joined.sub(slack.mul(body.sub(flat.sub(slack)).div(rounding.mul(2)).add(0.5).clamp(0, 1))).sub(towerLumps).toVar();
    const below = bottom.sub(z).min(distance).toVar();
    const toTiers = below.sub(tierLumps).div(climb).max(vec2(x, y).length().sub(wall.z.mul(tiers.reach[1])));
    const toBase = below.sub(ragged).div(climb).min(toTiers);
    const toLowerings = toWall.sub(ragged.max(wallLumps)).min(toCollar.sub(ragged)).sub(wallCloud.merge / 2)
      .min(toTail.sub(wallLumps.max(tail.lumps)).sub(tailCloud.merge / 2)).div(steepness);
    return {
      distance,
      lumps,
      edge: soften,
      density,
      spread,
      tail: inTail,
      pouches,
      clear: free.sub(wide.div(4)).max(free.min(downwind.mul(stormSlope).negate())).div(stormSlope).max(toBase).min(toLowerings).toVar(),
    };
  }

  /** Distance to the rim of the anvil seen from above, m, negative inside. As in `shapeAt`. */
  function anvilRimAt(at: Vector2Node): Float {
    const [fromFlank, fromAnvil] = [at.sub(flank.place).toVar(), at.sub(anvil.place).toVar()];
    const along = fromFlank.dot(flank.along).toVar();
    const core = capsule(along, fromFlank.y.mul(flank.along.x).sub(fromFlank.x.mul(flank.along.y)).toVar(), flank.radius, flank.length, 0);
    const overRain = cut(core.sub(anvil.overRain).toVar(), along.add(anvil.behind).negate().toVar(), anvilConfig.corner);
    const across = fromAnvil.y.mul(anvilWind.x).sub(fromAnvil.x.mul(anvilWind.y)).toVar();
    const downwind = fromAnvil.dot(anvilWind).toVar();
    return capsule(downwind, across, anvil.radius, anvil.length, anvilConfig.widening).min(overRain)
      .add(rimWaves.rim.mul(ease(downwind.div(anvilConfig.farDown)).oneMinus()).mul(cutBy(unevenStorm.rim.shares, wavesAt(at))));
  }

  /**
   * Height of the smooth underside of the anvil over a place, m, `anvilRimAt`, and how far the place is from the rear end of the rain along its axis, m. Only
   * for a function of its own in the shader, because it takes much memory.
   */
  function anvilOver(at: Vector2Node): Vector3Node {
    const rim = anvilRimAt(at).toVar();
    const inside = rim.div(-anvilConfig.edge).clamp(0, 1).toVar();
    const downwind = at.sub(anvil.place).dot(anvilWind).max(0);
    const underside = topHeight.sub(anvil.thickness.mul(inside).mul(inside.negate().add(2)).div(downwind.div(anvilConfig.thinning).add(1)));
    return vec3(underside, rim, at.sub(flank.place).dot(flank.along));
  }

  /** How much a place over the base with this normal is on the wall of the tower and not on an underside, 0..1, see `lowSun.wall`. */
  function onTowerWall(place: Vector3Node, normal: Vector3Node): Float {
    const { upright, beside, above } = lowSun.wall;
    const outside = place.xy.sub(tower.xy).sub(lean.mul(place.z.sub(base))).length().sub(tower.z);
    return normal.z.abs().div(upright).clamp(0, 1).oneMinus().mul(outside.smoothstep(...beside).oneMinus()).mul(place.z.sub(bottom).smoothstep(...above));
  }

  /** Both noises and the slope of the lumps, -1 to 1, at a place given in tiles. */
  const sample = (place: Vector3Node): Node<'vec4'> => vec4(noise.sample(place.add(0.5 / noiseSize)).level(int(0))).mul(2).sub(1);
  /** One value of the noise, -1 to 1, at a place given in tiles. */
  const read = (channel: 'x' | 'y', place: Vector3Node): Float => sample(place)[channel];

  /** From the smooth noise that is read with the large lumps. */
  const wildAt = (smooth: Float): Float => ease(smooth.sub(cloudDetail.wild[0]).div(cloudDetail.wild[1] - cloudDetail.wild[0]));

  /** What `at` is in a pattern that has turned by the angle with this cosine and sine. */
  const turnedBy = (turn: Vector2Node, at: Vector2Node): Vector2Node => vec2(at.dot(turn), at.y.mul(turn.x).sub(at.x.mul(turn.y))).toVar();
  const twistAt = (square: Float): Float => square.div(square.add(cloudDetail.spiralFrom ** 2)).mul(cloudDetail.spiral).toVar();
  /**
   * The place of one of the two sizes of bands around the middle, in tiles. `turns`: how far around it, 1 for all of the way.
   * `large`: both noises there.
   */
  const bandPlace = (i: 0 | 1, turns: Float, r: Float, z: Float, large: Vector2Node): Vector3Node => {
    const { around, bent } = cloudDetail;
    const [tile, up] = i === 0 ? [tiles[1], rises[1]] : [baseTiles[0], baseRises[0]];
    const bentTurns = turns.add(large.y.mul(bent[0])).toVar();
    return vec3(bentTurns.mul(around[i]), r.add(comesIn[i]).add(large.x.mul(bent[1])).div(tile), z.sub(up).div(tile).add(bentTurns)).toVar();
  };
  /** `bandAt`. */
  const bandAt = (way: Float, rising: number): Float => {
    const share = way.fract().toVar();
    return share.lessThan(rising).select(ease(share.div(rising)), ease(share.sub(rising).div(1 - rising)).oneMinus());
  };
  /** The slope of it, for every band of the way. */
  const bandSlope = (way: Float, rising: number): Float => {
    const share = way.fract().toVar();
    const isRising = share.lessThan(rising).toVar();
    const part = isRising.select(share.div(rising), share.sub(rising).div(1 - rising)).toVar();
    return part.mul(part.oneMinus()).mul(isRising.select(float(6 / rising), -6 / (1 - rising)));
  };
  /** The same, and how torn the underside is. */
  const tearing = (r: Float, z: Float): { near: Float; torn: Float } => {
    const near = nearAt(r).toVar();
    return { near, torn: near.max(ease(bottom.sub(z).sub(tiers.below[0]).div(tiers.below[1] - tiers.below[0]))).toVar() };
  };
  /** The way in tiers from the middle. `middle`: the noise of the larger bands. */
  const tierWay = (turns: Float, r: Float, z: Float, large: Vector2Node, middle: Float): Float =>
    r.add(comesIn[2]).add(large.x.mul(cloudDetail.bent[1])).add(z.sub(bottom).mul(tiers.slant)).div(tiers.spacing)
      .add(turns.add(large.y.mul(cloudDetail.bent[0])).mul(tiers.threads)).add(middle.mul(tiers.crooked)).toVar();
  /** The same way for the grooves of the outer base, in grooves. */
  const { inBase } = platesConfig;
  const grooveWay = (turns: Float, r: Float, large: Vector2Node): Float =>
    r.add(comesIn[2]).add(large.x.mul(cloudDetail.bent[1])).div(tiers.spacing * inBase.tiers)
      .add(turns.add(large.y.mul(cloudDetail.bent[0])).mul(inBase.threads)).toVar();
  const groovesFrom = (r: Float): Float => ease(r.sub(inBase.from[0]).div(inBase.from[1] - inBase.from[0]));
  const grooveSize = (r: Float, torn: Float): Float => torn.oneMinus().mul(groovesFrom(r)).mul(plates).mul(inBase.size);
  /** How strong the scraps are: most of them hang at the lips. */
  const scrapsAt = (torn: Float, near: Float, tier: Float): Float => torn.mul(mix(float(tiers.hollows), 1, tier.max(near.oneMinus())));
  const tierSize = (r: Float, near: Float, wild: Float): Float =>
    near.mul(ease(r.sub(tiers.from[0]).div(tiers.from[1] - tiers.from[0]))).mul(mix(float(tiers.even), 1, wild)).mul(tiers.size);
  const bandShare = (r: Float): Float => ease(r.sub(cloudDetail.bandsFrom[0]).div(cloudDetail.bandsFrom[1] - cloudDetail.bandsFrom[0]));

  /**
   * `baseLumps`, and with `reach`, the distance from the eye, m, the finest detail that only the picture has. Adds the slope of
   * them toward `toOpen` times `share` to the variable `rising`, 1/m.
   */
  function baseLumps(turn: Vector2Node, at: Vector2Node, z: Float, share: Float, { reach, rising, wildness }: DetailUse): Float {
    const { baseShares: [large, small, smallest], spiral, spiralFrom, finestShare, finestReach, smallestReach } = cloudDetail;
    const seen = turnedBy(turn, at);
    const square = at.dot(at).toVar();
    const r = sqrt(square).toVar();
    const twist = twistAt(square);
    const [c, s] = [cos(twist).toVar(), sin(twist).toVar()];
    const twisted = (v: Vector2Node) => vec2(v.x.mul(c).sub(v.y.mul(s)), v.y.mul(c).add(v.x.mul(s)));
    const open = rising ? turnedBy(turn, toOpen) : null;
    const lumps = float(0).toVar();
    const slope = float(0).toVar();
    /** One size of the lumps. `side`: how the place, in tiles, changes toward the open side, for every m. */
    const add = (place: Vector3Node, weight: number | Float, side: Vector2Node | null, relief = 1) => {
      const found = sample(place).toVar();
      lumps.addAssign(found.x.mul(weight));
      if (side) slope.addAssign(found.zw.dot(side).mul(steepest * noiseSize * relief).mul(weight));
    };
    const inTiles = vec3(twisted(seen), z.sub(rises[0])).div(tiles[0]).toVar();
    const both = sample(inTiles).xy.toVar();
    const wild = wildAt(both.y).toVar();
    lumps.addAssign(both.x.mul(large)); // too wide to be seen in the slopes
    wildness?.addAssign(wild.mul(share).mul(cloudDensity.baseWild));

    const turns = atan(seen.y, seen.x).add(twist).div(2 * PI).toVar();
    // The slope is without the bending by the large lumps.
    const outward = open?.dot(seen).div(r.max(1)).toVar();
    const sideways = open && outward && open.y.mul(seen.x).sub(open.x.mul(seen.y)).div(square.max(1))
      .add(outward.mul(r).mul(2 * spiral * spiralFrom ** 2).div(square.add(spiralFrom ** 2).pow(2))).div(2 * PI).toVar();
    const sideOf = (i: 0 | 1) => (sideways && outward
      ? vec2(sideways.mul(cloudDetail.around[i]), outward.div(i === 0 ? tiles[1] : baseTiles[0])) : null);
    const bands = bandShare(r).toVar();
    const { near, torn } = tearing(r, z);
    const calm = torn.oneMinus().mul(tiers.calm).toVar();
    const first = sample(bandPlace(0, turns, r, z, both)).toVar();
    const middle = first.x;
    const way = tierWay(turns, r, z, both, middle);
    const tier = bandAt(way, 1 - tiers.hollow).toVar();
    const left = scrapsAt(torn, near, tier).toVar();
    const reaches = tierSize(r, near, wild).toVar();
    const middleShare = calm.mul(small).sub(left.mul(tiers.scraps[0])).mul(bands).toVar();
    const sweep = grooveWay(turns, r, both);
    const sweeps = grooveSize(r, torn).toVar();
    lumps.addAssign(middle.mul(middleShare).add(tier.mul(2).sub(1).mul(reaches)).add(bandAt(sweep, 1 - inBase.hollow).mul(2).sub(1).mul(sweeps)));
    const middleSide = sideOf(0);
    if (sideways && outward && middleSide) {
      const middleSlope = first.zw.dot(middleSide).mul(steepest * noiseSize).toVar();
      const waySlope = outward.div(tiers.spacing).add(sideways.mul(tiers.threads)).add(middleSlope.mul(tiers.crooked));
      const sweepSlope = outward.div(tiers.spacing * inBase.tiers).add(sideways.mul(inBase.threads));
      slope.addAssign(middleSlope.mul(middleShare).add(bandSlope(way, 1 - tiers.hollow).mul(waySlope).mul(reaches).mul(2))
        .add(bandSlope(sweep, 1 - inBase.hollow).mul(sweepSlope).mul(sweeps).mul(2)));
    }
    const scraps = mix(float(cloudDetail.scraps[0]), cloudDetail.scraps[1], wild).mul(calm).mul(smallest).sub(left.mul(tiers.scraps[1])).mul(bands);
    const addSmallest = (weight: Float) => add(bandPlace(1, turns, r, z, both), weight, sideOf(1), cloudDrawing.fineRelief);
    if (reach && smallSizes > 0) {
      If(reach.lessThan(smallestReach[1]), () => addSmallest(reach.smoothstep(...smallestReach).oneMinus().mul(scraps).toVar()));
    } else if (!reach) addSmallest(scraps.toVar());

    // The steps.
    const waves = 2 * PI * platesConfig.baseSteps;
    const depth = plates.mul(platesConfig.baseShare).toVar();
    slope.mulAssign(depth.mul(cos(lumps.mul(waves))).add(1));
    lumps.addAssign(depth.mul(sin(lumps.mul(waves))).div(waves));
    if (reach && smallSizes > 1) {
      If(reach.lessThan(finestReach[1]), () => {
        // Only inward, so that nothing gets out of the bound.
        const weight = reach.smoothstep(...finestReach).oneMinus().mul(finestShare / 2).mul(mix(float(cloudDetail.finestCalm), 1, torn)).toVar();
        const finest = vec3(seen, z.sub(baseRises[1])).div(baseTiles[1]).toVar();
        add(finest, weight, open && open.div(baseTiles[1]), cloudDrawing.fineRelief);
        lumps.subAssign(weight);
      });
    }
    rising?.addAssign(slope.mul(share));
    return lumps;
  }

  /** How much of the detail at a height is that of the underside, 0..1. */
  const lowShare = (z: Float): Float => ease(z.sub(bottom).div(wallCloud.above)).oneMinus();
  /** How much of the turning of the wall cloud has given way to that of the tower at a distance from the middle, 0..1. */
  const ringShare = (r: Float): Float => {
    const [inner, outer] = cloudDetail.wallRing;
    return ease(r.div(wall.z.max(1)).sub(inner).div(outer - inner));
  };

  /** `aloneAt` */
  const aloneAt = (at: Vector2Node, z: Float): Float => {
    const [none, all] = flankingLine.alone;
    const [full, ends] = flankingLine.aloneBelow;
    return ease(at.sub(tower.xy).dot(lineAlong).sub(tower.z).sub(none).div(all - none)).mul(ease(z.sub(bottom).sub(full).div(ends - full)).oneMinus());
  };

  /** The larger bands of the underside and its tiers alone, for its shadow on itself. */
  function bandsAt(turn: Vector2Node, at: Vector2Node, z: Float): Float {
    const seen = turnedBy(turn, at);
    const r = at.length().toVar();
    const twist = twistAt(r.mul(r));
    const turns = atan(seen.y, seen.x).add(twist).div(2 * PI).toVar();
    const [c, s] = [cos(twist).toVar(), sin(twist).toVar()];
    const large = sample(vec3(seen.x.mul(c).sub(seen.y.mul(s)), seen.y.mul(c).add(seen.x.mul(s)), z.sub(rises[0])).div(tiles[0])).xy.toVar();
    const { near, torn } = tearing(r, z);
    const middle = read('x', bandPlace(0, turns, r, z, large)).toVar();
    const tier = bandAt(tierWay(turns, r, z, large, middle), 1 - tiers.hollow).toVar();
    return torn.oneMinus().mul(tiers.calm * cloudDetail.baseShares[1]).sub(scrapsAt(torn, near, tier).mul(tiers.scraps[0])).mul(middle)
      .mul(bandShare(r)).add(tier.mul(2).sub(1).mul(tierSize(r, near, wildAt(large.y))))
      .add(bandAt(grooveWay(turns, r, large), 1 - inBase.hollow).mul(2).sub(1).mul(grooveSize(r, torn)));
  }

  /** The heads of the tower and its plates, and of the flanking line. */
  function headsAt(turn: Vector2Node, at: Vector2Node, z: Float, spread: Float, share: Float, { wildness, reach }: DetailUse): Float {
    const alone = aloneAt(at, z).toVar();
    const { fineShares: [calm, most], warp } = cloudDetail;
    const seen = turnedBy(turn, at);
    const large = sample(vec3(seen, z.sub(rises[0])).div(tiles[0]).toVar()).xy.toVar();
    const wild = wildAt(large.y).toVar();
    const [fewer, gone] = platesConfig.within;
    const inRadii = at.length().div(tower.z.max(1)).toVar();
    const beyond = ease(inRadii.sub(fewer).div(gone - fewer)).toVar();
    const { smallHeads, smallHeadsReach } = cloudDetail;
    const fewerHeads = beyond.mul(alone.oneMinus()).toVar();
    if (reach) fewerHeads.assign(fewerHeads.max(reach.smoothstep(...smallHeadsReach)));
    const fineShare = mix(mix(float(calm), most, wild), flankingLine.fineShare, alone).mul(spread.oneMinus())
      .mul(fewerHeads.mul(wild.mul(smallHeads).sub(1)).add(1)).toVar();
    const { height: [quiet, lively], round } = cloudDetail.lowCalm;
    const low = beyond.mul(alone.oneMinus()).mul(anvil.folds.oneMinus()).toVar();
    const lowest = low.mul(ease(z.sub(bottom).sub(quiet).div(lively - quiet)).oneMinus()).toVar();
    fineShare.mulAssign(lowest.oneMinus());
    const heads = mix(large.x, large.y, low.mul(round).add(lowest.mul(1 - round))).toVar();
    // From here on `lowest` is the share of the round column: the shader has no room for one more variable. `z.sub(base)` is written twice for the same reason.
    const toColumn = at.add(lean.mul(z.sub(base))).sub(flank.column).length().sub(flank.columnRadius).sub(flank.widening.mul(z.sub(base)));
    const [calmTo, freeFrom] = cloudDetail.calmColumn;
    lowest.assign(ease(toColumn.sub(calmTo).div(freeFrom - calmTo)).oneMinus().mul(flank.rounded).mul(alone.oneMinus()));
    fineShare.mulAssign(lowest.oneMinus());
    heads.divAssign(heads.abs().mul(low.max(lowest)).mul(cloudDetail.lowEven).add(1));
    If(fineShare.greaterThan(0.004), () => {
      heads.assign(mix(heads, read('x', vec3(seen, z.sub(rises[1])).add(large.yxy.mul(warp)).div(tiles[1]).toVar()), fineShare));
    });
    wildness?.addAssign(wild.mul(share));
    const [full, none] = platesConfig.height;
    const [inner, outer] = platesConfig.outside;
    const outside = ease(inRadii.sub(inner).div(outer - inner)).mul(beyond.oneMinus());
    const layered = outside.mul(alone.oneMinus()).mul(plates).mul(ease(z.sub(bottom).sub(full).div(none - full)).oneMinus()).mul(mix(float(platesConfig.share), platesConfig.wild, wild)).toVar();
    If(layered.greaterThan(0), () => {
      const { spacing, threads, uneven, underside, size } = platesConfig;
      const plate = bandAt(z.sub(base).sub(plateRise).div(spacing).sub(atan(seen.y, seen.x).mul(threads / (2 * PI))).add(large.y.mul(uneven)), underside);
      heads.assign(mix(heads, plate.mul(2).sub(1).mul(size), layered));
    });
    return heads;
  }

  /** `tailLumps`. With `isRough` only the large ones, and with `reach` the finest ones too, as in `baseLumps`. */
  function tailLumps({ x, y, z }: Vector3Node, share: Float, { isRough, reach, rising, wildness }: DetailUse): Float {
    const { longer, finer, large, small: [nearest, farthest] } = tailCloud.detail;
    const at = alongTail(x, y);
    const place = vec3(at.x.add(tail.comesIn).div(longer), at.y, z.sub(baseRises[0])).div(baseTiles[0]).toVar();
    /** How the place, in tiles, changes toward the open side, for every m. */
    const tailSide = () => vec2(toOpen.dot(tail.along).div(longer), toOpen.y.mul(tail.along.x).sub(toOpen.x.mul(tail.along.y))).div(baseTiles[0]);
    const first = sample(place).toVar();
    wildness?.addAssign(wildAt(first.y).mul(share).mul(cloudDensity.baseWild));
    if (isRough || (reach && smallSizes < 1)) {
      rising?.subAssign(first.zw.mul(large).dot(tailSide()).mul(steepest * noiseSize).mul(share));
      return first.x.mul(-large);
    }
    const small = mix(float(nearest), farthest, at.x.div(tail.length).clamp(0, 1)).toVar();
    const second = sample(place.mul(vec3(finer[0], finer[1], finer[1]))).toVar();
    if (rising) {
      rising.subAssign(first.zw.mul(large).add(second.zw.mul(vec2(...finer)).mul(small.mul(cloudDrawing.fineRelief))).dot(tailSide()).mul(steepest * noiseSize).mul(share));
    }
    const lumps = first.x.mul(-large).sub(second.x.mul(small)).toVar();
    if (reach && smallSizes > 1) {
      const { finestReach } = cloudDetail;
      If(reach.lessThan(finestReach[1]), () => {
        const { finer: times, share: finest } = tailCloud.finest;
        // Only inward, so that nothing gets out of the bound.
        lumps.subAssign(read('x', place.mul(vec3(times[0], times[1], times[1]))).add(1).mul(reach.smoothstep(...finestReach).oneMinus()).mul(finest / 2));
      });
    }
    return lumps;
  }

  /** The streaks and the mammatus of the anvil, -1 to 1. A function of its own in the shader: its variables do not add to the memory that all of it shares. */
  const sheetAt = Fn(([place, pouches]: [Vector3Node, Float]) => {
    const { areas } = cloudDetail;
    const { x, y, z } = place;
    const [along, across] = [vec2(x, y).dot(anvilWind).toVar(), y.mul(anvilWind.x).sub(x.mul(anvilWind.y)).toVar()];
    const area = read('y', vec3(vec2(along, across).add(areaDrift).div(areas.tile), 0)).toVar();
    const bent = vec2(along.div(cloudDetail.streaks), across).add(vec2(...areas.bend).mul(area)).toVar();
    const wisps = tiles.map((tile, i) => read('y', vec3(bent.add(drifts[i as 0 | 1]), z).div(tile)).mul(wispShares[i as 0 | 1]))
      .reduce((sum, part) => sum.add(part)).toVar();
    const sheet = wisps.mul(mix(float(areas.streaks[0]), areas.streaks[1], ease(area.sub(areas.from[0]).div(areas.from[1] - areas.from[0])))).toVar();
    If(pouches.greaterThan(0), () => {
      const patch = ease(wisps.sub(mammatus.patches[0]).div(mammatus.patches[1] - mammatus.patches[0]))
        .mul(ease(area.sub(mammatus.areas[0]).div(mammatus.areas[1] - mammatus.areas[0])).oneMinus());
      const at = vec3(along.add(pouchDrift), across.add(drifts[0].y), z.mul(mammatus.flat)).div(cloudDetail.coarseTile);
      sheet.assign(mix(sheet, read('x', at).mul(patch), pouches));
    });
    If(pouches.lessThan(0), () => {
      const { finer, shares, below, soft, flat } = rearFolds;
      const at = vec3(vec2(along, across).add(areaDrift), z.mul(flat)).div(areas.tile).toVar();
      const patch = ease(area.sub(mammatus.areas[0]).div(mammatus.areas[1] - mammatus.areas[0])).oneMinus().mul(ease(topHeight.sub(z).sub(below[0]).div(below[1] - below[0])));
      const round = read('y', at.mul(vec3(finer[1][0], finer[1][1], finer[1][1]))).toVar();
      round.assign(round.mul(round).mul(1 + soft).div(round.abs().add(soft)));
      sheet.assign(mix(sheet, read('y', at.mul(vec3(finer[0][0], finer[0][1], finer[0][1]))).mul(shares.folds).add(round.mul(patch).mul(shares.pouches)).add(wisps.mul(shares.streaks)), pouches.negate()));
    });
    return sheet;
  }).setLayout({ name: 'sheetOfAnvil', type: 'float', inputs: [{ name: 'place', type: 'vec3' }, { name: 'pouches', type: 'float' }] });

  /**
   * How much light the thin ice around the anvil takes, 1/m, at a place this far outside the large shape, m. It is only drawn: `cloudAt` does not have
   * it. Its fibers are drawn out along the wind and drift with it. A function of its own, as `sheetAt`.
   */
  const veilAt = Fn(([place, distance]: [Vector3Node, Float]) => {
    const { extinction, reach: [upwind, downwind], parts, heights: [begin, full], above, within, beforeBox, fibers } = anvilVeil;
    const [along, across] = [place.xy.dot(anvilWind).toVar(), place.y.mul(anvilWind.x).sub(place.x.mul(anvilWind.y)).toVar()];
    const at = vec2(along, across).add(areaDrift).toVar();
    const coarse = read('y', vec3(at.div(vec2(fibers.tiles[0] * fibers.longer[0], fibers.tiles[0])), 0.3)).toVar();
    const fine = read('y', vec3(at.div(vec2(fibers.tiles[1] * fibers.longer[1], fibers.tiles[1])).add(vec2(0, coarse.mul(fibers.bent))), 0.7));
    const down = ease(along.sub(anvil.place.dot(anvilWind)).div(anvilConfig.farDown).add(0.5)).toVar();
    const strands = coarse.mul(1 - fibers.fine).add(fine.mul(fibers.fine)).mul(fibers.contrast).mul(mix(float(fibers.upwind), 1, down)).add(0.5).clamp(0, 1).toVar();
    // In some parts it is wide and in others the cloud ends crisply, or it would be an even fur around all of the anvil.
    const part = mix(float(parts[0]), parts[1], ease(read('y', vec3(at.div(cloudDetail.areas.tile), 0.5)).mul(0.9).add(0.5)));
    const reach = mix(float(upwind), downwind, down).mul(part).mul(mix(float(fibers.least), 1, strands));
    const left = distance.max(0).div(reach).oneMinus().max(0).toVar();
    const below = topHeight.sub(place.z).toVar();
    // The rays begin at the box of the cloud, and a side of it would be seen as a line in the sky.
    const toSide = place.xy.sub(from.xy).min(to.xy.sub(place.xy)).toVar();
    return left.mul(left).mul(mix(float(fibers.between), 1, strands)).mul(ease(below.sub(begin).div(full - begin)).oneMinus()).mul(ease(below.div(above).add(1)))
      .mul(ease(anvilRimAt(place.xy).div(within).add(1))).mul(ease(toSide.x.min(toSide.y).div(beforeBox))).mul(extinction);
  }).setLayout({ name: 'veilOfAnvil', type: 'float', inputs: [{ name: 'place', type: 'vec3' }, { name: 'distance', type: 'float' }] });

  /** `detailAt`. Has to be called inside `Fn`. */
  function detailAt(place: Vector3Node, spread: Float, use: DetailUse = {}): Float {
    const { isRough, wildness, tail: inTail, pouches } = use;
    const { x, y, z } = place;
    const detail = float(0).toVar();
    If(spread.lessThan(1), () => {
      const turned = vec2(x, y).sub(lean.mul(z.sub(base))).toVar();
      const high = lowShare(z).oneMinus().toVar();
      const r = turned.length().toVar();
      const outside = ease(r.sub(tower.z).div(cloudDetail.turningEdge)).toVar();
      const lumps = float(0).toVar();
      If(high.lessThan(1), () => {
        const all = high.oneMinus().toVar();
        if (inTail) {
          const share = all.mul(inTail).toVar();
          If(share.greaterThan(0), () => { lumps.addAssign(tailLumps(place, share, use).mul(share)); });
          all.mulAssign(inTail.oneMinus());
        }
        if (isRough) {
          const turn = ringShare(r).lessThan(0.5).select(wallTurn, towerTurn).toVar();
          If(all.greaterThan(0), () => { lumps.addAssign(bandsAt(turn, turned, z).mul(all)); });
          wildness?.addAssign(all.mul(0.5));
          return;
        }
        const beside = ringShare(r).toVar();
        const low = float(0).toVar();
        // A loop, because the same code twice makes every ray slower, also those that never get here.
        Loop({ start: int(0), end: int(2), type: 'int', condition: '<' }, ({ i }) => {
          const share = i.equal(0).select(beside.oneMinus(), beside).toVar();
          If(share.mul(all).greaterThan(0), () => {
            low.addAssign(baseLumps(i.equal(0).select(wallTurn, towerTurn).toVar(), turned, z, share.mul(all).toVar(), use).mul(share));
          });
        });
        lumps.addAssign(low.mul(all));
      });
      Loop({ start: int(0), end: int(2), type: 'int', condition: '<' }, ({ i }) => {
        const share = i.equal(0).select(outside.oneMinus(), outside).mul(high).toVar();
        If(share.greaterThan(0), () => { lumps.addAssign(headsAt(i.equal(0).select(towerTurn, vec2(1, 0)).toVar(), turned, z, spread, share, use).mul(share)); });
      });
      detail.addAssign(lumps.mul(spread.oneMinus()));
    });
    If(spread.greaterThan(0), () => { detail.addAssign(sheetAt(place, pouches ?? float(0)).mul(spread)); });
    return detail;
  }

  /**
   * Distance to the surface with its lumps, m, negative inside. `use` as in `detailAt`. Also makes `edge` of the shape softer or
   * crisper, so `densityFrom` comes after it. Has to be called inside `Fn`.
   */
  function surfaceAt(place: Vector3Node, { distance, lumps, edge: soft, spread, tail: inTail, pouches }: CloudShapeNodes, use?: DetailUse): Float {
    const surface = distance.toVar();
    // Elsewhere the lumps cannot change whether there is cloud, or that it has its full density.
    const [softest, crispest] = cloudDensity.softness;
    If(distance.lessThan(lumps).and(distance.greaterThan(lumps.add(soft.mul(softest)).negate())), () => {
      const wildness = float(0).toVar();
      surface.subAssign(lumps.mul(detailAt(place, spread, { ...use, wildness, tail: inTail, pouches })));
      soft.mulAssign(mix(float(softest), crispest, wildness).sub(1).mul(spread.oneMinus()).add(1));
    });
    return surface;
  }

  /** `cloudAt` for a surface distance. `blur`, m, spreads the edge to both sides, for places that stand for a larger cell. */
  const densityFrom = (surface: Float, { edge: soft, density }: CloudShapeNodes, blur?: Float): Float => blur
    ? density.mul(ease(blur.div(2).sub(surface).div(soft.add(blur))))
    : density.mul(ease(surface.negate().div(soft)));

  /** How much the relief of the underside is that of the tiers or, times `grooves`, of the grooves, 0..1. Between them it only has soft bands. */
  const reliefAt = (place: Vector3Node, grooves: Float): Float => {
    const r = place.xy.sub(lean.mul(place.z.sub(base))).length().toVar();
    return tearing(r, place.z).torn.max(groovesFrom(r).mul(grooves));
  };

  /** From a position in the scene to one around the mesocyclone. Exact only near the storm if both are far from the origin. */
  const placeOf = (position: Vector3Node): Vector3Node => vec3(position.x.sub(pos.x), position.z.negate().sub(pos.y), position.y);

  let shown: CloudField | null = null;
  const setField = (field: CloudField) => {
    shown = field;
    noise.value.dispose();
    noise.value = noiseTexture(withSlopes(field.noise.data, noiseSize), noiseSize);
    base.value = field.base;
    topHeight.value = field.top;
    scale.value = field.scale;
    steepness.value = field.steepness;
    stormSlope.value = field.slope;
    lean.value.set(...field.lean);
    toOpen.value.set(...field.inflow);
    anvilWind.value.set(...field.anvilWind);
    lineAlong.value.set(...field.line);
  };

  return {
    pos,
    anvilWind: anvilWind as Vector2Node,
    /** Unit vector to the side from which the air flows in, where no rain hides the horizon. */
    toOpen,
    /** Height of the flat base, m. */
    bottom: bottom as Float,
    /** The box outside of which there is no cloud, as places. */
    from: from as Vector3Node,
    to: to as Vector3Node,
    present: present as Float,
    /** `createCloudNoise` in `x` and `y`: a tile is 1 wide. */
    noise,
    placeOf,
    shapeAt,
    anvilRimAt,
    anvilOver,
    onTowerWall,
    surfaceAt,
    densityFrom,
    reliefAt,
    /** Optical thickness of 1 m of the ice that falls from the anvil, `cloudDrawing.ice`, at a place this far from the cloud, m. */
    iceAt: (place: Vector3Node, distance: Float): Float => {
      const { extinction, below, beside, heights } = cloudDrawing.ice;
      const away = place.xy.sub(flank.place).toVar();
      const toRight = away.x.mul(flank.along.y).sub(away.y.mul(flank.along.x));
      return distance.max(0).div(-below).exp().mul(extinction).mul(toRight.smoothstep(...beside)).mul(place.z.smoothstep(...heights));
    },
    detailAt,
    veilAt,
    /** The noise of the run, -1 to 1, at a place given in tiles: round heads in `x`, smooth in `y`. For the funnel too. */
    noiseAt: read,

    /** `cloudAt` at a position in the scene, 0..1. */
    densityAt: Fn(([position]: [Vector3Node]) => {
      const place = placeOf(position).toVar();
      const shape = shapeAt(place);
      return densityFrom(surfaceAt(place, shape), shape);
    }),

    /** Shows this moment from the next picture on. `origin` as in `StormNodes.update`. Returns the frame of the CPU. */
    update(field: CloudField, state: StormState, origin: Vec2 = [0, 0]): CloudFrame {
      if (field !== shown) setField(field);
      const frame = cloudFrame(field, state);
      const [east, north] = frame.pos;
      pos.value.set(east - origin[0], north - origin[1]);
      bottom.value = frame.bottom;
      ragged.value = frame.ragged;
      edge.value = frame.edge;
      tower.value.set(frame.tower.x, frame.tower.y, frame.tower.radius, frame.tower.top);
      for (const [i, value] of lineValues.entries()) value.fromArray(frame.line, 4 * i);
      const { x, y, along, heavyX, heavyY, columnX, columnY, ...flankNumbers } = frame.flank;
      flank.place.value.set(x, y);
      flank.along.value.set(...along);
      flank.heavy.value.set(heavyX, heavyY);
      flank.column.value.set(columnX, columnY);
      for (const [name, value] of Object.entries(flankNumbers)) flank[name as keyof typeof flankNumbers].value = value;
      const { each: [first, second, third] } = frame.waves;
      rimWaves.east.value.set(first[0], second[0], third[0]);
      rimWaves.north.value.set(first[1], second[1], third[1]);
      rimWaves.start.value.set(first[2], second[2], third[2]);
      rimWaves.rim.value = frame.waves.rim;
      const { x: anvilX, y: anvilY, ...anvilNumbers } = frame.anvil;
      anvil.place.value.set(anvilX, anvilY);
      for (const [name, value] of Object.entries(anvilNumbers)) anvil[name as keyof typeof anvilNumbers].value = value;
      const lower = (lowering: Lowering, out: Vector4) => out.set(lowering.east - east, lowering.north - north, lowering.radius, lowering.bottom);
      lower(frame.wall, wall.value);
      lower(frame.collar, collar.value);
      const { along: tailAlong, depth: _, ...tailNumbers } = frame.tail;
      tail.along.value.set(...tailAlong);
      for (const [name, value] of Object.entries(tailNumbers)) tail[name as keyof typeof tailNumbers].value = value;
      plates.value = frame.plates;
      wallTop.value = frame.wallTop;
      wallLumps.value = frame.wallLumps;
      tierLumps.value = frame.tierLumps;
      wallTilt.value = frame.wallTilt;
      wallSide.value.set(...frame.wallSide);
      slot.radius.value = frame.slot.radius;
      slot.halfWidth.value = frame.slot.halfWidth;
      slot.top.value = frame.slot.top;
      slot.middle.value.set(...frame.slot.middle);
      slot.end.value.set(...frame.slot.end);
      towerTurn.value.set(...frame.towerTurn);
      wallTurn.value.set(...frame.wallTurn);
      const moved: Vec2 = [east - frame.drift[0], north - frame.drift[1]];
      const [wx, wy] = field.anvilWind;
      for (const [i, tile] of tiles.entries()) {
        rises[i as 0 | 1].value = wrap(frame.rise, tile);
        drifts[i as 0 | 1].value.set(
          wrap((moved[0] * wx + moved[1] * wy) / cloudDetail.streaks, tile), wrap(moved[1] * wx - moved[0] * wy, tile),
        );
      }
      areaDrift.value.set(wrap(moved[0] * wx + moved[1] * wy, cloudDetail.areas.tile), wrap(moved[1] * wx - moved[0] * wy, cloudDetail.areas.tile));
      pouchDrift.value = wrap(moved[0] * wx + moved[1] * wy, cloudDetail.coarseTile);
      for (const [i, tile] of baseTiles.entries()) baseRises[i as 0 | 1].value = wrap(frame.rise * cloudDetail.baseRise / cloudDetail.rise, tile);
      const inward = frame.rise * cloudDetail.inward / cloudDetail.rise;
      for (const [i, tile] of [cloudDetail.fineTile, cloudDetail.baseTile, tiers.spacing * inBase.tiers].entries()) comesIn[i as 0 | 1 | 2].value = wrap(inward, tile);
      tail.comesIn.value = wrap(frame.rise * tailCloud.detail.speed / cloudDetail.rise, cloudDetail.baseTile * tailCloud.detail.longer);
      plateRise.value = wrap(frame.rise, platesConfig.spacing);
      const { from: lowest, to: highest } = cloudBox(frame);
      from.value.set(lowest[0] - east, lowest[1] - north, lowest[2]);
      to.value.set(highest[0] - east, highest[1] - north, highest[2]);
      present.value = 1;
      return frame;
    },
  };
}
