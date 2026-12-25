import {
  Color, DataTexture, LinearFilter, LinearMipmapLinearFilter, NoColorSpace, RGBAFormat, RGFormat, RepeatWrapping,
  SRGBColorSpace, UnsignedByteType,
} from 'three/webgpu';
import type { Node } from 'three/webgpu';
import { float, ivec2, mix, texture, uint, vec2, vec3 } from 'three/tsl';
import { crops, division, land, surface as config } from '../config/field';
import type { Anchor } from './anchor';
import { cellSize, createDetailNoise, createGroundMap, cropNames, mapSize } from './ground-map';
import { smoothNoise } from './noise';

/** What the ground is like at a place. Everything can be blended, so a pixel that sees several fields gets their average. */
export interface GroundSample {
  /** Linear colors of the plants and of the soil between them. */
  readonly plant: Node<'vec3'>;
  readonly soil: Node<'vec3'>;
  /** Share of the soil that the plants hide. */
  readonly cover: Node<'float'>;
  /** Height of the plants, m. */
  readonly height: Node<'float'>;
  /** Wind at which the plants lean by half of the largest angle, m/s. */
  readonly bendSpeed: Node<'float'>;
  /** How much the plants take part in the waves of the wind, 0..1. */
  readonly waves: Node<'float'>;
  /** 1 for wheat with its ears. */
  readonly ears: Node<'float'>;
  /** 1 where the plants stand in rows. */
  readonly rows: Node<'float'>;
  /** 1 where the machines drive north and south, 0 east and west. */
  readonly northSouth: Node<'float'>;
  /** 1 where machines leave tracks. */
  readonly worked: Node<'float'>;
}

/** The largest `bendSpeed` and the largest height that fit into the texture. */
const bendSpeedScale = 32;

/** Extent of a pixel on the ground, in the units of `place`: the derivatives to the right and down on the screen. */
export interface Footprint {
  readonly dx: Node<'vec2'>;
  readonly dy: Node<'vec2'>;
}

/**
 * Share of a pixel covered by lines on the whole coordinates, 0..1. Lines thinner than a pixel are drawn one pixel wide and
 * proportionally fainter, so they fade into their average in the distance instead of flickering. `share` is their width.
 * Method: Ben Golus, "The Best Darn Grid Shader (Yet)", 2023.
 */
export function lineCoverage(place: Node<'vec2'>, { dx, dy }: Footprint, share: number): Node<'vec2'> {
  const pixel = vec2(vec2(dx.x, dy.x).length(), vec2(dx.y, dy.y).length()).toVar();
  const drawn = pixel.clamp(share, 0.5).toVar();
  const blur = pixel.mul(1.5).max(1e-6);
  const distance = place.fract().mul(2).sub(1).abs().oneMinus(); // 0 on a line, 1 halfway between lines
  const line = distance.smoothstep(drawn.sub(blur), drawn.add(blur)).oneMinus().mul(vec2(share).div(drawn));
  return mix(line, vec2(share), pixel.mul(2).sub(1).saturate());
}

/** Coverage by the lines of both directions together. */
export const crossed = (lines: Node<'vec2'>) => mix(lines.x, float(1), lines.y);

const linear = (hex: number) => {
  const { r, g, b } = new Color(hex);
  return vec3(r, g, b);
};

function mapTexture(data: Uint8Array<ArrayBuffer>, name: string, colors: boolean): DataTexture {
  const map = new DataTexture(data, mapSize, mapSize, RGBAFormat, UnsignedByteType);
  map.name = name;
  map.colorSpace = colors ? SRGBColorSpace : NoColorSpace;
  return finish(map);
}

function finish(map: DataTexture): DataTexture {
  map.wrapS = map.wrapT = RepeatWrapping;
  map.magFilter = LinearFilter;
  map.minFilter = LinearMipmapLinearFilter;
  map.anisotropy = config.anisotropy;
  map.generateMipmaps = true;
  map.needsUpdate = true;
  return map;
}

/** The fields around the camera for the shaders. The ground and the grass read the same, so they agree. */
export class GroundSurface {
  readonly #colors: DataTexture;
  readonly #plants: DataTexture;
  readonly #fields: DataTexture;
  readonly #detail: DataTexture;
  readonly #anchor: Anchor;

  constructor(anchor: Anchor) {
    this.#anchor = anchor;
    const map = createGroundMap();
    const cells = mapSize * mapSize;
    const colors = new Uint8Array(cells * 4);
    const plants = new Uint8Array(cells * 4);
    const fields = new Uint8Array(cells * 4);
    const ends = cropNames.map((name) => crops[name].colors.map((hex) => new Color(hex)));
    const color = new Color();
    for (let cell = 0; cell < cells; cell++) {
      const index = map.crop[cell] ?? 0;
      const name = cropNames[index] ?? 'pasture';
      const { cover, height, rows, bendSpeed, waves } = crops[name];
      const [first, second] = ends[index] ?? [];
      if (first && second) color.lerpColors(first, second, map.tint[cell] ?? 0).multiplyScalar(map.shade[cell] ?? 1);
      const { r, g, b } = color.clone().convertLinearToSRGB();
      colors.set([r, g, b, cover].map((value) => Math.round(value * 255)), cell * 4);
      plants.set([height, rows, map.northSouth[cell] ?? 0, map.pivot[cell] ?? 0].map((value) => Math.round(value * 255)), cell * 4);
      fields.set([bendSpeed / bendSpeedScale, Number(name === 'wheat'), Number(name !== 'pasture'), waves]
        .map((value) => Math.round(value * 255)), cell * 4);
    }
    this.#colors = mapTexture(colors, 'colors of the fields', true);
    this.#plants = mapTexture(plants, 'plants on the fields', false);
    this.#fields = mapTexture(fields, 'kinds of the fields', false);
    this.#detail = finish(new DataTexture(
      createDetailNoise(config.noiseSize), config.noiseSize, config.noiseSize, RGFormat, UnsignedByteType));
    this.#detail.name = 'detail of the ground';
  }

  /**
   * The ground at an offset from the camera, scene axes x and z, m. `footprint` is that of the offset. Without it the place is
   * a single point, which also works in a vertex shader.
   */
  sample(offset: Node<'vec2'>, footprint: Footprint | null): GroundSample {
    const { index, rest } = this.#anchor.cell(cellSize, [land.origin[0], -land.origin[1]]);
    const inCells = footprint && { dx: footprint.dx.div(cellSize).toVar(), dy: footprint.dy.div(cellSize).toVar() };
    const extent = inCells ? inCells.dx.abs().add(inCells.dy.abs()).toVar() : vec2(0);

    // The edge between two cells is as sharp as the pixels allow: the linear filter works only within one pixel of it.
    const local = offset.div(cellSize).add(rest).toVar();
    const seam = local.add(0.5).floor().toVar();
    const blend = local.sub(seam).div(extent.clamp(1e-5, 1)).clamp(-0.5, 0.5);
    const first = vec2(index.x.bitAnd(mapSize - 1), index.y.bitAnd(mapSize - 1));
    const at = first.add(seam).add(blend).div(mapSize).toVar();
    const read = (map: DataTexture) => inCells
      ? texture(map, at).grad(inCells.dx.div(mapSize), inCells.dy.div(mapSize)).toVar()
      : texture(map, at).level(float(0)).toVar();
    const colors = read(this.#colors);
    const plants = read(this.#plants);
    const fields = read(this.#fields);

    // Circles of the pivots. Far away, where a pixel is wider than a circle, their average.
    const quarter = land.cells / 2;
    const inQuarter = local.add(vec2(index.x.bitAnd(quarter - 1), index.y.bitAnd(quarter - 1))).div(quarter);
    const distance = inQuarter.fract().sub(0.5).length().mul(2);
    const blur = extent.x.max(extent.y).div(quarter).mul(2).max(1e-5).toVar();
    const { pivotRadius } = division;
    const edge = distance.smoothstep(blur.negate().add(pivotRadius), blur.add(pivotRadius)).oneMinus();
    const circle = mix(edge, float(Math.PI / 4 * pivotRadius ** 2), blur.sub(0.5).saturate());
    const crop = mix(float(1), circle, plants.a).toVar();

    // Strips of grass along the section lines.
    const inSection = local.add(vec2(index.x.bitAnd(land.cells - 1), index.y.bitAnd(land.cells - 1))).div(land.cells).toVar();
    const sectionPrint = {
      dx: inCells ? inCells.dx.div(land.cells) : vec2(0),
      dy: inCells ? inCells.dy.div(land.cells) : vec2(0),
    };
    const verge = crossed(lineCoverage(inSection, sectionPrint, config.vergeWidth / land.section)).toVar();
    const track = crossed(lineCoverage(inSection, sectionPrint, config.trackWidth / land.section)).mul(config.trackStrength).toVar();

    const { pasture } = crops;
    const field = crop.mul(verge.oneMinus()).toVar(); // the rest is unused grass
    const patches = this.#patches(offset, footprint);
    const [dry, moist] = config.soil;
    const grassColor = mix(linear(pasture.colors[0]), linear(pasture.colors[1]), 0.4);
    const plant = mix(mix(grassColor, colors.rgb, crop), linear(config.verge), verge)
      .mul(patches.x.add(1)).mul(vec3(1).add(vec3(0.7, 0, -0.6).mul(patches.y)));
    const soil = mix(linear(dry), linear(moist), patches.y.mul(1.5).add(0.5).saturate()).mul(patches.z.mul(0.6).add(1));
    return {
      plant: mix(plant, linear(config.track), track).toVar(),
      soil: mix(soil, linear(config.track), track).toVar(),
      cover: mix(float(pasture.cover), colors.a, field).mul(track.oneMinus()).toVar(),
      height: mix(float(pasture.height), plants.r, field).mul(track.oneMinus()).toVar(),
      bendSpeed: mix(float(pasture.bendSpeed), fields.r.mul(bendSpeedScale), field).toVar(),
      waves: mix(float(pasture.waves), fields.a, field).mul(track.oneMinus()).toVar(),
      ears: fields.g.mul(field).toVar(),
      rows: plants.g.mul(field).toVar(),
      northSouth: plants.b.toVar(),
      worked: fields.b.mul(field).toVar(),
    };
  }

  /** Large patches of better and worse soil: brightness, dryness and brightness of the soil, all around 0. */
  #patches(offset: Node<'vec2'>, footprint: Footprint | null): Node<'vec3'> {
    return config.patches.map(({ size, strength }, i) => {
      const { index, rest } = this.#anchor.cell(size);
      const place = offset.div(size).add(rest).toVar();
      const cell = place.floor().toVar();
      const noise = smoothNoise(index.add(ivec2(cell)), place.sub(cell), uint(i)).mul(strength);
      if (!footprint) return noise;
      // A patch smaller than two pixels would flicker.
      const extent = footprint.dx.length().max(footprint.dy.length()).div(size);
      return noise.mul(extent.smoothstep(0.25, 0.6).oneMinus());
    }).reduce<Node<'vec3'>>((sum, noise) => sum.add(noise), vec3(0)).toVar();
  }

  /** Small differences in brightness, around 0. For the fragment shader: the texture filter needs its derivatives. */
  detail(offset: Node<'vec2'>, { dx, dy }: Footprint): Node<'float'> {
    const pixel = dx.length().mul(dy.length()).sqrt().toVar();
    const [full, gone] = config.detailFade;
    return config.detail.map(({ size, turn, strength }, i) => {
      const place = turned(offset, turn).div(size).add(this.#anchor.repeating(size, turn));
      const noise = texture(this.#detail, place);
      return (i % 2 === 0 ? noise.r : noise.g).sub(0.5).mul(2 * strength).mul(pixel.smoothstep(size * full, size * gone).oneMinus());
    }).reduce((sum, noise) => sum.add(noise));
  }

  /** Strips that machines leave along the field, around 0. For the fragment shader. */
  streaks(offset: Node<'vec2'>, northSouth: Node<'float'>): Node<'float'> {
    const { length, width, strength } = config.streaks;
    const along = this.#anchor.repeating(length);
    const across = this.#anchor.repeating(width);
    const eastWest = texture(this.#detail, vec2(offset.x.div(length).add(along.x), offset.y.div(width).add(across.y))).r;
    const other = texture(this.#detail, vec2(offset.x.div(width).add(across.x), offset.y.div(length).add(along.y))).g;
    return mix(eastWest, other, northSouth).sub(0.5).mul(2 * strength);
  }

  /** Share of a pixel covered by lines along the field, `spacing` and `width` in m. */
  lines(offset: Node<'vec2'>, { dx, dy }: Footprint, northSouth: Node<'float'>, spacing: number, width: number): Node<'float'> {
    const place = offset.div(spacing).add(this.#anchor.cell(spacing).rest);
    const covered = lineCoverage(place, { dx: dx.div(spacing), dy: dy.div(spacing) }, width / spacing).toVar();
    return mix(covered.y, covered.x, northSouth);
  }
}

/** Turned as in `Anchor.repeating`. */
function turned(place: Node<'vec2'>, angle: number): Node<'vec2'> {
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  return vec2(place.x.mul(cos).sub(place.y.mul(sin)), place.x.mul(sin).add(place.y.mul(cos)));
}
