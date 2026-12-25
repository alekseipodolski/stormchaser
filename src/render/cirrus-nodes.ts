import { DataTexture, LinearFilter, LinearMipmapLinearFilter, RepeatWrapping, RGBAFormat, UnsignedByteType, Vector2 } from 'three/webgpu';
import type { Node } from 'three/webgpu';
import { exp, float, If, mix, renderGroup, texture, uniform, vec2, vec3, vec4 } from 'three/tsl';
import { ease } from '../atmosphere/numeric';
import { air } from '../config/sky';
import { cirrusDrawing as config, cirrusField } from '../config/cirrus';
import type { CirrusField } from '../storm/cirrus';
import type { StormMoment } from '../storm/moment';
import { henyeyGreenstein } from './cloud';
import type { Ray } from './rain-nodes';
import type { Sky } from './sky';

// The veil of cirrus of src/storm/cirrus.ts for shaders. It is thin, so a ray meets it at one place, and the map is read twice there.

type Float = Node<'float'>;
type Vector3Node = Node<'vec3'>;

const { asymmetry, even } = config;
const forward = asymmetry / (1 - even);
const [long, wide] = cirrusField.tile;

function mapTexture(map: Uint8Array | null): DataTexture {
  const size = map ? cirrusField.cells : 1;
  const result = new DataTexture(map ? new Uint8Array(map) : new Uint8Array(4), size, size, RGBAFormat, UnsignedByteType);
  result.minFilter = LinearMipmapLinearFilter;
  result.magFilter = LinearFilter;
  result.wrapS = RepeatWrapping;
  result.wrapT = RepeatWrapping;
  result.generateMipmaps = true;
  result.needsUpdate = true;
  return result;
}

const wrap = (value: number, period: number) => value - Math.floor(value / period) * period;

/** What a ray has met of it. */
export interface CirrusRay {
  readonly light: Vector3Node;      // without the air before it
  readonly through: Float;
  readonly distance: Float;         // m
}

export class CirrusNodes {
  /** 0 leaves it out. */
  readonly amount = uniform(1).setGroup(renderGroup);
  readonly #map = texture(mapTexture(null));
  readonly #height = uniform(10_000).setGroup(renderGroup);
  readonly #cover = uniform(0).setGroup(renderGroup);
  readonly #along = uniform(new Vector2(1, 0)).setGroup(renderGroup);
  /** Of the map and of the larger one, in tiles. */
  readonly #shift = uniform(new Vector2()).setGroup(renderGroup);
  readonly #shiftLarger = uniform(new Vector2()).setGroup(renderGroup);
  /** Share of the sunlight that is drawn for this height of the sun. */
  readonly #sunShare = uniform(1).setGroup(renderGroup);
  readonly #sky: Sky;
  #shown: CirrusField | null = null;

  constructor(sky: Sky) {
    this.#sky = sky;
  }

  update({ run: { cirrus }, state: { time, pos } }: StormMoment): void {
    const { along: [x, y], wind } = cirrus;
    if (cirrus !== this.#shown) {
      this.#shown = cirrus;
      this.#map.value.dispose();
      this.#map.value = mapTexture(cirrus.map);
      this.#height.value = cirrus.height;
      this.#cover.value = cirrus.cover;
      this.#along.value.set(x, y);
    }
    const { elevations: [from, until], share } = config.dusk;
    this.#sunShare.value = share + (1 - share) * ease((this.#sky.sun.apparentElevation * 180 / Math.PI - from) / (until - from));
    const [east, north] = [pos[0] - wind[0] * time, pos[1] - wind[1] * time];
    const [ahead, left] = [(east * x + north * y) / long, (north * x - east * y) / wide];
    this.#shift.value.set(wrap(ahead, 1), wrap(left, 1));
    this.#shiftLarger.value.set(wrap(ahead / config.larger, 1), wrap(left / config.larger, 1));
  }

  /** Optical depth straight through it, at a place from the mesocyclone, seen by a pixel this wide, m. */
  #depthAt(place: Node<'vec2'>, wideness: Float): Float {
    const { x, y } = this.#along;
    const at = vec2(place.x.mul(x).add(place.y.mul(y)).div(long), place.y.mul(x).sub(place.x.mul(y)).div(wide)).toVar();
    const level = wideness.div(wide / cirrusField.cells).max(1).log2().toVar();
    const larger = vec4(this.#map.sample(at.div(config.larger).add(this.#shiftLarger)).level(level.sub(Math.log2(config.larger)).max(0))).toVar();
    const aside = larger.w.sub(0.5).mul(config.bent / wide);
    const map = vec4(this.#map.sample(at.add(this.#shift).add(vec2(0, aside))).level(level)).toVar();
    const ice = this.#cover.sub(larger.y).div(config.soft).add(0.5).smoothstep(0, 1);
    const veil = larger.z.mul(map.z).mul(4).mul(config.veil);
    return veil.add(map.x.mul(config.streak)).mul(ice).mul(this.amount);
  }

  /** What a ray meets of it. `spacing` is the way between two rays for every m of the distance. Has to be called inside `Fn`. */
  along({ eye, direction, toSun, spacing }: Pick<Ray, 'eye' | 'direction'> & { toSun: Vector3Node; spacing: Float }): CirrusRay {
    const sky = this.#sky;
    const light = vec3(0).toVar();
    const through = float(1).toVar();
    // The layer is round like the earth, or it would come down to the horizon only at an endless distance.
    const { planetRadius } = air;
    const slope = direction.z.mul(eye.z.add(planetRadius)).toVar();
    const above = this.#height.sub(eye.z).toVar();
    const rest = above.mul(above.add(eye.z.add(planetRadius).mul(2))).toVar();
    const inside = slope.mul(slope).add(rest).toVar();
    const root = inside.max(0).sqrt().toVar();
    const isBelow = above.greaterThan(0);
    const distance = isBelow.select(rest.div(slope.add(root).max(1)), rest.div(slope.sub(root).min(-1))).toVar();
    const isMet = isBelow.select(direction.z.greaterThan(0), direction.z.lessThan(0).and(inside.greaterThan(0)));
    If(this.amount.greaterThan(0).and(isMet).and(distance.lessThan(config.farthest[1])), () => {
      const steep = root.div(this.#height.add(planetRadius)).max(1 / config.thickest).toVar();
      const place = eye.xy.add(direction.xy.mul(distance));
      const straight = this.#depthAt(place, distance.mul(spacing).div(steep.pow(config.sharp))).mul(distance.smoothstep(...config.farthest).oneMinus()).toVar();
      const depth = straight.div(steep).toVar();
      // Most of the light goes on nearly in its direction, so of the sky behind only this is lost.
      through.assign(exp(depth.mul(asymmetry - 1)));
      const facing = direction.dot(toSun).toVar();
      const glow = mix(float(1), config.glow.share, facing.smoothstep(...config.glow.toSun));
      const phase = henyeyGreenstein(facing, forward).mul(glow).mul(1 - even).add(even / (4 * Math.PI));
      const toSunLeft = exp(straight.div(toSun.z.max(0.15)).mul((asymmetry - 1) / 2));
      const { above: fromSky, below: fromGround } = sky.ambient(this.#height);
      light.assign(sky.sunlight(this.#height).mul(this.#sunShare).mul(phase).mul(toSunLeft).mul(exp(depth.negate()).oneMinus())
        .add(fromSky.add(fromGround).div(2 * Math.PI).mul(through.oneMinus())));
    });
    return { light, through, distance };
  }
}
