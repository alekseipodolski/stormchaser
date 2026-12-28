import { BufferGeometry, Float32BufferAttribute, InterpolationSamplingMode, InterpolationSamplingType, Mesh, MeshBasicNodeMaterial } from 'three/webgpu';
import type { Node } from 'three/webgpu';
import {
  cameraProjectionMatrix, cameraViewMatrix, color, dFdx, dFdy, float, Fn, mix, positionGeometry, varying, vec3, vec4,
} from 'three/tsl';
import { canopy, grass, grid, land, surface as config } from '../config/field';
import type { Anchor } from './anchor';
import { plantLight, soilLight, throughAir, waveInView } from './field-light';
import type { FieldLight } from './field-light';
import { footprintOnCrop, onCrop } from './field-waves';
import type { WaveMap } from './field-waves';
import type { WindMap } from './field-wind';
import { standNode } from './grass-bend';
import { crossed, lineCoverage } from './ground-surface';
import type { Footprint, GroundSurface } from './ground-surface';

export interface GroundOptions {
  readonly anchor: Anchor;
  readonly surface: GroundSurface;
  readonly wind: WindMap;
  readonly waves: WaveMap;
  readonly light: FieldLight;
  /** Draws lines every 1, 10, 100 and 1000 m, to judge distances. */
  readonly grid: boolean;
}

/** Clip position of an offset from the camera, m, scene axes. The position of the camera is not used, so nothing is lost. */
export function projectOffset(offset: Node<'vec3'>): Node<'vec4'> {
  return cameraProjectionMatrix.mul(vec4(cameraViewMatrix.mul(vec4(offset, 0)).xyz, 1));
}

/**
 * A disc around the point below the camera, whose rings get wider with the distance. GPUs interpolate across a triangle
 * with an error in proportion to its size, so there are only small triangles near the camera.
 */
export function createDisc(radius: number): BufferGeometry {
  const sectors = 64;
  const rings = 48;
  const positions = [0, 0, 0];
  const indices: number[] = [];
  for (let ring = 0; ring < rings; ring++) {
    const r = radius ** (ring / (rings - 1)); // from 1 m, by equal factors
    for (let i = 0; i < sectors; i++) {
      const angle = 2 * Math.PI * i / sectors;
      positions.push(r * Math.cos(angle), 0, -r * Math.sin(angle));
      const next = (i + 1) % sectors;
      const inner = 1 + (ring - 1) * sectors;
      const outer = 1 + ring * sectors;
      if (ring === 0) indices.push(0, outer + i, outer + next);
      else indices.push(inner + i, outer + i, outer + next, inner + i, outer + next, inner + next);
    }
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new Float32BufferAttribute(positions, 3));
  geometry.setIndex(indices);
  return geometry;
}

/** The flat ground with its fields, always centered under the camera. */
export function createGround({ anchor, surface, wind, waves, light, grid: withGrid }: GroundOptions): Mesh {
  const material = new MeshBasicNodeMaterial();
  material.name = 'ground';
  material.fog = false;
  const toGround = vec3(positionGeometry.x, anchor.position.y.negate(), positionGeometry.z);
  material.vertexNode = projectOffset(toGround);
  // Read inside the ground also where only a corner of a pixel is ground. The middle of a pixel at the horizon can be above it, where the
  // ground would be endlessly far away: with all of the air before it, that row was a bright line.
  const offset = varying(toGround, 'groundOffset').setInterpolation(InterpolationSamplingType.PERSPECTIVE, InterpolationSamplingMode.CENTROID);

  material.colorNode = Fn(() => {
    const place = offset.xz.toVar();
    const footprint: Footprint = { dx: dFdx(place).toVar(), dy: dFdy(place).toVar() };
    const ground = surface.sample(place, footprint);
    const { northSouth, rows, worked } = ground;

    const rowWidth = config.rowSpacing * 0.46;
    const inRows = surface.lines(place, footprint, northSouth, config.rowSpacing, rowWidth).mul(config.rowSpacing / rowWidth);
    const tracks = surface.lines(place, footprint, northSouth, config.tramlineSpacing, config.tramlineWidth)
      .mul(worked).mul(config.tramlineStrength);
    const texture = surface.detail(place, footprint).toVar();
    const streaks = surface.streaks(place, northSouth).mul(worked).toVar();

    const eye = offset.y.negate();
    const waving = waves.over(onCrop(place, eye, float(0)), wind.at(place).toVar(), ground.waves, footprintOnCrop(footprint, eye));
    const stand = standNode(waving.wind, ground.bendSpeed);
    // Between the blades close by one sees the ground in their shadow, not brighter than their feet, and between the rows the soil. The wind does
    // not brighten it: the feet do not get brighter either, and the stalks would stand out from the ground. Low plants shade it less.
    const [together, alike] = grass.blend;
    const close = offset.length().smoothstep(together, alike).oneMinus().toVar();
    const between = close.mul(ground.height.div(0.3).saturate()).mul(1 - canopy.floorShade);
    const cover = ground.cover.mul(mix(float(1), inRows.mul(close.oneMinus()), rows)).mul(tracks.oneMinus()).saturate();
    const plants = plantLight(light, {
      albedo: ground.plant.mul(texture.mul(0.6).add(streaks).add(1)),
      ...stand,
      offset,
      ears: ground.ears.mul(grass.ears.share),
      wave: waveInView(waving.wave, offset),
    }).mul(between.oneMinus());
    const soil = soilLight(light, ground.soil.mul(texture.add(streaks).add(1).max(0.2)), offset);
    let result: Node<'vec3'> = mix(soil, plants, cover);

    if (withGrid) {
      const lines = grid.lines.map(({ spacing, width }) => {
        const cells = place.div(spacing).add(anchor.cell(spacing).rest);
        return crossed(lineCoverage(cells, { dx: footprint.dx.div(spacing), dy: footprint.dy.div(spacing) }, width / spacing));
      });
      result = mix(result, color(grid.color), lines.reduce((most, line) => most.max(line)));
    }
    return throughAir(light, result, offset);
  })();

  const ground = new Mesh(createDisc(land.radius), material);
  ground.name = 'ground';
  ground.frustumCulled = false;
  return ground;
}
