import {
  HalfFloatType, LinearFilter, NodeMaterial, QuadMesh, RenderPipeline, RenderTarget, RepeatWrapping, SRGBColorSpace, Vector2, Vector3,
} from 'three/webgpu';
import type { Node, PerspectiveCamera, Texture, WebGPURenderer } from 'three/webgpu';
import {
  clamp, exp, Fn, int, interleavedGradientNoise, ivec2, mix, renderOutput, screenCoordinate, screenUV, smoothstep, texture, uint, uniform, vec2, vec3, vec4,
} from 'three/tsl';
import { ease } from '../atmosphere/numeric';
import { footage as config } from '../config/footage';
import { land } from '../config/field';
import { eveningShare, exposeForLights, overHorizon, warmBetween } from './evening-exposure';
import { cellRandom } from './noise';
import type { Sky } from './sky';

// The look "footage", src/config/footage.ts: passes over the finished picture. They come after everything that joins earlier frames, so the
// noise never gets into the history of the cloud. While the look is off, nothing of this is drawn or made.

type Float = Node<'float'>;
type Color3 = Node<'vec3'>;

/** Brightness and two values of color, as television did it: YIQ, the matrices of the first NTSC standard of 1953, rounded. */
const toParts = (color: Color3) => vec3(
  color.dot(vec3(0.299, 0.587, 0.114)), color.dot(vec3(0.596, -0.274, -0.322)), color.dot(vec3(0.211, -0.523, 0.312)));
const toColor = (y: Float, i: Float, q: Float) => vec3(
  y.add(i.mul(0.956)).add(q.mul(0.621)), y.sub(i.mul(0.272)).sub(q.mul(0.647)), y.sub(i.mul(1.106)).add(q.mul(1.703)));

/** What belongs to a height of the sun in degrees if there is one value for the day and one for the night. */
function byDaylight({ day, night }: { readonly day: number; readonly night: number }, elevation: number): number {
  const [from, to] = config.nightfall;
  return day + (night - day) * ease((from - elevation) / (from - to));
}
/** The gain of light places. */
export const gainAt = (elevation: number) => byDaylight(config.gain.most, elevation);
/** Times the values of the noise in the config. */
export const noiseStrength = (elevation: number) => byDaylight(config.noise.strength, elevation);
/** Share of the light of flashes. */
export const flashShare = (elevation: number) => byDaylight(config.flashes, elevation);

/** The brightness that the camera makes of one of 0..1 with a gain from `gainAt`, before the noise. The same as in the last pass, for the tests. */
export function filmedBrightness(value: number, most: number): number {
  const { gain: { from: [low, high] }, lights: { from, room } } = config;
  const raised = value * (1 + (most - 1) * ease((value - low) / (high - low)));
  return Math.min(raised, from) + room * (1 - Math.exp(-Math.max(raised - from, 0) / room));
}

/** Weights of the points `-reach..reach` for a Gaussian of this width, which add up to 1. */
export function lensWeights(width: number, reach: number): number[] {
  const all = Array.from({ length: 2 * reach + 1 }, (_, i) => Math.exp(-((i - reach) ** 2) / (2 * Math.max(width, 1e-3) ** 2)));
  const sum = all.reduce((total, weight) => total + weight, 0);
  return all.map((weight) => weight / sum);
}

const offsets = Array.from({ length: 2 * config.lens.reach + 1 }, (_, i) => i - config.lens.reach);

function quad(name: string, color: Node<'vec4'>): QuadMesh {
  const material = new NodeMaterial();
  material.name = name;
  material.fragmentNode = color;
  material.depthTest = false;
  material.depthWrite = false;
  return new QuadMesh(material);
}

export class Footage {
  isOn = false;
  hasEvening = true;
  /** Times the chosen strength. 0: no noise. */
  noise = 1;
  /** The same with the strength of the time of day. */
  readonly #noise = uniform(1);
  readonly #gain = uniform(1);
  /** Times the chosen softness. 0: a sharp picture. */
  readonly #softness = uniform(1);
  readonly #evening = uniform(0);
  /** 1 with the trial of a lighter rain in the evening. */
  readonly #lighter = uniform(0);
  readonly #warm = uniform(new Vector2(0, 1));
  readonly #frame = uniform(0, 'uint');
  readonly #size = uniform(new Vector2(1, 1));
  readonly #right = uniform(new Vector3());
  readonly #up = uniform(new Vector3());
  readonly #ahead = uniform(new Vector3());
  readonly #horizon = uniform(0);             // its slope
  readonly #renderer: WebGPURenderer;
  readonly #sky: Sky;
  /** Brightness and color after the tone mapping, then the same soft across: soft brightness, softer brightness, color. */
  readonly #developed = picture();
  readonly #across = picture();
  readonly #grain = noisePicture();
  readonly #grainAcross = noisePicture();
  readonly #develop: QuadMesh;
  readonly #blur: QuadMesh;
  readonly #output: RenderPipeline;
  #hasGrain = false;

  /** `scene`: the picture before the tone mapping. */
  constructor(renderer: WebGPURenderer, sky: Sky, scene: Texture) {
    this.#renderer = renderer;
    this.#sky = sky;
    this.#develop = quad('footage exposure', this.#developing(scene));
    this.#blur = quad('footage lens', this.#soft(this.#developed.texture, 'across'));
    this.#output = new RenderPipeline(renderer, this.#recorded());
    this.#output.outputColorTransform = false; // the first pass has done it
  }

  get softness(): number {
    return this.#softness.value;
  }

  set softness(times: number) {
    this.#softness.value = times;
  }

  /** Share of the light of flashes that this picture bears, see `flashes` in the config. All of it in the clean picture. */
  get flashes(): number {
    return this.isOn ? flashShare(this.#elevation) : 1;
  }

  /** Height of the sun, degrees. */
  get #elevation(): number {
    return this.#sky.sun.apparentElevation * 180 / Math.PI;
  }

  /** Whether the rain in the evening gets less of the exposure: a trial until the author has decided. */
  get hasLighterRain(): boolean {
    return this.#lighter.value === 1;
  }

  set hasLighterRain(isOn: boolean) {
    this.#lighter.value = isOn ? 1 : 0;
  }

  /** Draws the picture of the scene on the screen as the camera has filmed it. */
  render(camera: PerspectiveCamera): void {
    const renderer = this.#renderer;
    const { x: width, y: height } = renderer.getDrawingBufferSize(this.#size.value);
    for (const target of [this.#developed, this.#across]) target.setSize(width, height);
    this.#frame.value++;
    const elevation = this.#elevation;
    this.#evening.value = this.hasEvening ? eveningShare(elevation) : 0;
    this.#warm.value.set(...warmBetween(elevation));
    this.#noise.value = this.noise * noiseStrength(elevation);
    this.#gain.value = gainAt(elevation);
    const tangent = Math.tan(camera.fov * Math.PI / 360);
    camera.matrixWorld.extractBasis(this.#right.value, this.#up.value, this.#ahead.value);
    this.#right.value.multiplyScalar(tangent * camera.aspect);
    this.#up.value.multiplyScalar(tangent);
    this.#ahead.value.negate();
    this.#horizon.value = -Math.max(camera.position.y, 0) / land.radius;
    if (!this.#hasGrain) {
      this.#hasGrain = true;
      this.#drawGrain();
    }
    this.#draw(this.#develop, this.#developed);
    this.#draw(this.#blur, this.#across);
    this.#output.render();
  }

  #draw(mesh: QuadMesh, target: RenderTarget): void {
    const previous = this.#renderer.getRenderTarget();
    this.#renderer.setRenderTarget(target);
    mesh.render(this.#renderer);
    this.#renderer.setRenderTarget(previous);
  }

  /** The tone mapping of the game, then the exposure of the evening. */
  #developing(scene: Texture): Node<'vec4'> {
    return Fn(() => {
      const color = vec3((renderOutput(texture(scene, screenUV), this.#renderer.toneMapping, SRGBColorSpace) as Node<'vec4'>).rgb).toVar();
      const at = screenUV.mul(vec2(2, -2)).add(vec2(-1, 1));
      const direction = this.#right.mul(at.x).add(this.#up.mul(at.y)).add(this.#ahead).toVar();
      const flat = direction.xz.length().max(1e-4).toVar();
      const pixel = this.#up.length().mul(2).div(this.#size.y).div(flat);
      const share = overHorizon(direction.y.div(flat).sub(this.#horizon), pixel, this.#lighter).mul(this.#evening);
      return vec4(toParts(exposeForLights(color, share, this.#lighter, this.#warm)), 1);
    })();
  }

  /** One direction of the blur. x: brightness, y: the same for the halo, z and w: color. */
  #soft(from: Texture, way: 'across' | 'down'): Node<'vec4'> {
    const { brightness, color, halo } = config.lens;
    const isFirst = way === 'across';
    return Fn(() => {
      const at = screenUV.toVar();
      // The points are as far apart as in a picture with the usual rows, so that the lens is the same with more or fewer of them.
      const step = (isFirst ? vec2(1, 0) : vec2(0, 1)).mul(this.#size.y.div(config.lines)).div(this.#size).toVar();
      const sum = vec4(0).toVar();
      const weights = vec4(0).toVar();
      const widths = vec4(brightness, brightness * halo, color[way], color[way]).mul(this.#softness).max(1e-2).toVar();
      const narrow = widths.mul(widths).mul(-2).reciprocal().toVar();
      for (const offset of offsets) {
        const read = texture(from, at.add(step.mul(offset))).level(int(0)) as Node<'vec4'>;
        const weight = exp(narrow.mul(offset * offset)).toVar();
        sum.addAssign((isFirst ? read.xxyz : read).mul(weight));
        weights.addAssign(weight);
      }
      return sum.div(weights);
    })();
  }

  #recorded(): Node<'vec4'> {
    const { lens, gain, lights, pale, noise } = config;
    return Fn(() => {
      const soft = this.#soft(this.#across.texture, 'down').toVar();
      const sharp = soft.x.add(soft.x.sub(soft.y).mul(lens.sharpening)).toVar();
      sharp.mulAssign(mix(1, this.#gain, smoothstep(...gain.from, sharp)));
      const over = sharp.sub(lights.from).max(0).toVar();
      const bright = sharp.min(lights.from).add(exp(over.div(-lights.room)).oneMinus().mul(lights.room)).toVar();
      const color = soft.zw.mul(mix(1, pale.keeps, smoothstep(...pale.from, bright))).toVar();
      // Another place of the same noise in every frame, in whole points: a small step would look like a movement.
      const place = cellRandom(ivec2(this.#frame.toInt(), 0), uint(31)).xy.mul(noise.size).floor();
      const point = screenCoordinate.xy.mul(this.#size.y.reciprocal().mul(config.lines).min(1)).add(place).div(noise.size);
      const grain = vec4(texture(this.#grain.texture, point).level(int(0)) as Node<'vec4'>).mul(this.#noise).toVar();
      const [low, high] = noise.between;
      const strength = mix(noise.dark, noise.bright, bright.sub(low).div(high - low).saturate());
      const y = bright.add(grain.x.mul(strength));
      const result = toColor(y, color.x.add(grain.y.mul(noise.color)), color.y.sub(grain.y.mul(noise.color * 0.7)));
      // The blur has taken the dithering of the tone mapping with it, and without noise a smooth sky would show steps.
      return vec4(clamp(result.add(interleavedGradientNoise(screenCoordinate.xy).sub(0.5).div(255)), 0, 1), 1);
    })();
  }

  /** Draws the noise once: x for the brightness, y for the color, each with a standard deviation of 1. At its edges it goes on on the other side. */
  #drawGrain(): void {
    const { fine, long, colored, size } = config.noise;
    const reach = 8; // points, nearly 3 times the widest grain
    const weigh = (width: number) => {
      const weights = lensWeights(width, reach);
      const strength = Math.hypot(...weights); // what is left of the standard deviation
      return weights.map((weight) => weight / strength);
    };
    const across = [fine, long, colored].map((grain) => weigh(grain.across));
    const down = [fine, long, colored].map((grain) => weigh(grain.down));
    const first = Fn(() => {
      const cell = ivec2(screenCoordinate.xy.floor()).toVar();
      const sum = vec3(0).toVar();
      for (let i = -reach; i <= reach; i++) {
        const at = ivec2(cell.x.add(size + i).mod(size), cell.y).toVar();
        const [a, b] = [cellRandom(at, uint(29)).toVar(), cellRandom(at, uint(30)).toVar()];
        // G. E. P. Box and M. E. Muller (1958), Ann. Math. Statist. 29, 610.
        const normal = vec3(a.x, a.z, b.x).max(1e-7).log().mul(-2).sqrt().mul(vec3(a.y, b.y, b.z).mul(2 * Math.PI).cos());
        sum.addAssign(normal.mul(vec3(...across.map((weights) => weights[i + reach] ?? 0) as [number, number, number])));
      }
      return vec4(sum, 1);
    })();
    const second = Fn(() => {
      const sum = vec3(0).toVar();
      for (let i = -reach; i <= reach; i++) {
        const read = texture(this.#grainAcross.texture, screenCoordinate.xy.add(vec2(0, i)).div(size)).level(int(0)) as Node<'vec4'>;
        sum.addAssign(read.xyz.mul(vec3(...down.map((weights) => weights[i + reach] ?? 0) as [number, number, number])));
      }
      return vec4(sum.x.mul(fine.share).add(sum.y.mul(long.share)), sum.z, 0, 1);
    })();
    for (const [name, value, target] of [['footage noise across', first, this.#grainAcross], ['footage noise', second, this.#grain]] as const) {
      const mesh = quad(name, value);
      this.#draw(mesh, target);
      (mesh.material as NodeMaterial).dispose();
    }
  }
}

function picture(): RenderTarget {
  return new RenderTarget(1, 1, { type: HalfFloatType, minFilter: LinearFilter, magFilter: LinearFilter, depthBuffer: false });
}

function noisePicture(): RenderTarget {
  const { size } = config.noise;
  const target = new RenderTarget(size, size, { type: HalfFloatType, minFilter: LinearFilter, magFilter: LinearFilter, depthBuffer: false });
  target.texture.wrapS = RepeatWrapping;
  target.texture.wrapT = RepeatWrapping;
  return target;
}
