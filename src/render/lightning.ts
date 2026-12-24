import {
  AdditiveBlending, InstancedBufferAttribute, InstancedBufferGeometry, Float32BufferAttribute, Mesh, NodeMaterial, Vector2, Vector4,
} from 'three/webgpu';
import type { Node, WebGPURenderer } from 'three/webgpu';
import {
  attribute, Break, cameraPosition, cameraProjectionMatrix, cameraViewMatrix, exp, float, Fn, If, int, Loop, max, mix, positionGeometry,
  renderGroup, uniform, uniformArray, varying, vec2, vec3, vec4,
} from 'three/tsl';
import type { Vec2, Vec3 } from '../atmosphere/types';
import { cloudOptics } from '../config/cloud-drawing';
import { lightningDrawing as config } from '../config/rain';
import { channelOf, createLightning, lightOf, longestFlash } from '../storm/lightning';
import type { Flash, Lightning } from '../storm/lightning';
import type { StormMoment, StormRun } from '../storm/moment';
import type { Cloud } from './cloud';
import type { Sky } from './sky';

// Draws the lightning of src/storm/lightning.ts, docs/SPEC.md section 10, task 2.7: the light of the flashes for the cloud, the
// rain and the ground, and the bright channels.

type Float = Node<'float'>;
type Vector3Node = Node<'vec3'>;

/** Lights at the same time: two in the cloud and one below it for each flash. */
const counts = { inside: 2 * config.most, below: config.most };

/** Light of the flashes for shaders. A `place` is [east, north, up] in m from the mesocyclone. */
export interface LightningNodes {
  /** Light that a place deep in the cloud sends out in every direction, kcd/m². */
  inCloud(place: Vector3Node): Vector3Node;
  /** The same for a drop of rain or a bit of haze in the open air. */
  inAir(place: Vector3Node): Vector3Node;
  /** Light on the level ground, klx, without its color. */
  onGround(place: Vector3Node): Float;
}

type Lights = ReturnType<typeof uniformArray<'vec4'>>;

const tint = vec3(...config.color);

const clip = (place: Vector3Node) => cameraProjectionMatrix.mul(cameraViewMatrix.mul(vec4(place, 1)));

/** Lets a flash through only if fewer than `most` new ones were let through in the last second of real time. */
export class FlashGuard {
  readonly #most: number;
  #clock = 0;                   // s of real time
  #admitted: number[] = [];     // when, on this clock
  readonly #known = new Map<number, boolean>();

  constructor(most: number = config.most) {
    this.#most = most;
  }

  /**
   * The storm itself has no more than that, but a storm that is played faster or jumps can bring them closer together. Then
   * the flash is left out from its start to its end. `seconds` have passed since the last call.
   */
  admit<T extends { readonly slot: number }>(flashes: readonly T[], seconds: number): T[] {
    this.#clock += seconds;
    this.#admitted = this.#admitted.filter((time) => this.#clock - time <= 1);
    const present = new Set(flashes.map(({ slot }) => slot));
    for (const slot of this.#known.keys()) if (!present.has(slot)) this.#known.delete(slot);
    return flashes.filter(({ slot }) => {
      let isShown = this.#known.get(slot);
      if (isShown === undefined) {
        isShown = this.#admitted.length < this.#most;
        if (isShown) this.#admitted.push(this.#clock);
        this.#known.set(slot, isShown);
      }
      return isShown;
    });
  }
}

export class LightningLight implements LightningNodes {
  readonly #inside = Array.from({ length: counts.inside }, () => new Vector4());
  readonly #below = Array.from({ length: counts.below }, () => new Vector4());
  readonly #insideNode = uniformArray<'vec4'>(this.#inside, 'vec4').setGroup(renderGroup);
  readonly #belowNode = uniformArray<'vec4'>(this.#below, 'vec4').setGroup(renderGroup);
  readonly #active = uniform(0).setGroup(renderGroup);
  readonly #guard = new FlashGuard();
  #run: StormRun | null = null;
  #lightning: Lightning | null = null;
  /** What is shown now, with the light of each. */
  shown: { readonly flash: Flash; readonly channel: number; readonly first: number }[] = [];

  /** Sums over lights that are on. `share` gets the vector to the light and its power, klm. */
  #sum(lights: Lights, count: number, share: (toLight: Vector3Node, power: Float) => Float, place: Vector3Node): Float {
    const sum = float(0).toVar();
    If(this.#active.greaterThan(0), () => {
      for (let i = 0; i < count; i++) {
        const light = vec4(lights.element(i)).toVar();
        sum.addAssign(share(light.xyz.sub(place).toVar(), light.w));
      }
    });
    return sum;
  }

  /**
   * Light that is scattered again and again spreads like heat: P * 3 s / (4 π r) at the distance r, where 1/s is the way after
   * which it has forgotten its direction. The cloud ends somewhere and lets it out, so it also fades over `reach`.
   */
  inCloud(place: Vector3Node): Vector3Node {
    const s = cloudOptics.extinction * (1 - cloudOptics.asymmetry);
    return this.#sum(this.#insideNode, counts.inside, (to, power) => {
      const r = to.dot(to).add(config.spread.inCloud ** 2).sqrt().toVar();
      return power.mul(3 * s).div(r).mul(exp(r.div(-config.reach)));
    }, place).div(16 * Math.PI ** 2).mul(tint);
  }

  /** Spread evenly over a sphere, and the light of the cloud as if it came from its middle. */
  #around(place: Vector3Node, share: (toLight: Vector3Node, rSquared: Float) => Float): Float {
    const free = (to: Vector3Node, power: Float) => {
      const rSquared = to.dot(to).add(config.spread.open ** 2).toVar();
      return power.div(rSquared.mul(4 * Math.PI)).mul(share(to, rSquared));
    };
    return this.#sum(this.#belowNode, counts.below, free, place)
      .add(this.#sum(this.#insideNode, counts.inside, free, place).mul(config.throughBase));
  }

  inAir(place: Vector3Node): Vector3Node {
    return this.#around(place, () => float(1)).div(4 * Math.PI).mul(tint);
  }

  onGround(place: Vector3Node): Float {
    return this.#around(place, (to, rSquared) => to.z.max(0).div(rSquared.sqrt()));
  }

  /** Call once a frame, `seconds` of real time after the last one, with the exposure of the picture. */
  update({ run, state }: StormMoment, seconds: number, exposure: number): void {
    if (run !== this.#run) {
      this.#run = run;
      this.#lightning = createLightning(run);
    }
    const flashes = this.#lightning?.flashesBetween(state.time - longestFlash, state.time + 1e-9) ?? [];
    const lit = this.#guard.admit(flashes, seconds)
      .map((flash) => ({ flash, ...lightOf(flash, state.time - flash.time) }))
      .filter(({ glow }) => glow > 0)
      .toSorted((a, b) => b.glow - a.glow).slice(0, config.most);
    this.shown = lit;
    this.#active.value = lit.length;

    // At dusk the exposure is open, and the same flash would fill the screen with white.
    const s = cloudOptics.extinction * (1 - cloudOptics.asymmetry);
    const { inCloud: spread } = config.spread;
    const brightest = config.power.inCloud * 3 * s / (16 * Math.PI ** 2 * spread) * Math.exp(-spread / config.reach); // kcd/m²
    const limited = Math.min(1, config.glowLimit / (brightest * exposure));
    const [east, north] = state.pos;
    const set = (light: Vector4 | undefined, place: Vec3, power: number) => light?.set(place[0] - east, place[1] - north, place[2], power * limited);
    for (const light of [...this.#inside, ...this.#below]) light.w = 0;
    for (const [i, { flash: { kind, start, end, strength }, glow }] of lit.entries()) {
      const [first, second, below] = [this.#inside[2 * i], this.#inside[2 * i + 1], this.#below[i]];
      const between = (share: number): Vec3 => [0, 1, 2].map((k) => (start[k] ?? 0) + ((end[k] ?? 0) - (start[k] ?? 0)) * share) as unknown as Vec3;
      const power = config.power.inCloud * strength * glow;
      if (kind === 'toGround') {
        set(first, start, power);
        set(below, between(0.93), config.power.below * strength * glow);
      } else {
        set(first, between(0.2), power * 0.5);
        set(second, between(0.8), power * 0.5);
      }
    }
  }
}

/** The channels: bands that face the camera, one for each straight piece. */
export class LightningChannels {
  /** Has to be in the scene, after the cloud. */
  readonly object: Mesh;
  readonly #light: LightningLight;
  readonly #geometry = new InstancedBufferGeometry();
  readonly #pieces = ['pieceFrom', 'pieceTo', 'pieceKind'].map((name) => {
    const part = new InstancedBufferAttribute(new Float32Array(3 * config.channel.mostPieces), 3);
    this.#geometry.setAttribute(name, part);
    return part;
  });
  readonly #strengths = Array.from({ length: config.most }, () => new Vector2());
  readonly #strengthNode = uniformArray<'vec2'>(this.#strengths, 'vec2').setGroup(renderGroup);
  readonly #size = uniform(new Vector2(1, 1));
  #slots = '';

  constructor(light: LightningLight, cloud: Cloud, sky: Sky) {
    this.#light = light;
    this.#geometry.setAttribute('position', new Float32BufferAttribute([0, -1, 0, 1, -1, 0, 1, 1, 0, 0, 1, 0], 3));
    this.#geometry.setIndex([0, 1, 2, 0, 2, 3]);
    this.#geometry.instanceCount = 0;
    this.object = new Mesh(this.#geometry, this.#createMaterial(cloud, sky));
    this.object.name = 'lightning';
    this.object.frustumCulled = false;
    this.object.visible = false;
  }

  /** Each piece has nine numbers: its ends, its strength, whether it is a branch, and the number of its flash. */
  #setPieces(values: readonly number[]): void {
    const count = Math.min(values.length / 9, config.channel.mostPieces);
    for (const [part, attributeOfPart] of this.#pieces.entries()) {
      for (let i = 0; i < 3 * count; i++) attributeOfPart.array[i] = values[Math.floor(i / 3) * 9 + 3 * part + i % 3] ?? 0;
      attributeOfPart.needsUpdate = true;
    }
    this.#geometry.instanceCount = count;
  }

  /** Call after `LightningLight.update`. `origin` as in `StormNodes.update`. */
  update(renderer: WebGPURenderer, seed: number, origin: Vec2): void {
    const { shown } = this.#light;
    renderer.getDrawingBufferSize(this.#size.value);
    this.object.visible = shown.length > 0;
    const slots = shown.map(({ flash }) => flash.slot).join();
    if (slots !== this.#slots && shown.length > 0) {
      this.#slots = slots;
      const toScene = ([east, north, up]: Vec3) => [east - origin[0], up, origin[1] - north];
      this.#setPieces(shown.flatMap(({ flash }, i) => channelOf(seed, flash)
        .flatMap(({ from, to, strength, isBranch }) => [...toScene(from), ...toScene(to), strength, Number(isBranch), i])));
    }
    for (const [i, value] of this.#strengths.entries()) value.set(shown[i]?.channel ?? 0, shown[i]?.first ?? 0);
  }

  #createMaterial(cloud: Cloud, sky: Sky): NodeMaterial {
    const { luminance, width, pixels, halo, haloShare, steps } = config.channel;
    const material = new NodeMaterial();
    material.name = 'lightning';
    material.fog = false;
    material.transparent = true;
    material.depthWrite = false;
    material.blending = AdditiveBlending;

    const [from, to, kind] = [attribute<'vec3'>('pieceFrom', 'vec3'), attribute<'vec3'>('pieceTo', 'vec3'), attribute<'vec3'>('pieceKind', 'vec3')];
    const end = positionGeometry.x;
    const here = mix(from, to, end);

    /** What cloud and rain leave of the light on its way to the camera. */
    const visible = Fn(() => {
      const { nodes, rain } = cloud;
      const eye = nodes.placeOf(cameraPosition).toVar();
      const way = nodes.placeOf(here).sub(eye).toVar();
      const length = way.length().max(1).toVar();
      const direction = way.div(length).toVar();
      const thickness = float(0).toVar();
      const t = float(0).toVar();
      const least = length.div(steps).toVar();
      Loop({ start: int(0), end: int(steps), type: 'int', condition: '<' }, () => {
        If(t.greaterThanEqual(length).or(thickness.greaterThan(8)), () => { Break(); });
        const step = least.min(length.sub(t)).toVar();
        const place = eye.add(direction.mul(t.add(step.mul(0.5)))).toVar();
        const shape = nodes.shapeAt(place);
        thickness.addAssign(nodes.densityFrom(shape.distance, shape, step.min(300)).mul(cloudOptics.extinction).mul(step));
        if (rain) thickness.addAssign(rain.extinctionAt(place).mul(step));
        t.addAssign(step);
      });
      // The way that light scattered forward takes is nearly the same, so a channel shines through more than its image would.
      return exp(thickness.negate());
    })();
    const strength = vec2(this.#strengthNode.element(int(kind.z)));
    const air = sky.hazeTo(here).transmittance;
    const light = varying(mix(strength.x, strength.y, kind.y).mul(kind.x).mul(visible).mul(air));
    const distance = here.sub(cameraPosition).length();
    // How wide it is on the screen, pixels. Where it would be thinner than `pixels` it gets paler instead.
    const seen = float(width).mul(cameraProjectionMatrix.mul(vec4(0, 1, 0, 0)).y).mul(this.#size.y).div(2).div(distance.max(1)).toVar();
    const shownWidth = max(seen, float(pixels)).toVar();
    const pale = varying(seen.div(shownWidth));

    material.vertexNode = Fn(() => {
      const [a, b] = [clip(from).toVar(), clip(to).toVar()];
      const half = this.#size.mul(0.5);
      const [p, q] = [a.xy.div(a.w.max(1e-3)).mul(half).toVar(), b.xy.div(b.w.max(1e-3)).mul(half).toVar()];
      const along = q.sub(p).toVar();
      const unit = along.div(along.length().max(1e-3)).toVar();
      const across = vec2(unit.y.negate(), unit.x).mul(positionGeometry.y).mul(shownWidth.mul(halo / 2));
      const own = mix(a, b, end).toVar();
      const placed = vec4(own.xy.add(across.div(half).mul(own.w)), own.zw);
      return a.w.min(b.w).lessThan(1).select(vec4(0, 0, -2, 1), placed); // behind the camera
    })();
    material.fragmentNode = Fn(() => {
      const away = varying(positionGeometry.y).abs().mul(halo).toVar(); // in halves of the width
      const core = away.mul(away).mul(-1.2).exp();
      const glare = away.div(halo).oneMinus().max(0).pow(2).mul(haloShare);
      return vec4(tint.mul(light).mul(pale).mul(core.add(glare)).mul(luminance), 1);
    })();
    return material;
  }
}
