import {
  Color, DoubleSide, Float32BufferAttribute, InstancedBufferGeometry, Mesh, MeshBasicNodeMaterial, Vector2,
} from 'three/webgpu';
import type { Node } from 'three/webgpu';
import {
  cameraPosition, cameraProjectionMatrix, cos, cross, float, floor, Fn, instanceIndex, int, ivec2, mix, positionGeometry, screenSize, select, sin,
  uint, uniform, varying, vec2, vec3, vec4,
} from 'three/tsl';
import { ease } from '../atmosphere/numeric';
import type { Vec2 } from '../atmosphere/types';
import { debris as config } from '../config/funnel';
import type { StormState } from '../storm/types';
import type { Cloud } from './cloud';
import { cellRandom } from './noise';
import type { Sky } from './sky';
import { angularShare } from './wind-nodes';

// Pieces that fly around the foot of the tornado, docs/SPEC.md section 10, task 2.6. A piece has no memory: its place is a
// formula of its number and the time. It leaves the ground, circles while it rises and falls, and lands farther out; then it
// begins anew somewhere else. The CPU does nothing for a single piece.

const { PI } = Math;

/** s, after which everything repeats, so that the time of a long storm keeps its digits on the GPU. */
const cycle = 240;

const between = ([low, high]: readonly [number, number], share: Node<'float'>) => mix(float(low), float(high), share);

export class Debris {
  /** Has to be in the scene. Hidden while nothing flies. */
  readonly object: Mesh;
  readonly #foot = uniform(new Vector2());      // in the scene, east and north
  readonly #slope = uniform(new Vector2());     // of the axis, m sideways for every m up
  readonly #vm = uniform(0);
  readonly #rm = uniform(1);
  readonly #strength = uniform(0);
  readonly #time = uniform(0);

  constructor(sky: Sky, cloud: Cloud) {
    const geometry = new InstancedBufferGeometry();
    geometry.setAttribute('position', new Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3));
    geometry.setIndex([0, 1, 2, 0, 2, 3]);
    geometry.instanceCount = config.count;
    this.object = new Mesh(geometry, this.#createMaterial(sky, cloud));
    this.object.name = 'debris';
    this.object.frustumCulled = false;
    this.object.visible = false;
    // Between the ground and the cloud, see `SceneDrawer`. A pass of its own there costs 0.3 ms at 1080p also while it is hidden.
    this.object.renderOrder = -1.5;
  }

  /** Shows this moment from the next picture on. `origin` as in `StormNodes.update`. */
  update({ time, tornado }: StormState, origin: Vec2 = [0, 0]): void {
    const strength = tornado ? ease((tornado.vm - config.threshold) / (config.fullSpeed - config.threshold)) : 0;
    this.object.visible = strength > 0;
    if (!tornado || strength === 0) return;
    this.#foot.value.set(tornado.pos[0] - origin[0], tornado.pos[1] - origin[1]);
    this.#slope.value.set(tornado.topOffset[0] / tornado.base, tornado.topOffset[1] / tornado.base);
    this.#vm.value = tornado.vm;
    this.#rm.value = tornado.rm;
    this.#strength.value = strength;
    this.#time.value = time % cycle;
  }

  #createMaterial(sky: Sky, cloud: Cloud): MeshBasicNodeMaterial {
    const material = new MeshBasicNodeMaterial();
    material.name = 'debris';
    material.side = DoubleSide;
    const shade = varying(vec3(0), 'debrisColor');
    material.positionNode = Fn(() => {
      const number = int(instanceIndex);
      const own = cellRandom(ivec2(number, int(0)), uint(20)).toVar();
      // Whole numbers of lives in a cycle, so that nothing jumps when the time begins anew.
      const lives = floor(float(cycle).div(between(config.life, own.x))).toVar();
      const age = this.#time.div(cycle).mul(lives).add(own.y).toVar();
      const share = age.fract().toVar();
      const seconds = share.mul(cycle).div(lives).toVar();
      const life = int(age.floor().mod(lives)).add(1).toVar();
      const start = cellRandom(ivec2(number, life), uint(21)).toVar();
      const more = cellRandom(ivec2(number, life), uint(22)).toVar();

      const [near, far] = config.radius;
      const from = between([near, (near + far) / 2], start.x).toVar();
      const to = mix(from, far, start.y).toVar();
      const x = mix(from, to, share).toVar();
      const middle = from.add(to).div(2).toVar();
      const rate = this.#vm.div(this.#rm).mul(angularShare(middle.mul(middle))).mul(config.slip);
      const angle = start.z.mul(2 * PI).add(rate.mul(seconds)).toVar();
      // Few pieces fly high.
      const height = between(config.height, more.x.mul(more.x)).mul(this.#strength).toVar();
      const up = height.mul(share.mul(share.oneMinus()).mul(4)).add(0.5).toVar();
      const flat = this.#foot.add(this.#slope.mul(up)).add(vec2(cos(angle), sin(angle)).mul(x.mul(this.#rm))).toVar();
      const place = vec3(flat.x, up, flat.y.negate()).toVar();

      const away = place.sub(cameraPosition).toVar();
      const pixel = away.length().mul(2).div(cameraProjectionMatrix.mul(vec4(0, 1, 0, 0)).y.mul(screenSize.y)).toVar();
      const full = between(config.size, own.z.mul(own.z)).toVar();
      // With less wind fewer pieces fly, and those far smaller than a pixel are left out.
      const size = full.mul(this.#strength.smoothstep(more.y.mul(0.9), more.y.mul(0.9).add(0.1))).mul(full.div(pixel).smoothstep(0.3, 0.6)).toVar();

      const tumble = between(config.tumble, more.z).mul(seconds).add(start.z.mul(6)).toVar();
      const axis = more.sub(0.5).add(vec3(0.01, 0.02, 0.03)).normalize().toVar();
      const first = cross(axis, vec3(0.31, 0.95, 0.05)).normalize().toVar();
      const second = cross(axis, first).toVar();
      const side = first.mul(cos(tumble)).add(second.mul(sin(tumble))).toVar();
      const along = axis;
      const faces = cross(side, along).toVar();
      const normal = select(faces.dot(away).greaterThan(0), faces.negate(), faces).toVar();

      const { sun, sky: open } = cloud.shares(away);
      const colors = config.colors.map((hex) => { const { r, g, b } = new Color(hex); return vec3(r, g, b); });
      const [wood = vec3(0), metal = vec3(0), plant = vec3(0)] = colors;
      const color = select(own.x.lessThan(0.4), wood, select(own.x.lessThan(0.6), metal, plant));
      shade.assign(color.mul(sky.irradiance(normal, up, sun, open)).div(PI));
      // Boards and sheets: longer than wide.
      return place.add(side.mul(positionGeometry.x.mul(size).mul(0.2))).add(along.mul(positionGeometry.y.mul(size).mul(0.5)));
    })();
    material.colorNode = shade;
    return material;
  }
}
