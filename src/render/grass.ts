import {
  DoubleSide, DynamicDrawUsage, Group, InstancedBufferAttribute, InstancedBufferGeometry, Float32BufferAttribute,
  InterpolationSamplingMode, InterpolationSamplingType, Mesh, MeshBasicNodeMaterial, Vector2,
} from 'three/webgpu';
import type { Node, PerspectiveCamera } from 'three/webgpu';
import {
  attribute, cameraProjectionMatrix, cross, float, Fn, If, int, ivec2, mix, positionGeometry, screenSize, sin, step, uint,
  varying, vec2, vec3, vec4,
} from 'three/tsl';
import { bend, canopy, crops, grass as config, surface as land } from '../config/field';
import { splitCoordinate } from './anchor';
import type { Anchor } from './anchor';
import { plantLight, throughAir, waveInView } from './field-light';
import type { FieldLight } from './field-light';
import { footprintAt, onCrop } from './field-waves';
import type { WaveMap, Waving } from './field-waves';
import type { WindMap } from './field-wind';
import { bendBladeNode, bladePointNode, standNode } from './grass-bend';
import { selectTiles, tilesAround, viewAround } from './grass-tiles';
import { projectOffset } from './ground';
import type { GroundSample, GroundSurface } from './ground-surface';
import { cellRandom } from './noise';

// Blades are drawn as instances of square tiles, 16 by 16 blades each, that the CPU picks around the camera. A blade gets
// everything else in the vertex shader from random numbers of its own cell in the world, so it is the same blade whenever
// the camera comes back. docs/SPEC.md section 10 compares this with the published methods.

export interface GrassOptions {
  readonly anchor: Anchor;
  readonly surface: GroundSurface;
  readonly wind: WindMap;
  readonly waves: WaveMap;
  readonly light: FieldLight;
  /** Time of the scene, s. */
  readonly seconds: Node<'float'>;
  /** Share of the blades of the configuration, 0 to 1. */
  readonly blades: number;
}

/** Pieces along a blade. */
type Segments = keyof typeof config.earCorners;

export interface GrassLayer {
  readonly spacing: number;
  readonly radius: number;
  readonly segments: Segments;
  readonly width: number;
}

/** The layers of the configuration with its density and distance. A thinner stand has wider blades. */
export function grassLayers({ density, distance }: { density: number; distance: number } = config): GrassLayer[] {
  return config.layers.map(({ spacing, radius, segments, width }) => ({
    spacing: spacing / Math.sqrt(density), radius: radius * distance, segments, width: width / Math.sqrt(density),
  }));
}

const { rowSpacing } = land;
const tallest = Math.max(...Object.values(crops).map(({ height }) => height)) * (1 + config.heightSpread);

export interface BladeRoot {
  /** Offset of the foot from the camera, scene axes x and z, m. */
  readonly offset: Node<'vec2'>;
  /** Six random numbers of this blade, 0..1. */
  readonly random: readonly [Node<'vec3'>, Node<'vec3'>];
}

/** Where a blade stands. `tile`: tiles from that of the camera. `blade`: number of the blade in its tile, 0..15 twice. */
export function placeBlade(anchor: Anchor, layer: number, spacing: number, tile: Node<'vec2'>, blade: Node<'vec2'>): BladeRoot {
  const { index, rest } = anchor.cell(spacing * config.tileBlades);
  const cell = index.add(ivec2(tile)).mul(int(config.tileBlades)).add(ivec2(blade)).toVar();
  const random = cellRandom(cell, uint(layer * 2 + 10)).toVar();
  const more = cellRandom(cell, uint(layer * 2 + 11)).toVar();
  // The whole tiles go first: the difference is small near the camera, and so is its rounding error.
  const offset = tile.sub(rest).mul(config.tileBlades).add(blade).add(random.xy).mul(spacing).toVar();
  return { offset, random: [random, more] };
}

/** Shares of the length of a stalk between which its ear begins. */
const earEdge = [0.8, 0.9] as const;

/** A tile of blades. `position`: side of the blade -1..1, share of its length 0..1, the same for a stalk with an ear. */
function createTile(segments: Segments): InstancedBufferGeometry {
  const positions: number[] = [];
  const blades: number[] = [];
  const indices: number[] = [];
  for (let k = 0; k < config.tileBlades; k++) {
    for (let i = 0; i < config.tileBlades; i++) {
      const first = positions.length / 3;
      for (let segment = 0; segment < segments; segment++) {
        const t = segment / segments;
        const onStalk = config.earCorners[segments][segment] ?? NaN;
        positions.push(-1, t, onStalk, 1, t, onStalk);
        blades.push(i, k, i, k);
        const at = first + segment * 2;
        if (segment < segments - 1) indices.push(at, at + 1, at + 2, at + 1, at + 3, at + 2);
        else indices.push(at, at + 1, at + 2);
      }
      positions.push(0, 1, 1);
      blades.push(i, k);
    }
  }
  const geometry = new InstancedBufferGeometry();
  geometry.setAttribute('position', new Float32BufferAttribute(positions, 3));
  geometry.setAttribute('blade', new Float32BufferAttribute(blades, 2));
  geometry.setIndex(indices);
  return geometry;
}

function createMaterial({ anchor, surface, wind, waves, light, seconds }: GrassOptions, layer: GrassLayer, index: number) {
  const { radius, spacing } = layer;
  const material = new MeshBasicNodeMaterial();
  material.name = `grass ${index}`;
  material.side = DoubleSide;
  material.fog = false;
  // Taken inside the blade. In the middle of a pixel that it covers only in part it would be extrapolated far beyond its
  // ends, and thin blades would sparkle.
  const shade = varying(vec3(0), 'bladeColor')
    .setInterpolation(InterpolationSamplingType.PERSPECTIVE, InterpolationSamplingMode.CENTROID);

  material.vertexNode = Fn(() => {
    const root = placeBlade(anchor, index, spacing, attribute<'vec2'>('tile', 'vec2'), attribute<'vec2'>('blade', 'vec2'));
    const [random, more] = root.random;
    const clip = vec4(0, 0, 0, 1).toVar(); // a blade that is not drawn: all its corners are in one point

    const pixel = float(2).div(cameraProjectionMatrix.mul(vec4(0, 1, 0, 0)).y.mul(screenSize.y)).toVar(); // its size 1 m away, m

    // Every blade ends at its own distance, and gets shorter before that.
    const eye = anchor.position.y;
    const distance = vec3(root.offset.x, eye, root.offset.y).length().toVar();
    const end = mix(float(config.fadeStart), float(1), random.z).mul(radius).toVar();
    If(distance.lessThan(end), () => {
      const ground = surface.sample(root.offset, null);
      const height = ground.height.mul(more.y.sub(0.5).mul(2 * config.heightSpread).add(1)).toVar();
      If(more.x.lessThan(ground.cover).and(height.greaterThan(0.01)), () => {
        // Plants in rows stand on the lines that the ground draws.
        const row = anchor.cell(rowSpacing).rest;
        const onRow = root.offset.div(rowSpacing).add(row).round().sub(row).mul(rowSpacing).add(random.xy.sub(0.5).mul(0.06));
        const place = root.offset.add(
          onRow.sub(root.offset).mul(vec2(ground.northSouth, ground.northSouth.oneMinus())).mul(ground.rows)).toVar();
        // Wheat has stalks with an ear, and leaves below them. It covers the whole soil, so the number that decides about bare soil is free.
        const eared = ground.ears.mul(step(more.x, config.ears.share)).toVar();
        const leaf = mix(float(1), float(config.ears.leaves), ground.ears.sub(eared));
        const length = height.mul(leaf).mul(distance.smoothstep(end.mul(config.shrink), end).oneMinus()).toVar();
        const [together, alike] = config.blend;
        const far = distance.smoothstep(together, alike).toVar();
        const seen = mix(place, onCrop(place, eye, length.mul(positionGeometry.y)), far).toVar();
        const blowing = waves.over(seen, wind.at(place).toVar(), ground.waves, footprintAt(seen, eye, pixel));
        drawBlade(vec3(place.x, eye.negate(), place.y).toVar(), distance, far, length, ground, eared, root.random, blowing);
      });
    });
    return clip;

    /** `foot`: offset of the foot from the camera, m. */
    function drawBlade(
      foot: Node<'vec3'>, away: Node<'float'>, far: Node<'float'>, length: Node<'float'>, ground: GroundSample, eared: Node<'float'>,
      [some, others]: BladeRoot['random'], { wind: blowing, wave, together }: Waving,
    ): void {
      const side = positionGeometry.x;
      const eyeHeight = foot.y.negate().toVar();
      const t = mix(positionGeometry.y, positionGeometry.z, eared).toVar();
      const turn = others.z.mul(2 * Math.PI).toVar();
      const ownWay = vec2(turn.cos(), turn.sin()).toVar();
      const droop = ownWay.mul(mix(float(bend.droop[0]), float(bend.droop[1]), some.x));
      const bent = bendBladeNode(blowing, droop, ground.bendSpeed.mul(some.y.mul(0.5).add(0.75)));
      // Blades swing most in a medium wind. A storm presses them down.
      const rate = mix(float(bend.flutterRate[0]), float(bend.flutterRate[1]), some.y);
      const swing = sin(seconds.mul(rate).add(turn.mul(7))).mul(bent.share.mul(bent.share.oneMinus()).mul(4 * bend.flutter))
        .mul(mix(float(1), float(bend.flutterInWaves), together));
      const tipAngle = bent.tip.add(swing).clamp(0, bend.maxAngle).toVar();
      const at = bladePointNode(t, bent.foot, tipAngle).mul(length).toVar();
      const lean = vec3(bent.direction.x, 0, bent.direction.y.negate()).toVar();
      const point = foot.add(lean.mul(at.x)).add(vec3(0, at.y, 0)).toVar();

      const angle = mix(bent.foot, tipAngle, t).toVar();
      const along = lean.mul(angle.sin()).add(vec3(0, angle.cos(), 0)).toVar();
      // A blade is flat and bends over its flat side. It is also turned a little toward the camera, so that it is never a line.
      const facing = cross(along, foot.div(away)).toVar();
      facing.divAssign(facing.length().max(0.05));
      const across = vec3(lean.z.negate(), 0, lean.x);
      const own = mix(vec3(ownWay.y.negate(), 0, ownWay.x), across, bent.share).toVar();
      const towards = own.dot(facing).lessThan(0).select(own.negate(), own);
      const widthWay = mix(towards, facing, away.div(radius).mul(0.5).add(0.5).saturate()).normalize().toVar();
      // Blades are widest near the foot, stalks at the ear.
      const blade = t.pow(1.5).mul(0.6).oneMinus();
      const isEar = t.smoothstep(...earEdge).toVar();
      const ear = mix(float(config.ears.stalk), float(config.ears.width), isEar);
      const width = mix(blade, ear, eared).mul(layer.width).max(away.mul(pixel).mul(config.minPixels));
      point.addAssign(widthWay.mul(side.mul(width).mul(0.5)));

      // Only the lean decides the light. That the blade is turned toward the camera must not make it brighter.
      const upper = lean.mul(angle.cos().negate()).add(vec3(0, angle.sin(), 0)).toVar();
      const near = far.oneMinus().toVar();
      const stand = standNode(blowing, ground.bendSpeed);
      const spread = some.z.sub(0.5).mul(2 * config.colorSpread)
        .add(upper.dot(light.sky.toSun).abs().sub(0.5).mul(config.normalSpread)).mul(near).add(1);
      const ownWave = others.y.sub(0.5).mul(2 * canopy.waveSpread).add(1).mul(canopy.waveOnBlades);
      const ripe = vec3(...config.ears.tint).sub(1).mul(eared.mul(isEar)).mul(near).add(1);
      const lit = plantLight(light, {
        albedo: ground.plant.mul(spread).mul(ripe),
        normal: mix(upper, stand.normal, far).normalize(),
        lean: mix(angle.sin(), stand.lean, far),
        offset: point,
        ears: mix(eared.mul(isEar), ground.ears.mul(config.ears.share), far),
        wave: mix(wave.mul(t).mul(ownWave), waveInView(wave, foot), far.max(foot.y.negate().smoothstep(...canopy.wavesInView.heights))),
      });
      const depth = mix(mix(float(canopy.rootShade), 1.15, t.pow(0.8)), float(1), far);
      // The picture of the cloud lies just before the ground and takes away what the air in the shadow of the storm does not send, as far as the ground.
      // The tips of blades far away stood before it and their feet behind it, and the air before both ended at the blade. So some were brighter
      // than the field and some darker, and the wind made them flicker. Now they get the air and the depth of the ground behind them.
      const toGround = eyeHeight.div(point.y.negate().max(eyeHeight.div(config.groundBehind))).toVar();
      shade.assign(throughAir(light, lit.mul(depth), point.mul(mix(float(1), toGround, far))));
      clip.assign(projectOffset(point.mul(mix(float(1), toGround.mul(0.95).max(1), far)))); // the same place in the picture
    }
  })();
  material.colorNode = shade;
  return material;
}

/** Blades around the camera. Call `update` before every frame. */
export class Grass {
  readonly object = new Group();
  readonly #layers;
  readonly #anchorRest = new Vector2();

  constructor(options: GrassOptions) {
    this.object.name = 'grass';
    const { density, distance } = config;
    const layers = options.blades > 0 ? grassLayers({ density: density * options.blades, distance }) : [];
    this.#layers = layers.map((layer, i) => {
      const size = layer.spacing * config.tileBlades;
      const tiles = tilesAround(layer.radius, size);
      const geometry = createTile(layer.segments);
      const chosen = new InstancedBufferAttribute(new Float32Array(tiles.length * 2), 2);
      chosen.setUsage(DynamicDrawUsage);
      geometry.setAttribute('tile', chosen);
      geometry.instanceCount = 0;
      const mesh = new Mesh(geometry, createMaterial(options, layer, i));
      mesh.name = `grass ${i}`;
      mesh.frustumCulled = false;
      this.object.add(mesh);
      return { radius: layer.radius, size, tiles, geometry, chosen, mesh };
    });
  }

  /** The camera has to have its final position, direction and projection. */
  update(camera: PerspectiveCamera): void {
    const view = viewAround(camera);
    const { x, y, z } = camera.position;
    for (const { radius, size, tiles, geometry, chosen, mesh } of this.#layers) {
      const rest = this.#anchorRest.set(splitCoordinate(x, size)[1], splitCoordinate(z, size)[1]);
      const count = selectTiles(tiles, chosen.array as Float32Array, view, { radius, size, rest, eye: y, height: tallest });
      geometry.instanceCount = count;
      mesh.visible = count > 0;
      if (count === 0) continue;
      chosen.clearUpdateRanges();
      chosen.addUpdateRange(0, count * 2);
      chosen.needsUpdate = true;
    }
  }
}
