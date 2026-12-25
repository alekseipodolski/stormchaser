import { ClampToEdgeWrapping, Data3DTexture, HalfFloatType, LinearFilter, RGBAFormat } from 'three/webgpu';
import type { Node } from 'three/webgpu';
import { Fn, int, mix, renderGroup, texture3D, uniform, vec2, vec3, vec4 } from 'three/tsl';
import type { Vec2 } from '../atmosphere/types';
import { precipitationMap } from '../config/precipitation';
import { rainDrawing } from '../config/rain';
import type { MapPair, StormMoment } from '../storm/moment';
import { packedLevels } from '../storm/precipitation';
import { createWindNodes } from './wind-nodes';

/**
 * The storm for shaders. All positions and directions are in the axes of the scene (x = east, y = up, z = minus north), so
 * `positionWorld` can be passed as it is. The functions work in every stage of a shader and in loops. Until the first
 * `update` there is no wind and no rain.
 */
export interface StormNodes {
  /** Wind relative to the ground, m/s, `windAt` on the CPU. */
  windAt(position: Node<'vec3'>): Node<'vec3'>;
  /** Pa, `pressureDeficitAt` on the CPU. */
  pressureDeficitAt(position: Node<'vec3'>): Node<'float'>;
  /** Rain in mm/h and the diameter of hail in mm, `precipAt` on the CPU. */
  precipAt(position: Node<'vec3'>): Node<'vec2'>;
  /** The same at a place around the mesocyclone: east, north, up, m. */
  rainAround(place: Node<'vec3'>): Node<'vec2'>;
  /**
   * The same without the edges of the cells of the map, for a picture of the rain. Its mean over a few cells is the same, but peaks are
   * a little lower. Four times as many reads.
   */
  smoothRainAround(place: Node<'vec3'>): Node<'vec2'>;
  /**
   * Shows this moment from the next picture on. Call it once per frame. `origin` is the point of the storm's coordinates,
   * east and north, that lies at the zero point of the scene.
   */
  update(moment: StormMoment, origin?: Vec2): void;
}

/** East and north of a position in the scene. */
const place = (position: Node<'vec3'>) => vec2(position.x, position.z.negate());

/** One is enough for the scene: every material that uses it reads the same textures and uniforms. */
export function createStormNodes(): StormNodes {
  const wind = createWindNodes();
  const mapShare = uniform(0).setGroup(renderGroup);

  const { cells, spacing, levelSpacing, west, south } = precipitationMap;
  const { soft } = rainDrawing;
  const maps = new Data3DTexture(new Uint16Array(cells * cells * packedLevels * 4), cells, cells, packedLevels);
  maps.format = RGBAFormat;
  maps.type = HalfFloatType;
  maps.minFilter = LinearFilter;
  maps.magFilter = LinearFilter;
  maps.wrapS = ClampToEdgeWrapping;
  maps.wrapT = ClampToEdgeWrapping;
  maps.wrapR = ClampToEdgeWrapping;
  maps.needsUpdate = true;
  const mapsNode = texture3D(maps);
  let shown: MapPair | null = null;
  const rainAround = Fn(([from]: [Node<'vec3'>]) => {
    const cell = vec3(from.xy.sub(vec2(west, south)).div(spacing), from.z.max(0).div(levelSpacing));
    const values = vec4(mapsNode.sample(cell.add(0.5).div(vec3(cells, cells, packedLevels))).level(int(0))).toVar();
    return mix(values.xy, values.zw, mapShare);
  });

  // Between the cells the map is linear, so its slope jumps at their edges. A ray that runs along such an edge adds up the same jump all the
  // way. Here it is a cubic curve across the map, from four linear reads at places between the cells: C. Sigg and M. Hadwiger, GPU Gems 2
  // (2005), chapter 20. The curves are those of D. Mitchell and A. Netravali (1988) with C = 0 (both known from memory): `soft` 1 is a
  // B-spline, which spreads the rain at its edges too much, and 0 goes through the values of the map in steps. Upward it stays linear.
  const smoothRainAround = Fn(([from]: [Node<'vec3'>]) => {
    const cell = from.xy.sub(vec2(west, south)).div(spacing).toVar();
    const lower = cell.floor().toVar();
    const f = cell.sub(lower).toVar();
    const g = f.oneMinus().toVar();
    // Weights of the cells -1, 0, 1 and 2 from `lower`. The first two and the last two are read together.
    const [first, last] = [g.mul(g).mul(g).mul(soft / 6).toVar(), f.mul(f).mul(f).mul(soft / 6).toVar()];
    const second = f.mul(12 - 9 * soft).add(12 * soft - 18).mul(f).mul(f).add(6 - 2 * soft).div(6);
    const before = first.add(second).toVar();
    const after = before.oneMinus().toVar();
    const a = lower.add(0.5).sub(first.div(before)).div(cells).toVar();
    const b = lower.add(1.5).add(last.div(after)).div(cells).toVar();
    const level = from.z.max(0).div(levelSpacing).add(0.5).div(packedLevels).toVar();
    const read = (x: Node<'float'>, y: Node<'float'>) => vec4(mapsNode.sample(vec3(x, y, level)).level(int(0)));
    const lowerRow = read(a.x, a.y).mul(before.x).add(read(b.x, a.y).mul(after.x));
    const upperRow = read(a.x, b.y).mul(before.x).add(read(b.x, b.y).mul(after.x));
    const values = lowerRow.mul(before.y).add(upperRow.mul(after.y)).toVar();
    return mix(values.xy, values.zw, mapShare);
  });

  return {
    windAt: Fn(([position]: [Node<'vec3'>]) => {
      const { x: east, y: north, z: up } = wind.wind(place(position), position.y).toVar();
      return vec3(east, up, north.negate());
    }),
    pressureDeficitAt: (position) => wind.pressureDeficit(place(position), position.y),
    precipAt: (position) => rainAround(vec3(place(position).sub(wind.pos), position.y)),
    rainAround,
    smoothRainAround,
    update({ run, state, maps: pair, mapShare: share }, origin = [0, 0]) {
      wind.update(run.wind, state, origin);
      mapShare.value = share;
      if (pair === shown) return;
      shown = pair;
      maps.image.data = pair.data;
      maps.needsUpdate = true;
    },
  };
}
