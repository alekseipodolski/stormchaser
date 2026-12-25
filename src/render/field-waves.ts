import {
  CustomBlending, DoubleSide, Float32BufferAttribute, HalfFloatType, InstancedBufferGeometry, LinearFilter, Mesh, NodeMaterial, OneFactor,
  OrthographicCamera, RedFormat, RenderTarget, Vector2,
} from 'three/webgpu';
import type { Node, WebGPURenderer } from 'three/webgpu';
import {
  cos, float, Fn, instanceIndex, int, ivec2, mix, positionGeometry, texture, uint, uniform, varying, vec2, vec3, vec4,
} from 'three/tsl';
import { waves as config } from '../config/field';
import { splitCoordinate } from './anchor';
import type { Anchor } from './anchor';
import type { WindMap } from './field-wind';
import type { Footprint } from './ground-surface';
import { cellRandom, smoothNoise } from './noise';

// Waves of wind over wheat, "honami". Eddies a few meters wide run over the crop, and the stalks under them swing together at their own
// frequency, whatever the wind is (Py, de Langre, Moulia 2006). So the time of a wave depends on nothing but this frequency, and only its
// length follows the wind.
//
// The field is a sum of short packets of waves. Each is born at a random place, runs with the wind of its own place and fades. Its waves are
// counted from its own middle, a few meters away, and never from the origin of the world: a wind that changes with time or from place to
// place can turn and stretch them a little, but cannot tear them or wind them up. Once per frame the packets are drawn from above into a
// map around the camera, and the blades and the ground read it there.

/** A wave where the air blows with `speed` in the wind map, m/s: its length, m, and its strength, 0..1. tests/helpers/waves.ts has the same. */
function waveIn(speed: Node<'float'>): { length: Node<'float'>; strength: Node<'float'> } {
  const crown = speed.mul(config.crownShare).toVar();
  const [shortest, longest] = config.lengths;
  const [none, full] = config.appear;
  const [begin, end] = config.pressed.speeds;
  return {
    length: crown.mul(config.speedShare / config.frequency).clamp(shortest, longest),
    strength: crown.smoothstep(none, full).mul(mix(float(1), float(config.pressed.left), crown.smoothstep(begin, end))),
  };
}

const { size, cell: cellWidth } = config.map;
/** m, how far the map reaches from the camera. */
const reach = size * cellWidth / 2;
const { packets } = config;
/** m, how far a packet reaches from the place of its birth: half of its way and its own size. */
const farthest = packets.spacing + config.lengths[1] * (1 + packets.lengths) * config.frequency * packets.drift * packets.life / 2
  + Math.hypot(packets.halfLength[1], packets.halfWidth[1]);
/** m */
const typicalWidth = (packets.halfWidth[0] + packets.halfWidth[1]) / 2;
const side = 2 * Math.ceil((reach * config.map.fade[1] + farthest) / packets.spacing) + 1;

/** What the waves do to the crop at a place. */
export interface Waving {
  /** The wind that the crop feels, east and north, m/s. */
  readonly wind: Node<'vec2'>;
  /** The wave alone, -1 in a trough, 1 on a crest. */
  readonly wave: Node<'float'>;
  /** How much the plants swing together instead of each on its own, 0..1. */
  readonly together: Node<'float'>;
}

export class WaveMap {
  readonly #target: RenderTarget;
  readonly #mesh: Mesh;
  readonly #view = new OrthographicCamera(); // not used by the material
  /** The camera in cells from the corner of the map, along the scene axes x and z. */
  readonly #camera = uniform(new Vector2());

  /** `seconds`: time of the storm. */
  constructor(anchor: Anchor, wind: WindMap, seconds: Node<'float'>) {
    this.#target = new RenderTarget(size, size, {
      format: RedFormat, type: HalfFloatType, depthBuffer: false, minFilter: LinearFilter, magFilter: LinearFilter, generateMipmaps: false,
    });
    this.#target.texture.name = 'waves over the crops';
    this.#mesh = new Mesh(squares(), this.#createMaterial(anchor, wind, seconds));
    this.#mesh.name = 'waves over the crops';
    this.#mesh.frustumCulled = false;
  }

  #createMaterial(anchor: Anchor, wind: WindMap, seconds: Node<'float'>): NodeMaterial {
    const material = new NodeMaterial();
    material.name = 'waves over the crops';
    material.depthTest = material.depthWrite = false;
    material.side = DoubleSide; // the map is upside down
    material.blending = CustomBlending;
    material.blendSrc = material.blendDst = OneFactor;
    const inPacket = varying(positionGeometry.xy, 'inPacket');
    const wave = varying(vec3(0), 'packetWave'); // waves from the middle, those that have passed it, and the strength

    // Patches that stay in their place and come and go. The packets run through them.
    const { bursts } = config;
    const patch = anchor.cell(bursts.size);
    const burstAt = (offset: Node<'vec2'>): Node<'float'> => {
      const clock = seconds.div(bursts.life).toVar();
      const now = clock.floor().toVar();
      const place = offset.div(bursts.size).add(patch.rest).toVar();
      const cell = place.floor().toVar();
      const noise = (time: Node<'float'>) => smoothNoise(patch.index.add(ivec2(cell)), place.sub(cell), uint(int(time)).add(uint(1 << 21))).x;
      const burst = mix(noise(now), noise(now.add(1)), clock.sub(now).smoothstep(0, 1)).smoothstep(...bursts.from);
      return mix(float(bursts.least), float(1), burst);
    };

    material.vertexNode = Fn(() => {
      const number = int(instanceIndex).toVar();
      const layer = number.div(side * side).toVar();
      const inLayer = number.mod(side * side).toVar();
      const place = ivec2(inLayer.mod(side), inLayer.div(side)).sub((side - 1) / 2).toVar();
      const { index, rest } = anchor.cell(packets.spacing);
      const lattice = index.add(place).toVar();

      // Every place of the lattice bears one packet after another, each somewhere else in its cell.
      const clock = seconds.div(packets.life).add(cellRandom(lattice, uint(layer)).x).add(float(layer).div(packets.layers)).toVar();
      const birth = clock.floor().toVar();
      const age = clock.sub(birth).toVar();
      const salt = uint(int(birth).mul(packets.layers).add(layer).add(packets.layers));
      const random = cellRandom(lattice, salt).toVar();
      const more = cellRandom(lattice, salt.add(uint(1 << 20))).toVar();
      const shape = cellRandom(lattice, salt.add(uint(1 << 22))).toVar();
      const home = vec2(place).add(random.xy).sub(rest).mul(packets.spacing).toVar();

      const blowing = wind.at(home).toVar();
      const speed = blowing.length().toVar();
      const along = vec2(blowing.x, blowing.y.negate()).div(speed.max(1e-3)).toVar(); // scene axes
      const length = waveIn(speed).length.mul(more.z.sub(0.5).mul(2 * packets.lengths).add(1)).toVar();
      const way = length.mul(config.frequency * packets.drift * packets.life).mul(age.sub(0.5));
      const middle = home.add(along.mul(way)).toVar();
      // The strength is that of the wind where it is now, so the waves come and go with the gusts.
      const { strength } = waveIn(wind.at(middle).length());
      const alive = age.mul(age.oneMinus()).mul(4).toVar();
      const share = strength.mul(alive).mul(burstAt(middle)).mul(mix(float(packets.weakest), float(1), more.x.pow(packets.rarity))).toVar();

      const across = vec2(along.y.negate(), along.x);
      const corner = positionGeometry.xy.mul(mix(vec2(packets.halfLength[0], packets.halfWidth[0]), vec2(packets.halfLength[1], packets.halfWidth[1]), shape.xy)).toVar();
      const waveCount = corner.x.add(corner.y.mul(more.y.sub(0.5).mul(2 * packets.skew))).div(length);
      // Over a stalk one wave passes in every period. The middle runs along, a little faster than the waves, so it sees them come toward it.
      const passed = age.mul(packets.life * config.frequency * (1 - packets.drift)).add(random.z);
      wave.assign(vec3(waveCount, passed, share));

      const cells = middle.add(along.mul(corner.x)).add(across.mul(corner.y)).div(cellWidth).add(this.#camera).div(size).toVar();
      const hidden = share.lessThan(1e-3);
      return hidden.select(vec4(0, 0, 0, 1), vec4(cells.x.mul(2).sub(1), cells.y.mul(-2).add(1), 0, 1));
    })();
    material.fragmentNode = Fn(() => {
      const window = inPacket.dot(inPacket).oneMinus().max(0).toVar();
      const phase = wave.x.sub(wave.y).add(inPacket.y.mul(inPacket.y).mul(packets.bow)).mul(2 * Math.PI);
      return vec4(cos(phase).mul(window.mul(window)).mul(wave.z), 0, 0, 1);
    })();
    return material;
  }

  /** Call before every frame. The position is in scene axes. */
  update({ x, z }: { x: number; z: number }): void {
    this.#camera.value.set(splitCoordinate(x, cellWidth)[1] + size / 2, splitCoordinate(z, cellWidth)[1] + size / 2);
  }

  /** After the wind map, which it reads. */
  render(renderer: WebGPURenderer): void {
    const target = renderer.getRenderTarget();
    const { autoClear } = renderer;
    renderer.setRenderTarget(this.#target);
    renderer.autoClear = true;
    renderer.render(this.#mesh, this.#view);
    renderer.autoClear = autoClear;
    renderer.setRenderTarget(target);
  }

  /** The sum of the waves at an offset from the camera, scene axes x and z, m. Most of it is between -1 and 1. */
  at(offset: Node<'vec2'>): Node<'float'> {
    const place = offset.div(cellWidth).add(this.#camera).div(size);
    const [begin, end] = config.map.fade;
    return texture(this.#target.texture, place.clamp(0, 1)).level(float(0)).x.mul(offset.length().smoothstep(reach * begin, reach * end).oneMinus());
  }

  /**
   * What the crop feels. `offset`: from the camera, scene axes, m. `blowing`: the wind there, east and north.
   * `share`: how much the crop takes part, 0..1. The footprint is what a pixel covers of the top of the crop.
   */
  over(offset: Node<'vec2'>, blowing: Node<'vec2'>, share: Node<'float'>, { dx, dy }: Footprint): Waving {
    const speed = blowing.length().max(1e-3).toVar();
    const { length, strength } = waveIn(speed);
    const along = vec2(blowing.x, blowing.y.negate()).div(speed).toVar();
    const across = vec2(along.y.negate(), along.x);
    // Waves that are smaller than a pixel average out. How far it reaches along the wind counts, and much less how far across.
    const seen = vec2(
      dx.dot(along).abs().add(dy.dot(along).abs()).div(length),
      dx.dot(across).abs().add(dy.dot(across).abs()).div(typicalWidth),
    ).toVar();
    const fade = seen.dot(seen).mul(-config.farFade).exp();
    const wave = this.at(offset).mul(config.gain).toVar();
    // Many packets in one place must not add up to a storm or turn the wind around.
    const limited = wave.div(wave.mul(wave).add(1).sqrt()).mul(share).mul(fade).toVar();
    const { crest, trough } = config.strength;
    const change = limited.max(0).mul(crest).add(limited.min(0).mul(trough));
    return { wind: blowing.mul(change.add(1)).toVar(), wave: limited, together: strength.mul(share).toVar() };
  }
}

/** Height of the camera above the crop, m. A viewer in the crop looks at it as from a little above. */
const aboveCrop = (eye: Node<'float'>) => eye.sub(config.crown).max(0.4);

/**
 * Where the look through a point meets the top of the crop, for `at` and `over`. The ground is drawn at the foot of the crop, and far away a
 * blade stands before a place many meters behind it. Without this each would show another wave than what is around it in the picture.
 * `offset`: of the point from the camera, m. `height`: of the point above the ground, m.
 */
export function onCrop(offset: Node<'vec2'>, eye: Node<'float'>, height: Node<'float'>): Node<'vec2'> {
  const above = aboveCrop(eye).toVar();
  return offset.mul(above.div(eye.sub(height).max(above)));
}

/** What a pixel covers of the top of the crop, from what it covers of the ground below. `eye`: height of the camera above the ground, m. */
export function footprintOnCrop({ dx, dy }: Footprint, eye: Node<'float'>): Footprint {
  const scale = eye.div(aboveCrop(eye)).toVar();
  return { dx: dx.mul(scale), dy: dy.mul(scale) };
}

/** The same without derivatives, for the vertex stage. `pixel`: its size 1 m in front of the camera, m. */
export function footprintAt(offset: Node<'vec2'>, eye: Node<'float'>, pixel: Node<'float'>): Footprint {
  const distance = offset.length().max(1e-3).toVar();
  const above = aboveCrop(eye).toVar();
  const sight = offset.div(distance).toVar();
  return {
    dx: vec2(sight.y.negate(), sight.x).mul(distance.mul(pixel)).toVar(),
    dy: sight.mul(distance.mul(distance).div(above).add(above).mul(pixel)).toVar(),
  };
}

/** One square for every packet, its corners at -1 and 1. */
function squares(): InstancedBufferGeometry {
  const geometry = new InstancedBufferGeometry();
  geometry.setAttribute('position', new Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3));
  geometry.setIndex([0, 1, 2, 0, 2, 3]);
  geometry.instanceCount = side * side * packets.layers;
  return geometry;
}
