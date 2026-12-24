import { ClampToEdgeWrapping, Data3DTexture, HalfFloatType, LinearFilter, RGBAFormat } from 'three/webgpu';
import type { Node } from 'three/webgpu';
import { Fn, int, mix, renderGroup, texture3D, uniform, vec2, vec3, vec4 } from 'three/tsl';
import type { Vec2 } from '../atmosphere/types';
import { precipitationMap } from '../config/precipitation';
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

  return {
    windAt: Fn(([position]: [Node<'vec3'>]) => {
      const { x: east, y: north, z: up } = wind.wind(place(position), position.y).toVar();
      return vec3(east, up, north.negate());
    }),
    pressureDeficitAt: (position) => wind.pressureDeficit(place(position), position.y),
    precipAt: (position) => rainAround(vec3(place(position).sub(wind.pos), position.y)),
    rainAround,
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
