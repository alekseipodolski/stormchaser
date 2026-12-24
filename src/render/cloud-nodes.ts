import {
  Data3DTexture, LinearFilter, RepeatWrapping, RGFormat, UnsignedByteType, Vector2, Vector3, Vector4,
} from 'three/webgpu';
import type { Node } from 'three/webgpu';
import { cos, float, Fn, If, int, Loop, mix, renderGroup, sin, sqrt, texture3D, uniform, uniformArray, vec2, vec3, vec4 } from 'three/tsl';
import type { Vec2 } from '../atmosphere/types';
import {
  anvil as anvilConfig, clearSlot, cloudDensity, cloudDetail, flankingLine, tower as towerConfig, wallCloud,
} from '../config/cloud';
import { cloudDrawing } from '../config/cloud-drawing';
import { cloudBox, cloudFrame } from '../storm/cloud';
import type { CloudField, CloudFrame, Lowering } from '../storm/cloud';
import { noiseSize } from '../storm/cloud-noise';
import type { StormState } from '../storm/types';

// The shape of the cloud of src/storm/cloud.ts for shaders, line by line the same formulas. A `place` is [east, north, up] in
// m from the mesocyclone at the ground. The CPU subtracts the mesocyclone with 64 bits, so nothing is lost far from the origin.

type Float = Node<'float'>;
type Vector2Node = Node<'vec2'>;
type Vector3Node = Node<'vec3'>;

/** What `cloudShapeAt` writes, and `clear`, the result of `cloudDistanceAt`. */
export interface CloudShapeNodes {
  readonly distance: Float;
  readonly lumps: Float;
  readonly edge: Float;
  readonly density: Float;
  readonly spread: Float;
  /** A ray can go this far without looking, m; 0 or less near the cloud. */
  readonly clear: Float;
}

/** What the detail is read for. Without any of it, it is that of the CPU. */
export interface DetailUse {
  /** Distance from the eye, m: with the finest detail that only the picture has, and without what is too small to be seen. */
  readonly reach?: Float;
  /** A variable to which the slope of the lumps of the underside toward `toOpen` is added, 1/m. */
  readonly rising?: Float;
  /** For light that has gone through the cloud: of the lumps of the underside only the middle size. */
  readonly isRough?: boolean;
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

/** Steepest slope of the lumps, 1 / texel, that the texture can hold. */
const steepest = 0.5;

const slopeByte = (change: number) => Math.round(Math.min(Math.max(change / 255 / steepest, -1), 1) * 127.5 + 127.5); // over two texels

/** The slope of the lumps along x and y at each texel of the noise, so that light can fall on them. */
function slopesOf(data: Uint8Array, size: number): Uint8Array {
  const slopes = new Uint8Array(size ** 3 * 2);
  const lumps = (x: number, y: number, z: number) => data[((z * size + (y + size) % size) * size + (x + size) % size) * 2] ?? 0;
  for (let i = 0; i < size ** 3; i++) {
    const [x, y, z] = [i % size, Math.floor(i / size) % size, Math.floor(i / size ** 2)];
    slopes[2 * i] = slopeByte(lumps(x + 1, y, z) - lumps(x - 1, y, z));
    slopes[2 * i + 1] = slopeByte(lumps(x, y + 1, z) - lumps(x, y - 1, z));
  }
  return slopes;
}

function noiseTexture(data: Uint8Array, size: number): Data3DTexture {
  const pattern = new Data3DTexture(data as Uint8Array<ArrayBuffer>, size, size, size);
  pattern.format = RGFormat;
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
  const lean = pair();
  const toOpen = pair();
  const anvilWind = pair();
  const bottom = number();
  const ragged = number();
  const edge = number(1);
  const tower = uniform(new Vector4()).setGroup(renderGroup); // x, y, radius, top
  const lineValues = Array.from({ length: flankingLine.towers }, () => new Vector4());
  const line = uniformArray<'vec4'>(lineValues, 'vec4');
  const flank = {
    place: pair(), along: pair(), length: number(1), radius: number(), widening: number(), heavy: pair(), reach: number(1),
    rise: number(), top: number(), shoulder: number(1), edge: number(1),
  };
  const anvil = { place: pair(), radius: number(), length: number(1), overRain: number(), thickness: number(), density: number() };
  /** x and y from the mesocyclone, radius, bottom. */
  const wall = uniform(new Vector4()).setGroup(renderGroup);
  const collar = uniform(new Vector4()).setGroup(renderGroup);
  const wallTop = number();
  const wallLumps = number();
  const wallTilt = number();
  const wallSide = pair();
  const slot = { radius: number(), halfWidth: number(1), top: number(), middle: pair(), end: pair() };
  const towerTurn = pair();
  const wallTurn = pair();
  /** How far the detail has moved, reduced to one tile: of the large lumps and of the small ones, and then of those of the base. */
  const tiles = [cloudDetail.coarseTile, cloudDetail.fineTile] as const;
  const wispShares = [1 - cloudDetail.fineWisps, cloudDetail.fineWisps] as const;
  const rises = [number(), number()] as const;
  const drifts = [pair(), pair()] as const; // along the wind of the anvil and across it
  const baseTiles = [cloudDetail.baseTile, cloudDetail.finestTile] as const;
  const baseRises = [number(), number()] as const;
  const present = number();
  /** The box of `cloudBox`, from the mesocyclone. */
  const from = triple();
  const to = triple();
  const noise = texture3D(noiseTexture(new Uint8Array(2 * 4 ** 3), 4));
  const slopes = texture3D(noiseTexture(new Uint8Array(2 * 4 ** 3), 4));

  function loweringDistance(lowering: Node<'vec4'>, away: Float, z: Float): Float {
    const { slope } = wallCloud;
    const side = away.sub(lowering.z).sub(z.sub(lowering.w).max(0).mul(slope)).div(Math.sqrt(1 + slope * slope)).toVar();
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

  /** `cloudShapeAt` and `cloudDistanceAt`, whose `climb` it takes. Has to be called inside `Fn`. */
  function shapeAt(place: Vector3Node, climb: Float = float(1)): CloudShapeNodes {
    const { x, y, z } = place;
    const up = z.sub(base).toVar();
    const side = vec2(x, y).sub(tower.xy).sub(lean.mul(up)).length().sub(tower.z).toVar();
    const upright = cut(side, z.sub(tower.w), tower.z.mul(towerConfig.shoulder)).toVar();
    for (let i = 0; i < flankingLine.towers; i++) {
      const one = line.element(i);
      const dz = z.sub(z.clamp(bottom, one.w.sub(one.z).max(bottom)));
      upright.assign(join(upright, vec3(vec2(x, y).sub(one.xy), dz).length().sub(one.z).toVar(), flankingLine.merge));
    }

    const fromFlank = vec2(x, y).sub(flank.place).toVar();
    const core = capsule(
      fromFlank.dot(flank.along).toVar(), fromFlank.y.mul(flank.along.x).sub(fromFlank.x.mul(flank.along.y)).toVar(),
      flank.radius, flank.length, 0,
    );
    const fromHeavy = vec2(x, y).sub(flank.heavy).div(flank.reach).toVar();
    const underside = flank.rise.mul(fromHeavy.dot(fromHeavy).min(1)).add(scale.mul(cloudDetail.flankLumps)).sub(up);
    const sides = core.sub(flank.widening.mul(up)).div(sqrt(flank.widening.mul(flank.widening).add(1))).max(underside).toVar();
    const rainy = cut(sides, z.sub(flank.top), flank.shoulder).toVar();

    const fromAnvil = vec2(x, y).sub(anvil.place).toVar();
    const downwind = fromAnvil.dot(anvilWind).toVar();
    const across = fromAnvil.y.mul(anvilWind.x).sub(fromAnvil.x.mul(anvilWind.y)).toVar();
    const rim = join(
      capsule(downwind, across, anvil.radius, anvil.length, anvilConfig.widening), core.sub(anvil.overRain).toVar(), anvilConfig.edge,
    ).toVar();
    const inward = rim.div(-anvilConfig.edge).clamp(0, 1).toVar();
    const thickness = anvil.thickness.mul(inward).mul(inward.negate().add(2)).div(downwind.max(0).div(anvilConfig.thinning).add(1));
    const flat = rim.max(z.sub(topHeight)).max(topHeight.sub(thickness).sub(z)).toVar();

    const forward = vec2(x, y).dot(slot.middle).toVar();
    const sideways = y.mul(slot.middle.x).sub(x.mul(slot.middle.y)).abs().toVar();
    const arc = slot.end.x.mul(sideways).greaterThan(slot.end.y.mul(forward)).select(
      vec2(forward, sideways).sub(slot.end.mul(slot.radius)).length(),
      vec2(x, y).length().sub(slot.radius).abs(),
    );
    const gap = arc.sub(slot.halfWidth).max(z.sub(slot.top)).toVar();
    const toWall = wallDistance(x, y, z);
    const toCollar = loweringDistance(collar, vec2(x, y).sub(collar.xy).length(), z).toVar();

    const body = join(upright, rainy, flankingLine.merge).toVar();
    body.assign(cut(body, bottom.sub(z).toVar(), 100));
    body.assign(cut(body, gap.negate(), clearSlot.edge));
    const [middle, outer] = wallCloud.lumpsFrom;
    const torn = ease(body.sub(toWall).div(wallCloud.merge)).mul(ease(vec2(x, y).length().div(wall.z.max(1)).sub(middle).div(outer - middle)));
    const least = ragged.add(wallLumps.max(ragged).sub(ragged).mul(torn)).toVar();
    body.assign(join(body, join(toWall, toCollar, wallCloud.merge).toVar(), wallCloud.merge));

    const { towerLumps, flankLumps, anvilLumps, rimHeads, rimFrom, rimTo, rimDepth, baseDepth, flankDepth, mix: blend } = cloudDetail;
    const spread = upright.sub(rainy.add(blend).min(flat)).div(2 * blend).add(0.5).clamp(0, 1).toVar();
    const icy = rainy.sub(flat).div(2 * blend).add(0.5).clamp(0, 1).toVar();
    const sheet = anvil.density.sub(cloudDensity.flank).mul(icy).add(cloudDensity.flank);
    const heads = ease(downwind.div(anvil.radius.max(1)).sub(rimFrom).div(rimTo - rimFrom)).mul(ease(rim.div(rimDepth).add(1))).mul(rimHeads).toVar();
    const streaky = spread.mul(heads.oneMinus()).toVar();
    const sheetLumps = icy.mul(anvilLumps - flankLumps).add(flankLumps);
    const sheetEdge = scale.mul(cloudDensity.anvilEdge).max(edge).sub(flank.edge).mul(icy).add(flank.edge).toVar();
    const lumps = sheetLumps.sub(towerLumps).mul(spread).add(towerLumps).mul(scale);
    const above = ease(z.sub(bottom).div(spread.mul(flankDepth - baseDepth).add(baseDepth))).toVar();
    const uprightEdge = edge.mul(above.mul(1 - cloudDensity.baseEdge).add(cloudDensity.baseEdge)).toVar();
    const distance = join(body, flat, scale.mul(anvilConfig.flare)).toVar();
    const toBase = bottom.sub(z).min(distance).sub(ragged).div(climb);
    const toLowerings = toWall.sub(ragged.max(wallLumps)).min(toCollar.sub(ragged)).sub(wallCloud.merge / 2).div(steepness);
    return {
      distance,
      lumps: least.add(lumps.max(least).sub(least).mul(above)).toVar(),
      edge: uprightEdge.add(sheetEdge.sub(uprightEdge).mul(streaky)).toVar(),
      density: sheet.sub(1).mul(spread).add(1).mul(present).toVar(),
      spread: streaky,
      clear: distance.sub(towerLumps).div(steepness).max(toBase.min(toLowerings)).toVar(),
    };
  }

  const sample = (from3D: typeof noise, place: Vector3Node): Node<'vec4'> => vec4(from3D.sample(place.add(0.5 / noiseSize)).level(int(0))).mul(2).sub(1);
  /** One value of the noise, -1 to 1, at a place given in tiles. */
  const read = (channel: 'x' | 'y', place: Vector3Node): Float => sample(noise, place)[channel];

  /**
   * `baseLumps`, and with `reach`, the distance from the eye, m, the finest detail that only the picture has. Adds the slope of
   * them toward `toOpen` times `share` to the variable `rising`, 1/m. That of the bands is without their change of direction.
   */
  function baseLumps(turn: Vector2Node, at: Vector2Node, z: Float, share: Float, reach?: Float, rising?: Float): Float {
    const { baseShares: [large, small, smallest], spiral, spiralFrom, finestShare, finestReach, smallestReach } = cloudDetail;
    const seen = vec2(at.dot(turn), at.y.mul(turn.x).sub(at.x.mul(turn.y))).toVar();
    const square = at.dot(at).toVar();
    const twist = square.div(square.add(spiralFrom ** 2)).mul(-spiral).toVar();
    const [c, s] = [cos(twist).toVar(), sin(twist).toVar()];
    const turnBack = (v: Vector2Node) => vec2(v.x.mul(c).add(v.y.mul(s)), v.y.mul(c).sub(v.x.mul(s)));
    const drawnOut = turnBack(seen).toVar();
    const open = vec2(toOpen.dot(turn), toOpen.y.mul(turn.x).sub(toOpen.x.mul(turn.y))).toVar();
    const lumps = float(0).toVar();
    /** One size of the lumps. */
    const add = (place: Vector2Node, up: Float, tile: number, weight: number | Float, side: Vector2Node, relief = 1) => {
      const inTiles = vec3(place, z.sub(up)).div(tile).toVar();
      lumps.addAssign(read('x', inTiles).mul(weight));
      rising?.addAssign(sample(slopes, inTiles).xy.dot(side).mul(steepest * noiseSize / tile).mul(weight).mul(share).mul(relief));
    };
    const openInBands = turnBack(open).toVar();
    add(drawnOut, rises[0], tiles[0], large, openInBands);
    add(drawnOut, rises[1], tiles[1], small, openInBands);
    if (!reach) {
      add(seen, baseRises[0], baseTiles[0], smallest, open);
      return lumps;
    }
    If(reach.lessThan(smallestReach[1]), () => {
      add(seen, baseRises[0], baseTiles[0], reach.smoothstep(...smallestReach).oneMinus().mul(smallest), open, cloudDrawing.fineRelief);
    });
    If(reach.lessThan(finestReach[1]), () => {
      // Only inward, so that nothing gets out of the bound.
      const weight = reach.smoothstep(...finestReach).oneMinus().mul(finestShare / 2).toVar();
      add(seen, baseRises[1], baseTiles[1], weight, open, cloudDrawing.fineRelief);
      lumps.subAssign(weight);
    });
    return lumps;
  }

  /** How much of the detail at a height is that of the underside, 0..1. */
  const lowShare = (z: Float): Float => ease(z.sub(bottom).div(wallCloud.above)).oneMinus();
  /** How much of the turning of the wall cloud has given way to that of the tower at a distance from the middle, 0..1. */
  const ringShare = (r: Float): Float => {
    const [inner, outer] = cloudDetail.wallRing;
    return ease(r.div(wall.z.max(1)).sub(inner).div(outer - inner));
  };

  /** The bands of the underside alone, for its shadow on itself. */
  function bandsAt(turn: Vector2Node, at: Vector2Node, z: Float): Float {
    const { baseShares: [, small], spiral, spiralFrom } = cloudDetail;
    const seen = vec2(at.dot(turn), at.y.mul(turn.x).sub(at.x.mul(turn.y))).toVar();
    const square = at.dot(at).toVar();
    const twist = square.div(square.add(spiralFrom ** 2)).mul(-spiral).toVar();
    const [c, s] = [cos(twist).toVar(), sin(twist).toVar()];
    return read('x', vec3(seen.x.mul(c).add(seen.y.mul(s)), seen.y.mul(c).sub(seen.x.mul(s)), z.sub(rises[1])).div(tiles[1])).mul(small);
  }

  /** `detailAt`. Has to be called inside `Fn`. */
  function detailAt(place: Vector3Node, spread: Float, use: DetailUse = {}): Float {
    const { reach, rising, isRough } = use;
    const { x, y, z } = place;
    const detail = float(0).toVar();
    If(spread.lessThan(1), () => {
      const turned = vec2(x, y).sub(lean.mul(z.sub(base))).toVar();
      const fine = spread.oneMinus().mul(cloudDetail.fineShare).toVar();
      const turning = (turn: Vector2Node): Float => {
        const seen = vec2(turned.dot(turn), turned.y.mul(turn.x).sub(turned.x.mul(turn.y))).toVar();
        const [large, small] = [0, 1].map((i) => read('x', vec3(seen, z.sub(rises[i as 0 | 1])).div(tiles[i as 0 | 1])));
        return mix(large ?? 0, small ?? 0, fine);
      };
      const high = lowShare(z).oneMinus().toVar();
      const r = turned.length().toVar();
      const outside = ease(r.sub(tower.z).div(cloudDetail.turningEdge)).toVar();
      const lumps = float(0).toVar();
      If(high.lessThan(1), () => {
        if (isRough) {
          const turn = ringShare(r).lessThan(0.5).select(wallTurn, towerTurn).toVar();
          lumps.addAssign(bandsAt(turn, turned, z).mul(high.oneMinus()));
          return;
        }
        const beside = ringShare(r).toVar();
        const low = float(0).toVar();
        const all = high.oneMinus().toVar();
        // A loop, because the same code twice makes every ray slower, also those that never get here.
        Loop({ start: int(0), end: int(2), type: 'int', condition: '<' }, ({ i }) => {
          const share = i.equal(0).select(beside.oneMinus(), beside).toVar();
          If(share.greaterThan(0), () => {
            low.addAssign(baseLumps(i.equal(0).select(wallTurn, towerTurn).toVar(), turned, z, share.mul(all), reach, rising).mul(share));
          });
        });
        lumps.addAssign(low.mul(all));
      });
      Loop({ start: int(0), end: int(2), type: 'int', condition: '<' }, ({ i }) => {
        const share = i.equal(0).select(outside.oneMinus(), outside).mul(high).toVar();
        If(share.greaterThan(0), () => { lumps.addAssign(turning(i.equal(0).select(towerTurn, vec2(1, 0)).toVar()).mul(share)); });
      });
      detail.addAssign(lumps.mul(spread.oneMinus()));
    });
    If(spread.greaterThan(0), () => {
      const along = vec2(x, y).dot(anvilWind).div(cloudDetail.streaks).toVar();
      const across = y.mul(anvilWind.x).sub(x.mul(anvilWind.y)).toVar();
      const wisps = tiles.map((tile, i) => read('y', vec3(vec2(along, across).add(drifts[i as 0 | 1]), z).div(tile)).mul(wispShares[i as 0 | 1]))
        .reduce((sum, part) => sum.add(part));
      detail.addAssign(wisps.mul(spread));
    });
    return detail;
  }

  /** Distance to the surface with its lumps, m, negative inside. `use` as in `detailAt`. Has to be called inside `Fn`. */
  function surfaceAt(place: Vector3Node, { distance, lumps, edge: soft, spread }: CloudShapeNodes, use?: DetailUse): Float {
    const surface = distance.toVar();
    // Elsewhere the lumps cannot change whether there is cloud, or that it has its full density.
    If(distance.lessThan(lumps).and(distance.greaterThan(lumps.add(soft).negate())), () => {
      surface.subAssign(lumps.mul(detailAt(place, spread, use)));
    });
    return surface;
  }

  /** `cloudAt` for a surface distance. `blur`, m, spreads the edge to both sides, for places that stand for a larger cell. */
  const densityFrom = (surface: Float, { edge: soft, density }: CloudShapeNodes, blur?: Float): Float => blur
    ? density.mul(ease(blur.div(2).sub(surface).div(soft.add(blur))))
    : density.mul(ease(surface.negate().div(soft)));

  /** From a position in the scene to one around the mesocyclone. Exact only near the storm if both are far from the origin. */
  const placeOf = (position: Vector3Node): Vector3Node => vec3(position.x.sub(pos.x), position.z.negate().sub(pos.y), position.y);

  let shown: CloudField | null = null;
  const setField = (field: CloudField) => {
    shown = field;
    noise.value.dispose();
    noise.value = noiseTexture(field.noise.data, noiseSize);
    slopes.value.dispose();
    slopes.value = noiseTexture(slopesOf(field.noise.data, noiseSize), noiseSize);
    base.value = field.base;
    topHeight.value = field.top;
    scale.value = field.scale;
    steepness.value = field.steepness;
    lean.value.set(...field.lean);
    toOpen.value.set(...field.inflow);
    anvilWind.value.set(...field.anvilWind);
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
    /** `createCloudNoise`: a tile is 1 wide. */
    noise,
    placeOf,
    shapeAt,
    surfaceAt,
    densityFrom,
    detailAt,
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
      const { x, y, along, heavyX, heavyY, ...flankNumbers } = frame.flank;
      flank.place.value.set(x, y);
      flank.along.value.set(...along);
      flank.heavy.value.set(heavyX, heavyY);
      for (const [name, value] of Object.entries(flankNumbers)) flank[name as keyof typeof flankNumbers].value = value;
      const { x: anvilX, y: anvilY, ...anvilNumbers } = frame.anvil;
      anvil.place.value.set(anvilX, anvilY);
      for (const [name, value] of Object.entries(anvilNumbers)) anvil[name as keyof typeof anvilNumbers].value = value;
      const lower = (lowering: Lowering, out: Vector4) => out.set(lowering.east - east, lowering.north - north, lowering.radius, lowering.bottom);
      lower(frame.wall, wall.value);
      lower(frame.collar, collar.value);
      wallTop.value = frame.wallTop;
      wallLumps.value = frame.wallLumps;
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
      for (const [i, tile] of baseTiles.entries()) baseRises[i as 0 | 1].value = wrap(frame.rise * cloudDetail.baseRise / cloudDetail.rise, tile);
      const { from: lowest, to: highest } = cloudBox(frame);
      from.value.set(lowest[0] - east, lowest[1] - north, lowest[2]);
      to.value.set(highest[0] - east, highest[1] - north, highest[2]);
      present.value = 1;
      return frame;
    },
  };
}
