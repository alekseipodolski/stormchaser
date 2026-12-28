import {
  BufferGeometry, CustomBlending, Float32BufferAttribute, InstancedBufferGeometry, Mesh, NodeMaterial, Object3D, OneFactor,
  OneMinusSrcAlphaFactor, Vector2, Vector3,
} from 'three/webgpu';
import type { Node, PerspectiveCamera, WebGPURenderer } from 'three/webgpu';
import {
  cameraPosition, cameraProjectionMatrix, cameraViewMatrix, cameraWorldMatrix, exp, float, Fn, instanceIndex, int, ivec2, max, mix,
  positionGeometry, renderGroup, smoothstep, uint, uniform, varying, vec2, vec3, vec4,
} from 'three/tsl';
import type { Vec2, Vec3 } from '../atmosphere/types';
import { cloudOptics } from '../config/cloud-drawing';
import { nearRain as config } from '../config/rain';
import type { StormMoment } from '../storm/moment';
import { bandsAt } from '../storm/rain-bands';
import { rainExtinction, readPair } from '../storm/rain-optics';
import { windAt, windFrame } from '../storm/wind';
import { henyeyGreenstein } from './cloud';
import type { Cloud } from './cloud';
import { fromScene } from './coordinates';
import { cellRandom } from './noise';
import type { RainNodes } from './rain-nodes';
import type { Sky } from './sky';

// Rain and hail around the camera, docs/SPEC.md section 10, task 2.7: layers that hide what is behind them, and single drops
// and stones that fall past. It all disappears where it does not rain. The rest of the rain is in the rays of the cloud.

type Float = Node<'float'>;
type Vector3Node = Node<'vec3'>;
type Falling = typeof config.drops | typeof config.hail;

/** How wide a drop or a stone is, m, how fast it falls, m/s, and for how long it is smeared along its way, s. */
interface FallingShape {
  readonly width: Float;
  readonly fall: Float;
  readonly exposure: (speed: Float) => Float;
}

/** s after which the fall begins anew. Every drop falls through its box a whole number of times in it, so nothing jumps. */
const cycle = 64;
const fastestCamera = 40; // m/s, streaks do not get longer when the free camera flies faster

/** Of a place given from the camera. */
const clip = (offset: Vector3Node) => cameraProjectionMatrix.mul(vec4(cameraViewMatrix.mul(vec4(offset, 0)).xyz, 1));

const wrap = (value: number, period: number) => value - Math.floor(value / period) * period;

export class NearRain {
  /** Has to be in the scene, after the cloud. */
  readonly object = new Object3D();
  readonly #layers = new Object3D();
  readonly #rain: RainNodes;
  readonly #cloud: Cloud;
  readonly #sky: Sky;
  readonly #hailSize = uniform(0).setGroup(renderGroup); // m
  readonly #time = uniform(0).setGroup(renderGroup);     // of the fall, s
  readonly #wind = uniform(new Vector3()).setGroup(renderGroup);     // around the camera, m/s, axes of the scene
  readonly #cameraSpeed = uniform(new Vector3()).setGroup(renderGroup);
  readonly #size = uniform(new Vector2(1, 1)).setGroup(renderGroup);
  readonly #drops: { mesh: Mesh<InstancedBufferGeometry>; offset: Vector3; box: Vec3 };
  readonly #hail: { mesh: Mesh<InstancedBufferGeometry>; offset: Vector3; box: Vec3 };
  readonly #drift: [east: number, north: number] = [0, 0]; // how far the wind has carried everything, m
  readonly #velocity = new Float64Array(3);
  #last: { time: number; run: StormMoment['run']; camera: Vector3 } | null = null;

  constructor(cloud: Cloud, rain: RainNodes, sky: Sky) {
    this.#cloud = cloud;
    this.#rain = rain;
    this.#sky = sky;
    this.object.name = 'near rain';
    for (let i = 1; i < config.layers.length; i++) this.#layers.add(this.#createLayer(config.layers[i - 1] ?? 0, config.layers[i] ?? 0));
    this.object.add(this.#layers);
    const { drops, hail } = config;
    this.#drops = this.#createFalling('drops', drops, (random) => {
      const diameter = mix(float(drops.sizes[0]), drops.sizes[1], random.mul(random)).toVar();
      // Atlas et al. (1973), as in src/storm/precipitation.ts.
      return { width: float(drops.width), fall: exp(diameter.mul(-0.6)).mul(-10.3).add(9.65), exposure: () => float(drops.exposure) };
    });
    this.#hail = this.#createFalling('hail', hail, (random) => {
      const diameter = this.#hailSize.mul(mix(float(hail.sizes[0]), hail.sizes[1], random)).toVar();
      return {
        width: diameter,
        fall: diameter.mul(1000).max(1).sqrt().mul(4.5), // docs/SPEC.md section 5
        exposure: (speed) => diameter.mul(hail.longest).div(speed.max(1)).min(hail.exposure),
      };
    }, (across) => this.#stone(across));
    this.object.add(this.#drops.mesh, this.#hail.mesh);
    this.object.visible = false;
  }

  /** Call once a frame, when the camera has its place. `origin` as in `StormNodes.update`, `seconds` of real time since the last frame. */
  update(renderer: WebGPURenderer, camera: PerspectiveCamera, { run, state, maps, mapShare }: StormMoment, origin: Vec2, seconds: number): void {
    const [x, y, up] = fromScene(camera.position);
    const [east, north] = [x + origin[0], y + origin[1]];
    const { rain, hail } = readPair(maps, mapShare, [east - state.pos[0], north - state.pos[1], up], bandsAt(run.wrapped, state));
    // It fades in from the least rain on, so that nothing appears at once.
    const isWet = rain > config.least || hail > 1;
    this.object.visible = isWet;
    // Light rain hides next to nothing over this short way. Then the curtains begin at the camera.
    const reach = config.layers.at(-1) ?? 0;
    const extinction = isWet ? this.#rain.drawnNear(rainExtinction(rain, hail)) : 0;
    this.#layers.visible = extinction * reach > config.leastHidden;
    this.#rain.nearReach.value = this.#layers.visible ? reach : 0;
    this.#rain.atCamera.value = extinction;

    const last = this.#last;
    this.#last = { time: state.time, run, camera: camera.position.clone() };
    const passed = last ? state.time - last.time : 0;
    if (!last || last.run !== run || passed < 0 || passed > config.jumpTime) {
      this.#drift.fill(0);
      this.#time.value = 0;
    }
    if (!isWet) return;

    renderer.getDrawingBufferSize(this.#size.value);
    this.#hailSize.value = hail / 1000;
    windAt(windFrame(run.wind, state), [east, north, up], this.#velocity);
    const [u = 0, v = 0, w = 0] = this.#velocity;
    this.#wind.value.set(u, w, -v);
    if (last && passed > 0 && passed <= config.jumpTime) {
      this.#drift[0] += u * passed;
      this.#drift[1] += v * passed;
      this.#time.value = wrap(this.#time.value + passed, cycle);
    }
    // Rain comes toward the windshield. Standing still, or after a jump, there is no such wind.
    const speed = this.#cameraSpeed.value;
    if (last && seconds > 0) speed.subVectors(camera.position, last.camera).divideScalar(seconds);
    else speed.set(0, 0, 0);
    if (speed.length() > fastestCamera) speed.setLength(speed.length() > 1000 ? 0 : fastestCamera);

    for (const { offset, box } of [this.#drops, this.#hail]) {
      const place = [this.#drift[0] - x, -up, -this.#drift[1] + y];
      offset.set(...place.map((value, i) => wrap(value / (box[i] ?? 1), 1)) as unknown as Vec3);
    }
    const { drops, hail: stones } = config;
    this.#drops.mesh.geometry.instanceCount = Math.round(drops.most * Math.min((rain / drops.full) ** drops.power, 1));
    this.#hail.mesh.geometry.instanceCount = Math.round(stones.most * Math.min((hail / stones.full) ** 2, 1));
  }

  /** Light of the rain at the camera in a direction, kcd/m². The place is the same everywhere, so the vertices are enough. */
  #light(direction: Vector3Node): Vector3Node {
    const parts = (...names: ('once' | 'again' | 'deep' | 'even')[]) => varying(Fn(() => {
      const light = this.#rain.lightParts(this.#cloud.nodes.placeOf(cameraPosition).toVar(), this.#rain.atCamera);
      return names.map((name) => light[name]).reduce((sum, part) => sum.add(part));
    })());
    const cosine = direction.dot(this.#sky.toSun).toVar();
    const { asymmetry, second } = cloudOptics;
    return parts('once').mul(henyeyGreenstein(cosine, asymmetry))
      .add(parts('again').mul(henyeyGreenstein(cosine, asymmetry * second.asymmetry))).add(parts('deep', 'even'));
  }

  /** The rain between two distances from the camera, m, as one picture in front of what is behind it. */
  #createLayer(from: number, to: number): Mesh {
    const material = createMaterial('near rain');
    const scale = vec2(cameraProjectionMatrix.mul(vec4(1, 0, 0, 0)).x, cameraProjectionMatrix.mul(vec4(0, 1, 0, 0)).y);
    const ray = varying(cameraWorldMatrix.mul(vec4(positionGeometry.xy.div(scale), -1, 0)).xyz); // its part along the view is 1
    material.vertexNode = vec4(positionGeometry.xy, 0.5, 1);
    const length = ray.length();
    /** Distance of the ground, m. */
    const ground = ray.y.lessThan(-1e-5).select(cameraPosition.y.div(ray.y.min(-1e-5).negate()).mul(length), 1e6);
    material.fragmentNode = Fn(() => {
      const hidden = exp(this.#rain.atCamera.mul(ground.clamp(from, to).sub(from)).negate()).oneMinus().toVar();
      return vec4(this.#light(ray.div(length)).mul(hidden), hidden);
    })();
    material.depthNode = Fn(() => {
      const at = cameraProjectionMatrix.mul(vec4(0, 0, ground.mul(0.8).min((from + to) / 2).div(length).negate(), 1)).toVar();
      return this.#cloud.toDepth(at.z.div(at.w));
    })();
    const geometry = new BufferGeometry();
    geometry.setAttribute('position', new Float32BufferAttribute([-1, 3, 0, -1, -1, 0, 3, -1, 0], 3));
    const mesh = new Mesh(geometry, material);
    mesh.name = 'near rain';
    mesh.frustumCulled = false;
    return mesh;
  }

  /** A tumbling lump of ice, see `#createFalling`: a ball whose surface goes in and out. */
  #stone(across: Node<'vec2'>): Node<'vec2'> {
    const { turns, lumps, shade } = config.hail;
    // How it lies at first and around which axis it turns. It turns a whole number of times in a cycle.
    const [first, second] = [varying(cellRandom(ivec2(int(instanceIndex), 0), uint(13))), varying(cellRandom(ivec2(int(instanceIndex), 0), uint(14)))];
    const rate = mix(float(turns[0]), turns[1], second.x).mul(cycle).round().mul(2 * Math.PI / cycle);
    const angle = this.#time.mul(rate).add(first.x.mul(2 * Math.PI)).toVar();
    const height = second.y.mul(2).sub(1).toVar();
    const around = first.y.mul(2 * Math.PI).toVar();
    const axis = vec3(vec2(around.cos(), around.sin()).mul(height.mul(height).oneMinus().max(0).sqrt()), height).toVar();
    // The point of the ball that is seen here, before it was turned.
    const r = across.length().toVar();
    const seen = vec3(across.div(r.max(1)), r.mul(r).oneMinus().max(0).sqrt()).toVar();
    const [c, s] = [angle.cos().toVar(), angle.sin().toVar()];
    const own = seen.mul(c).add(axis.cross(seen).mul(s)).add(axis.mul(axis.dot(seen).mul(c.oneMinus()))).toVar();
    const waves = own.mul(vec3(3.1, 2.6, 3.7)).add(second.mul(20)).sin().add(own.yzx.mul(vec3(6.3, 7.1, 5.6)).add(first.mul(20)).sin().mul(0.5));
    const lump = waves.x.add(waves.y).add(waves.z).div(4.5).toVar(); // -1 to 1
    const upward = across.y.clamp(-1, 1).mul(0.5).add(0.5);
    return vec2(lump.add(1).mul(lumps).negate().add(1), mix(float(1 - shade), 1, upward).mul(lump.mul(-0.5).add(1)));
  }

  /**
   * Streaks as long as the way of a drop while the picture is taken. `surface` gets a point of the picture from the middle of the
   * streak, in halves of its width with y up, and gives the radius there and how bright it is.
   */
  #createFalling(name: string, falling: Falling, shape: (random: Float) => FallingShape, surface?: (across: Node<'vec2'>) => Node<'vec2'>) {
    const geometry = new InstancedBufferGeometry();
    geometry.setAttribute('position', new Float32BufferAttribute([0, -1, 0, 1, -1, 0, 1, 1, 0, 0, 1, 0], 3));
    geometry.setIndex([0, 1, 2, 0, 2, 3]);
    geometry.instanceCount = 0;
    const offsetNode = uniform(new Vector3()).setGroup(renderGroup);
    const [bx, by, bz] = falling.box;
    const box = vec3(bx, by, bz);

    const random = cellRandom(ivec2(int(instanceIndex), 0), uint(11)).toVar();
    const { width, fall: exactFall, exposure } = shape(cellRandom(ivec2(int(instanceIndex), 1), uint(12)).x);
    const fall = exactFall.mul(cycle / by).round().max(1).mul(by / cycle).toVar();
    const share = random.add(offsetNode).sub(vec3(0, fall.mul(this.#time).div(by), 0)).fract().toVar();
    const at = share.sub(0.5).mul(box).toVar(); // from the camera
    const velocity = this.#wind.sub(vec3(0, fall, 0)).sub(this.#cameraSpeed);
    const blur = velocity.mul(exposure(velocity.length())).toVar(); // m
    const tail = at.sub(blur).toVar();

    const material = createMaterial(name);
    const distance = at.length().toVar();
    const edge = at.abs().div(box.mul(0.5));
    const fade = smoothstep(1, 0.75, max(edge.x, max(edge.y, edge.z))).mul(smoothstep(0.5, 1.2, distance));
    const pixels = cameraProjectionMatrix.mul(vec4(0, 1, 0, 0)).y.mul(this.#size.y).div(2).div(distance);
    const seen = width.mul(pixels).toVar();
    const shown = max(seen, float(config.leastPixels)).toVar();
    // A streak hides only for the time in which the drop is in front of a point.
    const way = blur.length().max(width);
    const alpha = varying(fade.mul(seen.div(shown)).mul(width.div(way).mul(falling.strength).min(0.85)));
    const light = varying(this.#light(at.div(distance)).mul(falling.brightness));

    const [a, b] = [clip(at).toVar(), clip(tail).toVar()];
    const half = this.#size.mul(0.5);
    const along = b.xy.div(b.w.max(1e-3)).sub(a.xy.div(a.w.max(1e-3))).mul(half).toVar();
    /** Half its length, in halves of its width, and half its width in pixels. */
    const size = vec2(along.length().div(shown), shown.div(2).max(1));
    const unit = along.div(along.length().max(1e-3)).toVar();
    const corner = unit.mul(positionGeometry.x.mul(2).sub(1).mul(size.x.add(1))).add(vec2(unit.y.negate(), unit.x).mul(positionGeometry.y));
    material.vertexNode = Fn(() => {
      const own = mix(a, b, positionGeometry.x).toVar();
      const across = vec2(unit.y.negate(), unit.x).mul(positionGeometry.y);
      const further = unit.mul(positionGeometry.x.mul(2).sub(1)); // round stones need room at both ends
      const placed = vec4(own.xy.add(across.add(further).mul(shown).div(2).div(half).mul(own.w)), own.zw);
      return a.w.min(b.w).lessThan(0.3).select(vec4(0, 0, -2, 1), placed);
    })();
    material.fragmentNode = Fn(() => {
      // A band with round ends: far from its ends only the distance from its middle counts. All in halves of its width.
      const long = varying(size.x);
      const beyond = varying(positionGeometry.x.mul(2).sub(1).mul(size.x.add(1))).abs().sub(long).max(0);
      const r = vec2(beyond, varying(positionGeometry.y)).length();
      if (!surface) {
        const covered = alpha.mul(r.oneMinus().mul(varying(size.y)).clamp(0, 1));
        return vec4(light.mul(covered), covered);
      }
      const lump = surface(varying(corner)).toVar();
      const covered = alpha.mul(lump.x.sub(r).mul(varying(size.y)).clamp(0, 1));
      return vec4(light.mul(lump.y).mul(covered), covered);
    })();
    const mesh = new Mesh(geometry, material);
    mesh.name = name;
    mesh.frustumCulled = false;
    return { mesh, offset: offsetNode.value, box: falling.box as Vec3 };
  }
}

function createMaterial(name: string): NodeMaterial {
  const material = new NodeMaterial();
  material.name = name;
  material.fog = false;
  material.transparent = true;
  material.depthWrite = false;
  material.blending = CustomBlending;
  material.blendSrc = OneFactor;
  material.blendDst = OneMinusSrcAlphaFactor;
  return material;
}
