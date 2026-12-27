import {
  AlwaysDepth, BufferGeometry, CustomBlending, EqualDepth, Float32BufferAttribute, HalfFloatType, LinearFilter, Mesh, NodeMaterial, OneFactor,
  OneMinusSrcAlphaFactor, QuadMesh, RenderTarget, Vector2, Vector3,
} from 'three/webgpu';
import type { Node, PerspectiveCamera, WebGPURenderer } from 'three/webgpu';
import {
  Break, Fn, If, Loop, cameraProjectionMatrix, exp, float, fract, int, interleavedGradientNoise, mix, outputStruct, positionGeometry, property, screenUV, texture, uniform, uniformArray, uv, vec2, vec3, vec4,
} from 'three/tsl';
import type { Vec2 } from '../atmosphere/types';
import { anvilVeil, cloudDrawing as config, cloudOptics, lowSun } from '../config/cloud-drawing';
import { cirrusDrawing } from '../config/cirrus';
import type { CloudFrame } from '../storm/cloud';
import type { FunnelFrame } from '../storm/funnel';
import { overcast } from '../config/overcast';
import type { CurtainKind } from '../config/rain';
import type { StormMoment } from '../storm/moment';
import { CirrusNodes } from './cirrus-nodes';
import { CloudLight, passing, scatteredSun } from './cloud-light';
import { type CloudShapeNodes, createCloudNodes } from './cloud-nodes';
import { CumulusNodes } from './cumulus-nodes';
import type { LightningNodes } from './lightning';
import { RainNodes } from './rain-nodes';
import type { Ray } from './rain-nodes';
import { createFunnelNodes } from './funnel-nodes';
import type { VortexRay } from './funnel-nodes';
import { FunnelRays } from './funnel-rays';
import { reliefAt, sunThroughGaps, undersideLight } from './overcast';
import type { Sky } from './sky';
import type { StormNodes } from './storm-nodes';
import { byDay, onClearDay } from './by-day';
import { CalmFrames, CalmTiles } from './calm-tiles';

// Draws the cloud, docs/SPEC.md section 10, "Drawing the cloud". Each frame sends one ray for a square of pixels and builds the
// picture from the last frames. The result is one flat picture with a depth, which the scene draws over the ground.

type Float = Node<'float'>;
type Vector3Node = Node<'vec3'>;

const { PI } = Math;

/** Order in which the pixels of a square get their rays: neighbors in time are far apart in the square. */
export function squareOrder(scale: number): Vec2[] {
  if (scale === 1) return [[0, 0]];
  if (scale === 3) return [[0, 0], [2, 1], [1, 2], [2, 0], [0, 1], [1, 0], [2, 2], [0, 2], [1, 1]];
  const half = squareOrder(scale / 2);
  // Each time another quarter of the square.
  return half.flatMap(([x, y]) => ([[0, 0], [1, 1], [1, 0], [0, 1]] as const).map(([i, j]): Vec2 => [x + i * scale / 2, y + j * scale / 2]));
}

/** Side of the square of pixels that gets one ray in a frame, for a screen with this many pixels for each of the page. */
export const raySquare = (pixelRatio: number): number => pixelRatio < config.denseFrom ? config.scale.usual : config.scale.dense;

/** Pixels of the screen along the side of a point of the picture of the cloud, `cloudDrawing.soft`. */
export type Softness = typeof config.soft.choices[number];

/** Side of the square of points of the picture that gets one ray in a frame. */
const pointSquare = (softness: Softness, pixelRatio: number): number => softness === 1 ? raySquare(pixelRatio) : config.soft.rays[softness];

/** Phase function of L. Henyey and J. Greenstein (1941), 1/sr. `cosine` is 1 where the light goes straight on. */
export function henyeyGreenstein(cosine: Float, asymmetry: number): Float {
  const g = asymmetry;
  return cosine.mul(-2 * g).add(1 + g * g).pow(-1.5).mul((1 - g * g) / (4 * PI));
}

/** Where a camera is and how a point of the picture becomes a direction. All of it in the axes of a place. */
function createEye() {
  return { place: uniform(new Vector3()), forward: uniform(new Vector3()), right: uniform(new Vector3()), down: uniform(new Vector3()) };
}

/** The places toward the sun where the density is read, and the way that each stands for, m. */
const sunSpans = config.sunSteps.map((ahead, i, all) => {
  const middle = (j: number) => ((all[j] ?? 0) + (all[j + 1] ?? 0)) / 2;
  const from = i === 0 ? 0 : middle(i - 1);
  const to = i === all.length - 1 ? 2 * ahead - from : middle(i);
  return { ahead, to, length: to - from };
});

/** What else the rays meet. Without it the cloud is drawn alone, for tests. */
export interface CloudWeather {
  readonly storm: StormNodes;
  readonly lightning: LightningNodes;
}

/** Mean distance of what a ray has met, m. */
const meanAt = ({ through, seenAt }: { through: Float; seenAt: Float }): Float => seenAt.div(through.oneMinus().max(0.001));

/** What a ray has met: its light with the air before it, what passes, and the distance, m. Variables. */
interface RaySoFar { readonly result: Vector3Node; readonly through: Float; readonly distance: Float }

interface SmallBefore { readonly nearest: Float; readonly farthest: Float; readonly through: Float; readonly finish: () => void }

export class Cloud {
  /** Has to be in the scene. Draws the cloud and the shadow in the air over everything behind it. */
  readonly object: Mesh;
  readonly nodes = createCloudNodes();
  readonly light: CloudLight;
  /** The curtains of rain in the rays. */
  readonly rain: RainNodes | null;
  /** The small clouds around the storm. */
  readonly cumulus: CumulusNodes;
  /** The thin ice cloud high above. */
  readonly cirrus: CirrusNodes;
  readonly #lightning: LightningNodes | null;
  /** The funnel and the dust of the tornado, which the rays of the cloud meet too. */
  readonly funnel = createFunnelNodes(this.nodes);
  /** Height of the underside of the overcast layer over the ground, m. Without it, far above everything. */
  readonly layerBottom = uniform(1e6);
  readonly #sky: Sky;
  readonly #eye = createEye();
  readonly #before = createEye();       // the same in the previous frame
  readonly #offset = uniform(new Vector2());
  readonly #offsetBefore = uniform(new Vector2()); // in the previous frame
  readonly #turn = uniform(1);          // 1 or 2, another one in every frame. The rays keep it, which tells new ones from those of the previous frame
  readonly #frame = uniform(0);
  readonly #newOnly = uniform(1);       // 1 if the old picture must not be used
  readonly #screen = uniform(new Vector2(1, 1)); // pixels
  readonly #full = uniform(new Vector2(1, 1));   // points of the picture of the cloud, as many as pixels if it is not softer
  /** 0 if the picture is softer than the screen. Else a point at the horizon is partly sky and partly ground. */
  readonly #sharesHorizon = uniform(1);
  readonly #small = uniform(new Vector2(1, 1));
  readonly #clipFrom = uniform(0);      // the lowest depth that the projection gives
  /** Its depth tells the tiles that get new rays from those that wait. */
  readonly #rays = new RenderTarget(1, 1, { type: HalfFloatType, minFilter: LinearFilter, magFilter: LinearFilter, count: 2 });
  #pictures = [0, 1].map(() =>
    new RenderTarget(1, 1, { type: HalfFloatType, depthBuffer: false, minFilter: LinearFilter, magFilter: LinearFilter }));
  readonly #old = texture(this.#pictures[0]?.texture);
  readonly #shown = texture(this.#pictures[1]?.texture);
  readonly #funnelRays: FunnelRays;
  /** Whether calm tiles get rays only in every other frame. It can change at any time. */
  hasCalmTiles: boolean = config.calm.isOn;
  /** How soft the picture is. It can change at any time. */
  softness: Softness = config.soft.chosen;
  readonly #calm: CalmTiles;
  readonly #calmFrames = new CalmFrames();
  #isSavingRays = false;
  readonly #tracing: QuadMesh;
  /** For frames in which calm tiles get no rays: the depth where rays are due, the same rays only there, and a joining that knows the older rays. */
  readonly #withCalmTiles: { readonly due: QuadMesh; readonly tracing: QuadMesh; readonly joining: QuadMesh };
  #isWarm = false;
  /** The rays of an overcast day, made when there is one: those up to the layer, and those to the storm above it. */
  #tracingOvercast: { below: QuadMesh; above: QuadMesh } | null = null;
  readonly #above = new RenderTarget(1, 1, { type: HalfFloatType, depthBuffer: false });
  /** The storm above the overcast layer as it is seen through the gaps, and how much of it is drawn, 0..1. */
  readonly above = { picture: texture(this.#above.texture), share: uniform(0) };
  readonly #joining: QuadMesh;
  /** Pixels along the side of the square that has one ray in a frame. */
  readonly #scale = uniform(config.scale.usual);
  #order = squareOrder(config.scale.usual);
  readonly #size = new Vector2();
  #origin: Vec2 = [0, 0];
  #moment: StormMoment | null = null;
  #shape: CloudFrame | null = null;
  #vortex: FunnelFrame | null = null;
  #last: { time: number; run: StormMoment['run']; sun: number; camera: Vector3; pos: Vec2; origin: Vec2 } | null = null;
  #count = 0;

  constructor(sky: Sky, weather?: CloudWeather, curtain?: CurtainKind) {
    this.#sky = sky;
    this.light = new CloudLight(this.nodes, sky);
    this.cumulus = new CumulusNodes(sky, this.nodes, this.light);
    this.cirrus = new CirrusNodes(sky);
    this.#lightning = weather?.lightning ?? null;
    this.rain = weather ? new RainNodes(sky, this.nodes, this.light, weather.storm, weather.lightning, curtain) : null;
    const [color, depth] = this.#rays.textures;
    if (!color || !depth) throw new Error('The rays need two textures.');
    color.name = 'cloud';
    depth.name = 'cloudDepth';
    this.#funnelRays = new FunnelRays(this.funnel, sky, this.light, this.#lightning, this.#small, (pixel) => {
      const ray = this.#rayAt(pixel);
      return { ...ray, limit: (end) => this.rain?.limit(end, ray) };
    });
    this.#calm = new CalmTiles(depth, this.#small, (from, to) => this.#funnelRays.covers(from, to));
    this.#tracing = quad('cloud rays', this.#trace('open'));
    this.#joining = quad('cloud picture', this.#join(false));
    this.#withCalmTiles = {
      due: quad('tiles with rays', vec4(0)), tracing: quad('cloud rays, calm tiles', this.#trace('open')), joining: quad('cloud picture, calm tiles', this.#join(true)),
    };
    // Not a condition in the shader of the rays, which took 0.5 ms and more also for the rays that are followed.
    const here = this.#clipFrom.mul(-0.5); // the depth of a quad
    Object.assign(this.#withCalmTiles.due.material, {
      colorWrite: false, depthTest: true, depthWrite: true, depthFunc: AlwaysDepth,
      depthNode: this.#calm.hasRay(uv().mul(this.#small).floor()).select(here, here.add(0.25)),
    });
    Object.assign(this.#withCalmTiles.tracing.material, { depthTest: true, depthFunc: EqualDepth });
    this.object = this.#createObject();
    this.object.visible = false;
  }

  /** Shows this moment from the next frame on. `origin` as in `StormNodes.update`. */
  show(moment: StormMoment, origin: Vec2 = [0, 0]): void {
    this.#moment = moment;
    this.#origin = origin;
    this.#shape = this.nodes.update(moment.run.cloud, moment.state, origin);
    this.light.update(this.#shape);
    this.layerBottom.value = this.#sky.gray.value > 0 ? this.#shape.bottom + overcast.height.over[1] : 1e6;
    this.#sky.layerTop.value = this.layerBottom.value + overcast.top.height;
    this.rain?.update(moment);
    this.cumulus.update(moment);
    this.cirrus.update(moment);
    this.#vortex = this.funnel.update(moment, this.#shape);
    this.object.visible = true;
  }

  /** What is shown, for the CPU: with `cloudAt` it gives the density. null before the first `show`. */
  get shown(): { readonly moment: StormMoment; readonly frame: CloudFrame; readonly origin: Vec2 } | null {
    return this.#moment && this.#shape && { moment: this.#moment, frame: this.#shape, origin: this.#origin };
  }

  /** Whether calm tiles were left out in the last frame. */
  get isSavingRays(): boolean {
    return this.#isSavingRays;
  }

  /** The camera from the mesocyclone: east, north, up, m. */
  get eyePlace(): Vector3Node {
    return this.#eye.place;
  }

  /** Draws the picture of the cloud. Call it before the scene is drawn, when the camera has its place. */
  render(renderer: WebGPURenderer, camera: PerspectiveCamera): void {
    const moment = this.#moment;
    if (!moment) return;
    this.#resize(renderer);
    const [origin, { run, state }] = [this.#origin, moment];
    const last = this.#last;
    const sun = this.#sky.sun.apparentElevation + 10 * this.#sky.sun.azimuth;
    const isNewLight = !last || last.run !== run || last.sun !== sun || Math.abs(state.time - last.time) > config.jumpTime;
    const isNew = isNewLight || last.origin[0] !== origin[0] || last.origin[1] !== origin[1]
      || last.camera.distanceTo(camera.position) > config.jumpDistance;
    if (isNew) this.#count = 0;

    for (const name of ['place', 'forward', 'right', 'down'] as const) this.#before[name].value.copy(this.#eye[name].value);
    this.#look(camera, [state.pos[0] - origin[0], state.pos[1] - origin[1]]);
    this.#newOnly.value = isNew ? 1 : 0;
    this.#frame.value = this.#count % 64;
    const { x, y } = this.#eye.place.value;
    const isLit = this.#lightning !== null && this.#lightning.shown.length > 0;
    const isCalm = this.#calmFrames.isCalm({ count: this.#count, motion: this.#motion(), isLit, away: Math.hypot(x, y) })
      && this.hasCalmTiles && this.softness === 1 && this.#sky.gray.value === 0;
    this.#isSavingRays = isCalm;
    this.#offsetBefore.value.copy(this.#offset.value);
    // Every other time the order begins with its second one, so that a tile with rays in every other frame comes to all of an even number.
    const { length } = this.#order;
    const shift = this.hasCalmTiles && length % 2 === 0 ? Math.floor(this.#count / length) % 2 : 0;
    this.#offset.value.set(...this.#order[(this.#count + shift) % length] ?? [0, 0]);
    this.#turn.value = this.#count % 2 + 1;
    this.#count++;
    this.#last = { time: state.time, run, sun, camera: camera.position.clone(), pos: state.pos, origin };
    this.#clipFrom.value = !renderer.reversedDepthBuffer && !('isWebGPUBackend' in renderer.backend) ? -1 : 0;

    this.light.render(renderer, isNewLight);
    const target = renderer.getRenderTarget();
    const { place, forward, right, down } = this.#eye;
    this.#funnelRays.render(renderer, this.#vortex, { place: place.value, forward: forward.value, right: right.value, down: down.value }, this.#small.value);
    if (this.#sky.gray.value === 0 && !this.#isWarm) this.#warmUp(renderer);
    if (isCalm) this.#calm.render(renderer, this.#count, this.#small.value);
    renderer.setRenderTarget(this.#rays);
    if (this.#sky.gray.value > 0) {
      this.#tracingOvercast ??= { below: quad('overcast rays', this.#trace('below')), above: quad('rays above the overcast', this.#trace('above')) };
      this.#tracingOvercast.below.render(renderer);
      const [from, to] = overcast.top.seen;
      this.above.share.value = Math.min(Math.max((Math.hypot(place.value.x, place.value.y) - from) / (to - from), 0), 1);
      if (this.above.share.value > 0) this.#renderAbove(renderer, this.#tracingOvercast.above);
    } else if (isCalm) this.#traceDue(renderer);
    else this.#tracing.render(renderer);
    this.#pictures = this.#pictures.toReversed();
    const [shown, old] = this.#pictures;
    if (shown && old) {
      this.#old.value = old.texture;
      renderer.setRenderTarget(shown);
      (isCalm ? this.#withCalmTiles.joining : this.#joining).render(renderer);
      this.#shown.value = shown.texture;
    }
    renderer.setRenderTarget(target);
  }

  /**
   * What the cloud leaves of the light of a clear day on a level surface, 0..1, at an offset from the camera in the axes of
   * the scene, m; `shadow`, how much this is the shadow of the storm; and `low`, the light that comes in under it from the side, klx. Lightning adds its light to that of the sky, which can be more than 1 then.
   */
  shares(offset: Vector3Node): { sun: Float; sky: Float; low: Vector3Node; shadow: Float } {
    const shadow = float(0).toVar();
    const side = float(0).toVar();
    const bySmall = float(0).toVar(); // of the sunlight under the storm, what the small clouds take
    const both = Fn(() => {
      const place = this.#eye.place.add(vec3(offset.x, offset.z.negate(), offset.y)).toVar();
      const { sunThickness, sky, side: open } = this.light.sample(place);
      const left = mix(vec2(1), vec2(passing(sunThickness), sky), this.nodes.present).toVar();
      side.assign(open);
      const under = left.y.smoothstep(...lowSun.fieldShadow).oneMinus().toVar(); // how much the storm hides the upper sky
      shadow.assign(left.x.oneMinus().mul(under));
      const { toSun } = this.#sky;
      const sunward = vec3(toSun.x, toSun.z.negate(), toSun.y).toVar();
      If(this.#sky.gray.greaterThan(0), () => { left.x.mulAssign(sunThroughGaps(this.layerBottom, place.xy, sunward)); });
      const small = this.cumulus.sunOnGround(place, sunward).toVar();
      bySmall.assign(left.x.mul(small.oneMinus()).mul(under));
      left.x.mulAssign(small);
      const lightning = this.#lightning;
      if (lightning) {
        If(lightning.isLit, () => { left.y.addAssign(lightning.onGround(place).div(this.#sky.ambient(float(0)).above.g.max(1e-5))); });
      }
      return left;
    })().toVar();
    return { sun: both.x, sky: both.y, low: this.light.onField(side).mul(shadow).add(this.light.besideSmall(side).mul(bySmall)).mul(this.rain?.fromSide ?? 1), shadow };
  }

  /** Share of the light from a distance, m, that the funnel and the dust let through at this pixel. Has to be called inside `Fn`. */
  throughTornado(distance: Float): Float {
    const { through, seenAt } = this.#funnelRays.read(screenUV.mul(this.#small).floor());
    return seenAt.lessThan(distance.mul(through.oneMinus())).select(through, 1);
  }

  /** From the depth that the projection gives to the one that is written for a pixel. */
  toDepth(projected: Float): Float {
    const between = projected.toVar();
    return mix(between, between.mul(0.5).add(0.5), this.#clipFrom.negate()).clamp(0, 1);
  }

  /** Draws once with the shaders for calm tiles, so that they are ready before the first of these comes. The frame is drawn over it. */
  #warmUp(renderer: WebGPURenderer): void {
    this.#isWarm = true;
    this.#calm.render(renderer, 0, this.#small.value);
    renderer.setRenderTarget(this.#rays);
    this.#traceDue(renderer);
    const [shown, old] = this.#pictures;
    if (!shown || !old) return;
    this.#old.value = old.texture;
    renderer.setRenderTarget(shown);
    this.#withCalmTiles.joining.render(renderer);
  }

  /** Follows the rays of the tiles that have their turn. The others keep the last ones. */
  #traceDue(renderer: WebGPURenderer): void {
    const { autoClear } = renderer;
    renderer.autoClear = false;
    this.#withCalmTiles.due.render(renderer);
    this.#withCalmTiles.tracing.render(renderer);
    renderer.autoClear = autoClear;
  }

  /** Pixels by which things at the distance of calm tiles move over the picture since the last frame, at most. */
  #motion(): number {
    const [now, before] = [this.#eye, this.#before];
    const turned = Math.max(...(['forward', 'right', 'down'] as const).map((name) => now[name].value.distanceTo(before[name].value)));
    const moved = now.place.value.distanceTo(before.place.value) / config.calm.from;
    return (turned + moved) * this.#full.value.y / (2 * now.down.value.length());
  }

  /** This picture is not joined with the last ones, so its rays always go through the same points. */
  #renderAbove(renderer: WebGPURenderer, tracing: QuadMesh): void {
    const { x, y } = this.#offset.value;
    const { value: frame } = this.#frame;
    this.#offset.value.setScalar((this.#scale.value - 1) / 2);
    this.#frame.value = 0;
    renderer.setRenderTarget(this.#above);
    tracing.render(renderer);
    this.#offset.value.set(x, y);
    this.#frame.value = frame;
  }

  #resize(renderer: WebGPURenderer): void {
    const { x: width, y: height } = renderer.getDrawingBufferSize(this.#size);
    const scale = pointSquare(this.softness, renderer.getPixelRatio());
    const [across, down] = [Math.ceil(width / this.softness), Math.ceil(height / this.softness)];
    if (this.#screen.value.x === width && this.#screen.value.y === height && this.#full.value.x === across && this.#full.value.y === down && this.#scale.value === scale) return;
    this.#screen.value.set(width, height);
    this.#full.value.set(across, down);
    this.#sharesHorizon.value = this.softness === 1 ? 1 : 0;
    this.#scale.value = scale;
    this.#order = squareOrder(scale);
    this.#small.value.set(Math.ceil(across / scale), Math.ceil(down / scale));
    for (const target of [this.#rays, this.#above]) target.setSize(this.#small.value.x, this.#small.value.y);
    for (const picture of this.#pictures) picture.setSize(across, down);
    this.#last = null;
  }

  #look(camera: PerspectiveCamera, [east, north]: Vec2): void {
    camera.updateMatrixWorld();
    const { elements } = camera.matrixWorld;
    const { place, forward, right, down } = this.#eye;
    const { x, y, z } = camera.position;
    place.value.set(x - east, -z - north, y);
    const column = (i: number, out: Vector3) => out.fromArray(elements, 4 * i).set(out.x, -out.z, out.y);
    const [scaleX = 1, , , , , scaleY = 1] = camera.projectionMatrix.elements;
    column(0, right.value).divideScalar(scaleX);
    column(1, down.value).divideScalar(-scaleY);
    column(2, forward.value).negate();
  }

  /** Direction of a point of the picture, from 0 at the upper left to 1. Not a unit vector: its part along the view is 1. */
  #direction(point: Node<'vec2'>): Vector3Node {
    const { forward, right, down } = this.#eye;
    const across = point.mul(2).sub(1);
    return forward.add(right.mul(across.x)).add(down.mul(across.y));
  }

  /** The ray of a pixel of the small picture in this frame. Has to be called inside `Fn`. */
  #rayAt(pixel: Node<'vec2'>): VortexRay & Ray {
    const direction = this.#direction(pixel.mul(this.#scale).add(this.#offset).add(0.5).div(this.#full));
    return this.#rayTo(direction, interleavedGradientNoise(pixel.add(this.#frame.mul(5.588238))));
  }

  /** The ray in a direction, which need not be a unit vector. Has to be called inside `Fn`. */
  #rayTo(there: Vector3Node, chance: Float): VortexRay & Ray {
    const { asymmetry, second } = cloudOptics;
    const { toSun: sun } = this.#sky;
    const direction = there.normalize().toVar();
    const toSun = vec3(sun.x, sun.z.negate(), sun.y).toVar();
    const random = chance.toVar();
    const facing = direction.dot(toSun).toVar();
    const phases = vec2(henyeyGreenstein(facing, asymmetry), henyeyGreenstein(facing, asymmetry * second.asymmetry)).toVar();
    const spacing = this.#eye.down.length().mul(this.#scale.mul(2)).div(this.#full.y);
    // The end of the way: the ground, the overcast layer, or far away in the sky.
    const upward = byDay(float(2e5), this.layerBottom.add(overcast.body.thick / 2).sub(this.#eye.place.z).max(50).div(direction.z.max(1e-5)));
    const last = direction.z.lessThan(-1e-5).select(this.#eye.place.z.negate().div(direction.z.min(-1e-5)), upward).min(2e5).toVar();
    return { eye: this.#eye.place, direction, last, toSun, random, phases, spacing };
  }

  /** Follows a ray. The first color is the light of the cloud with the air before it, and what passes; the second has the distance, km, the share of the light that rain takes, how much the distance counts, and `#turn`. */
  #trace(kind: 'open' | 'below' | 'above') {
    const isOvercast = kind === 'below';
    const { nodes, light } = this;
    const sky = this.#sky;
    const { extinction, deepCosine } = cloudOptics;
    const depth = property('vec4', 'cloudRayDepth');
    const spans = uniformArray<'vec2'>(sunSpans.map(({ ahead, length }) => new Vector2(ahead, length)), 'vec2');
    const follow = () => {
      const pixel = uv().mul(this.#small).floor().toVar();
      const ray = this.#rayAt(pixel);
      const { eye, direction, last, toSun, random, phases } = ray;
      const inScene = vec3(direction.x, direction.z, direction.y.negate()).toVar();

      const way = direction.abs().max(1e-6).mul(direction.lessThan(0).select(vec3(-1), vec3(1))).toVar();
      const layerEnd = overcast.body.until[1];
      const lowest = isOvercast ? vec3(-layerEnd, -layerEnd, nodes.from.z) : kind === 'above' ? vec3(nodes.from.xy, this.layerBottom.add(overcast.top.height)) : nodes.from;
      const highest = isOvercast ? vec3(layerEnd, layerEnd, this.layerBottom.add(overcast.body.thick)) : nodes.to;
      const [a, b] = [lowest.sub(eye).div(way).toVar(), highest.sub(eye).div(way).toVar()];
      const [near, far] = [a.min(b).toVar(), a.max(b).toVar()];
      const start = near.x.max(near.y).max(near.z).max(0).toVar();
      const end = far.x.min(far.y).min(far.z).toVar();
      if (isOvercast) end.assign(end.min(last));

      // The funnel and the dust are below the cloud: before it for a ray that goes up, and behind it for one that goes down.
      const vortex = this.#funnelRays.read(pixel);
      const vortexFirst = direction.z.greaterThan(0).toVar();
      const gathered = vec3(0).toVar();
      const through = float(1).toVar();
      const seenAt = float(0).toVar();
      // A thin part, like the edge of the tail cloud, with another one far behind it.
      const edge = { gathered: vec3(0).toVar(), through: float(1).toVar(), seenAt: float(0).toVar() };
      const lastCloud = float(0).toVar(); // m, where the ray was in cloud
      // Behind it nothing is seen, but the near rim of the wall cloud may be before it.
      if (kind !== 'above') If(vortexFirst.and(vortex.through.lessThan(config.opaque)), () => { end.assign(end.min(meanAt(vortex))); });
      const t = start.add(random.mul(config.leastStep)).toVar();
      const normal = vec3(0).toVar();
      const source = vec3(0).toVar();
      // The vapor in the gaps, up to four parts, the farthest one first: how much there is, m of the densest, and this times the distance.
      const { vapor } = config;
      const isTowardSun = isOvercast ? float(0) : direction.dot(toSun).smoothstep(...config.towardSun.cosines).toVar();
      const veilSeen = eye.xy.length().smoothstep(...anvilVeil.seenFrom).toVar();
      const [amounts, places, lastVapor] = [vec4(0).toVar(), vec4(0).toVar(), float(0).toVar()];
      const rising = float(0).toVar(); // the slope of the lumps of the base toward the horizon
      const climb = direction.z.max(1e-4).toVar();
      // The thin ice around the anvil: its optical thickness so far, this times the distance, and its density and the distance at the last place.
      const ice = vec4(0, 0, 0, start).toVar();
      const [shortest, longest] = config.surfaceShare;
      const [back, lastStep, lastSurface] = [float(0).toVar(), float(0).toVar(), float(1e6).toVar()];
      const tired = float(0).toVar(); // steps after which the shortest one grows
      const ofDistance = mix(float(shortest), longest, fract(this.#frame.mul(0.618034))).toVar();
      if (kind !== 'above') this.rain?.limit(end, ray);

      Loop({ start: int(0), end: int(config.steps), type: 'int', condition: '<' }, ({ i: taken }) => {
        If(t.greaterThan(end), () => { Break(); });
        const place = eye.add(direction.mul(t)).toVar();
        const shape = nodes.shapeAt(place, climb, isOvercast ? undefined : float(anvilVeil.reach[1] * anvilVeil.parts[1]), true); // the veil needs the most
        if (isOvercast) this.#joinLayer(place, shape, climb);
        If(taken.greaterThanEqual(config.farPatience), () => {
          tired.addAssign(taken.greaterThanEqual(config.patience).select(float(1), t.smoothstep(...config.farFrom).mul(shape.spread.oneMinus())));
        });
        if (kind === 'open') {
          // It changes slowly from step to step, so it takes none of its own. Behind the cloud it is not seen.
          If(shape.distance.lessThan(anvilVeil.reach[1] * anvilVeil.parts[1]).and(shape.spread.greaterThan(0)).and(veilSeen.greaterThan(0)), () => {
            const here = nodes.veilAt(place, shape.distance).mul(shape.spread).mul(veilSeen).toVar();
            const amount = here.add(ice.z).mul(0.5).mul(t.sub(ice.w)).mul(through).toVar();
            ice.assign(vec4(ice.x.add(amount), ice.y.add(amount.mul(t)), here, t));
          }).Else(() => { ice.z.assign(0); ice.w.assign(t); });
        }
        const late = tired.div(config.haste);
        const least = t.mul(config.stepAngle).max(config.leastStep).mul(late.mul(late).add(1)).toVar();
        // A ray along a surface hardly comes nearer to it, so its steps may be longer than the distance. By how much, from the last step. Not close to the
        // surface: that would jump over the thin edge of the anvil.
        const alongside = isOvercast ? shape.clear
          : shape.clear.div(lastSurface.sub(shape.clear).div(lastStep.max(1)).mul(2).clamp(1 / config.alongside.longer, 1)
            .max(float(config.alongside.from).step(t)).max(float(0).step(lastStep))); // not near the eye, and not after a step back
        const step = alongside.max(least).toVar();
        If(shape.clear.lessThan(least), () => {
          rising.assign(0);
          const outline = isTowardSun.mul(t.smoothstep(...config.towardSun.from)).toVar();
          if (!isOvercast) shape.lumps.mulAssign(mix(float(1), config.towardSun.lumps, outline));
          const surface = nodes.surfaceAt(place, shape, { reach: t, rising });
          // Steps of the same length would show their ends as lines on the relief of the base.
          step.assign(surface.mul(ofDistance).max(least));
          If(surface.mul(ofDistance).lessThan(least).and(t.lessThan(config.uneven)), () => { step.mulAssign(random.mul(0.7).add(0.6)); });
          const isTooDeep = t.greaterThan(config.goBack.from).and(through.equal(1)).and(back.lessThan(config.goBack.times)).and(taken.greaterThan(int(0)))
            .and(surface.lessThan(shape.edge.negate())).toVar();
          if (!isOvercast) shape.edge.assign(shape.edge.max(t.mul(config.softest).mul(mix(float(1), config.towardSun.edge, outline))));
          const density = nodes.densityFrom(surface, shape).toVar();
          if (!isOvercast) If(isTooDeep, () => {
            density.assign(0);
            // Where the straight line through this depth and that of the last place comes out of the cloud. Then the steps are shorter again.
            step.assign(surface.mul(lastStep).div(lastSurface.sub(surface)).clamp(lastStep.abs().mul(-0.95), least.mul(-0.1)));
            back.addAssign(1);
            tired.mulAssign(config.goBack.rested);
          });
          lastSurface.assign(surface);
          if (isOvercast) density.mulAssign(place.xy.length().smoothstep(...overcast.body.until).oneMinus());
          if (kind === 'open') {
          const over = place.z.sub(nodes.bottom).toVar();
          If(surface.greaterThan(0).and(surface.lessThan(vapor.reach)).and(over.greaterThan(vapor.from[0])).and(over.lessThan(vapor.to[1])).and(place.xy.length().lessThan(vapor.around[1])), () => {
            const isNext = amounts.x.greaterThan(vapor.part).or(amounts.x.greaterThan(0).and(t.sub(lastVapor).greaterThan(vapor.gap)));
            If(isNext.and(amounts.w.equal(0)), () => {
              amounts.assign(vec4(0, amounts.xyz));
              places.assign(vec4(0, places.xyz));
            });
            const amount = surface.div(vapor.reach).oneMinus().mul(over.smoothstep(...vapor.from)).mul(over.smoothstep(...vapor.to).oneMinus())
              .mul(place.xy.length().smoothstep(...vapor.around).oneMinus()).mul(step).toVar();
            amounts.x.addAssign(amount);
            places.x.addAssign(amount.mul(t));
            lastVapor.assign(t);
          });
          }
          If(density.greaterThan(1e-3), () => {
            // Two crests of the low cloud, one behind the other, are one edge. Else the second one and the tower behind it had one mean distance, too near:
            // the rain before the tower was missing, a thin light strip over the crest.
            const isSameEdge = edge.through.equal(1).or(meanAt({ through, seenAt }).sub(meanAt(edge)).lessThan(config.sameEdge));
            If(through.lessThan(0.999).and(isSameEdge).and(t.sub(lastCloud).greaterThan(config.apart)), () => {
              edge.gathered.addAssign(gathered.mul(edge.through));
              edge.seenAt.addAssign(seenAt.mul(edge.through));
              edge.through.mulAssign(through);
              gathered.assign(vec3(0));
              through.assign(1);
              seenAt.assign(0);
              normal.assign(vec3(0));
            });
            lastCloud.assign(t);
            const loss = density.mul(extinction).toVar();
            // Not much farther than the surface is behind the place: a long step would jump over a thin rim, and the first place in it, with
            // next to no cloud, would stand for all of it. That was a pale strip with a sharp border around the anvil.
            const longestStep = surface.mul(-config.deeper).clamp(least, least.mul(6));
            step.assign(float(config.depthPerStep).div(loss).clamp(least, longestStep).mul(random.mul(0.5).add(0.75)));
            // Behind most of the cloud that a ray sees its light may be that of the last place.
            If(through.greaterThan(config.lastLight), () => {
              const under = place.z.sub(nodes.bottom).div(config.horizonDepth).smoothstep(0, 1).oneMinus().toVar();
              // The large shape says where the outside is. Once for a ray is enough. It is read before the place, under the base as far as the
              // lumps reach and elsewhere as far as the place is inside the shape: in a hollow deep in it another side may be the nearest, and the
              // light would change in patches.
              If(normal.dot(normal).equal(0), () => {
                const before = place.sub(direction.mul(shape.lumps.mul(under).max(shape.distance.mul(-config.hollows.before).min(shape.lumps)))).toVar();
                Loop({ start: int(0), end: int(4), type: 'int', condition: '<' }, ({ i }) => {
                  const axis = vec3(i.equal(0).select(float(1), 0), i.equal(1).select(float(1), 0), i.equal(2).select(float(1), 0)).toVar();
                  const { distance } = nodes.shapeAt(before.add(axis.mul(300)).toVar()); // m
                  normal.addAssign(i.equal(3).select(vec3(-1), axis).mul(distance));
                });
                normal.addAssign(1e-3);
                normal.divAssign(normal.length());
              });

              if (isOvercast) {
                const around = light.sample(place.add(normal.mul(CloudLight.cellAt(place).mul(0.6))).toVar());
                const hangs = shape.distance.sub(surface).div(shape.lumps.max(1)).toVar();
                const crease = hangs.mul(config.creaseContrast).add(0.5).clamp(0, 1);
                const own = place.xy.length().smoothstep(...overcast.body.until).oneMinus();
                const open = mix(float(1), mix(float(overcast.creases), 1.25, crease), own).toVar();
                const relief = reliefAt(place.xy, t);
                const strip = light.fromHorizon(normal.xy.dot(nodes.toOpen), rising.mul(shape.lumps).negate(), under.mul(around.side), float(0))
                  .mul(place.xy.length().smoothstep(4000, 13_000).oneMinus());
                source.assign(undersideLight(sky, this, place.xy, around.sky, relief, direction.z).add(strip.div(PI)).mul(open));
                if (this.#lightning) source.addAssign(this.#lightning.inCloud(place).mul(open));
                return;
              }
              // The values of the grid next to the surface are a mixture of inside and outside, so they are read further out. The grid does not know the
              // hollows between the lumps, so in a deep one its values are those inside the cloud, and `crevice` would darken it once more.
              const { from: deepFrom, outward: outOfHollow } = config.hollows;
              const outward = normal.mul(CloudLight.cellAt(place).mul(0.6).add(shape.distance.negate().sub(deepFrom).max(0).mul(outOfHollow))).toVar();
              // The folds on the rear of the storm are longer than the lumps elsewhere, and so are their shadows when the sun is low.
              const folds = shape.pouches.negate().max(0).toVar();
              const farther = folds.mul(config.folds.farther).add(1).toVar();
              const beyond = farther.mul(sunSpans.at(-1)?.to ?? 0);
              const thickness = light.sampleInside(place.add(toSun.mul(beyond)).add(outward).toVar()).sunThickness;
              const slope = float(0).toVar();
              // Deep in the shadow the lumps on the way to the sun change next to nothing: there the surface is taken as a plane.
              const isShaded = thickness.greaterThan(mix(...config.deepShadow, under)).toVar();
              If(isShaded, () => {
                const outside = normal.dot(toSun).toVar();
                for (const { ahead, length } of sunSpans) thickness.addAssign(nodes.densityFrom(surface.add(outside.mul(farther).mul(ahead)), shape).mul(farther).mul(length * extinction));
              }).Else(() => {
                // A loop and not the same code three times, which makes every ray slower.
                Loop({ start: int(0), end: int(sunSpans.length), type: 'int', condition: '<' }, ({ i }) => {
                  const span = spans.element(i).mul(farther).toVar(); // its place and its length
                  const there = place.add(toSun.mul(span.x)).toVar();
                  const shapeThere = nodes.shapeAt(there);
                  const surfaceThere = nodes.surfaceAt(there, shapeThere, { isRough: true }).toVar();
                  thickness.addAssign(nodes.densityFrom(surfaceThere, shapeThere).mul(span.y.mul(extinction)));
                  If(i.equal(config.slopeStep), () => { slope.assign(surfaceThere.sub(surface).div(span.x.mul(1.3)).clamp(0, 1)); });
                });
              });
              const around = light.sampleInside(place.add(outward).toVar());

              // Light that comes from everywhere, also from inside the cloud, reaches the creases of the surface less.
              const hangs = shape.distance.sub(surface).div(shape.lumps.max(1)).toVar(); // out of the large shape, -1..1
              const crease = hangs.mul(config.creaseContrast).add(0.5).clamp(0, 1);
              const { thickness: lowAir, height: lowHeight, sun: [allBelow, noneAbove], thinner } = config.lowAir;
              const overBase = place.z.sub(nodes.bottom);
              const kept = overBase.smoothstep(...thinner.from).mul(overBase.smoothstep(...thinner.to).oneMinus()).mul(thinner.share).oneMinus();
              const isLow = toSun.z.smoothstep(Math.sin(allBelow * Math.PI / 180), Math.sin(noneAbove * Math.PI / 180)).oneMinus();
              const arrives = exp(exp(overBase.max(0).div(-lowHeight)).mul(kept).mul(-lowAir).mul(isLow).div(toSun.z.max(0.05))).toVar();
              const open = mix(mix(float(config.crevice), config.folds.crevice, folds), 1, crease).toVar();
              open.assign(mix(open, config.lowEven, arrives.oneMinus().mul(under.oneMinus())));
              // Light that went through a fold came in over the slope that the fold is on. The low sun hardly lights that one, so the shadow is dark, too.
              const facing = normal.dot(toSun).toVar();
              const cameIn = mix(float(deepCosine), facing.clamp(0, deepCosine).mul(config.folds.passed), facing.smoothstep(...config.folds.facing).mul(folds));
              const cosine = mix(open.mul(cameIn), slope, exp(thickness.div(-10)));
              const { distance: rimsFrom, spread: anvilFrom, toSun: sunFrom, eye: eyeWithin, share: rimShare } = config.farRims;
              const farRim = t.smoothstep(...rimsFrom).mul(shape.spread.smoothstep(...anvilFrom).max(under)).mul(direction.dot(toSun).smoothstep(...sunFrom))
                .mul(eye.xy.length().smoothstep(...eyeWithin).oneMinus());
              const scattered = scatteredSun(phases.mul(mix(float(1), rimShare, farRim)), thickness, cosine);
              const { above, below } = sky.ambient(place.z);
              const everywhere = light.shade(above.mul(around.sky).add(below.mul(around.ground)), around.sky.max(place.z.smoothstep(...lowSun.shadeTop))).toVar();
              // It comes in nearly level: what hangs down is in it and throws its shadow into the hollow behind.
              const { lips: { hollow, lip, from: hangsFrom }, groovesSeen } = lowSun;
              const seen = direction.z.smoothstep(...groovesSeen);
              const lips = mix(float(1), mix(float(hollow), lip, hangs.smoothstep(...hangsFrom)), mix(float(lowSun.lipsBetween), 1, nodes.reliefAt(place, seen)));
              const low = under.mul(around.side).mul(lips).toVar();
              If(low.greaterThan(0.01), () => {
                // Not on the walls above the base: a young tower in the shadow of the anvil would shine like a lamp.
                const isBelow = nodes.bottom.sub(place.z).div(lowSun.wallEdge);
                const sunny = isBelow.max(normal.z.negate().div(lowSun.facesDown)).clamp(0, 1);
                everywhere.addAssign(light.fromHorizon(normal.xy.dot(nodes.toOpen), rising.mul(shape.lumps).negate(), low, sunny));
              });
              source.assign(sky.sunlight(place.z).mul(scattered.mul(light.direct(under)).mul(arrives)).add(everywhere.mul(open).div(PI)));
              if (this.#lightning) source.addAssign(this.#lightning.inCloud(place).mul(open));
            });

            const passed = exp(loss.mul(step).negate()).toVar();
            const weight = through.mul(passed.oneMinus()).toVar();
            gathered.addAssign(source.mul(weight));
            seenAt.addAssign(t.add(step.mul(0.5)).mul(weight));
            through.mulAssign(passed);
            If(through.mul(edge.through).lessThan(config.opaque), () => { Break(); });
          });
        }).Else(() => { lastSurface.assign(shape.clear); });
        t.addAssign(step);
        lastStep.assign(step);
      });
      If(through.mul(edge.through).lessThan(config.opaque), () => {
        gathered.divAssign(through.oneMinus());
        seenAt.divAssign(through.oneMinus());
        through.assign(0);
      });

      if (kind === 'above') {
        gathered.assign(gathered.mul(edge.through).add(edge.gathered));
        seenAt.assign(seenAt.mul(edge.through).add(edge.seenAt));
        through.mulAssign(edge.through);
        const hides = through.oneMinus().toVar();
        const air = sky.hazeAlong(inScene, seenAt.div(hides.max(0.001)));
        const result = gathered.mul(air.transmittance).add(air.light.mul(hides)).toVar();
        const distance = hides.greaterThan(0.001).select(seenAt.div(hides.max(0.001)), last).toVar();
        this.#addSmall({ result, through, distance, hidden: hides }, ray, inScene, float(2e5)).finish();
        this.#addIce({ result, through, distance }, ray, inScene, () => vec3(0));
        return vec4(result, through);
      }

      if (kind === 'open') If(ice.x.greaterThan(1e-3), () => {
        const at = ice.y.div(ice.x).toVar();
        const place = eye.add(direction.mul(at)).toVar();
        const around = light.sampleInside(place);
        const { above, below } = sky.ambient(place.z);
        const everywhere = light.shade(above.mul(around.sky).add(below.mul(around.ground)), around.sky.max(place.z.smoothstep(...lowSun.shadeTop)));
        const lit = sky.sunlight(place.z).mul(scatteredSun(phases.mul(anvilVeil.toSun), around.sunThickness, float(anvilVeil.cosine))).add(everywhere.div(PI));
        const passed = exp(ice.x.negate()).toVar();
        // The part before the cloud and the part beside it are one.
        gathered.assign(gathered.mul(passed).add(lit.mul(passed.oneMinus())));
        seenAt.assign(seenAt.mul(passed).add(at.mul(passed.oneMinus())));
        through.mulAssign(passed);
      });

      // The vapor only covers the sky that is still seen, so for most rays it is not needed. What it lets through, its light and its distance:
      const [veil, veilLight, veilAt] = [float(1).toVar(), vec3(0).toVar(), float(0).toVar()];
      if (kind === 'open') If(through.greaterThan(0).and(amounts.x.greaterThan(0)), () => {
        Loop({ start: int(0), end: int(4), type: 'int', condition: '<' }, () => {
          If(amounts.x.equal(0), () => { Break(); });
          const at = places.x.div(amounts.x).toVar();
          const place = eye.add(direction.mul(at)).toVar();
          const around = light.sampleInside(place);
          const share = around.sky.smoothstep(...vapor.sky).oneMinus().toVar();
          // Not at an outer edge, where there is no cloud on one side: there it would be a pale strip along the tower.
          If(share.greaterThan(0.01), () => {
            const farther = float(-1e5).toVar();
            Loop({ start: int(0), end: int(2), type: 'int', condition: '<' }, ({ i }) => {
              const beside = vec3(direction.y, direction.x.negate(), 0).normalize().mul(i.equal(0).select(float(vapor.beside), -vapor.beside));
              farther.assign(farther.max(nodes.shapeAt(place.add(beside).toVar()).distance));
            });
            share.mulAssign(farther.smoothstep(...vapor.open).oneMinus());
            const passed = exp(amounts.x.mul(share).mul(-vapor.extinction)).toVar();
            const { above, below } = sky.ambient(place.z);
            // Lit like the cloud next to it.
            const everywhere = light.shade(above.mul(around.sky).add(below.mul(around.ground)), around.sky.max(place.z.smoothstep(...lowSun.shadeTop)));
            const under = place.z.sub(nodes.bottom).div(config.horizonDepth).smoothstep(0, 1).oneMinus();
            const sunlit = sky.sunlight(place.z).mul(scatteredSun(phases, around.sunThickness, float(1))).mul(light.direct(under));
            veilLight.assign(veilLight.mul(passed).add(sunlit.add(everywhere.div(PI)).mul(passed.oneMinus())));
            veilAt.assign(veilAt.mul(passed).add(at.mul(passed.oneMinus())));
            veil.mulAssign(passed);
          });
          amounts.assign(vec4(amounts.yzw, 0));
          places.assign(vec4(places.yzw, 0));
        });
      });

      // The nearer one of the tornado and the cloud covers the other, and the rain is before, between and behind them.
      // It has two places for them, so the edge shares that of the nearer one: the tornado or the far part. Without a tornado it has its own,
      // or the rain behind the edge would not hide the far part.
      const first = { gathered: vec3(vortex.gathered).toVar(), through: float(vortex.through).toVar(), seenAt: float(vortex.seenAt).toVar() };
      const isFirst = vortexFirst.toVar();
      If(edge.through.lessThan(1), () => {
        const edgeAt = meanAt(edge).toVar();
        const isCloser = vortexFirst.and(edgeAt.sub(meanAt(vortex)).abs().lessThan(meanAt({ through, seenAt }).sub(edgeAt)));
        If(isCloser.or(vortex.through.greaterThanEqual(0.999)), () => {
          first.gathered.addAssign(edge.gathered.mul(vortex.through));
          first.seenAt.addAssign(edge.seenAt.mul(vortex.through));
          first.through.mulAssign(edge.through);
          isFirst.assign(true);
        }).Else(() => {
          gathered.assign(gathered.mul(edge.through).add(edge.gathered));
          seenAt.assign(seenAt.mul(edge.through).add(edge.seenAt));
          through.mulAssign(edge.through);
        });
      });
      const rain = this.rain?.between({ gathered, through, seenAt }, first, isFirst, ray, phases, toSun);
      // The near rim of the wall cloud hides the top of the funnel, also from a ray that goes up.
      const covered = meanAt(vortex).sub(meanAt({ through, seenAt })).smoothstep(...config.beforeVortex).toVar();
      const cloudShare = isFirst.select(mix(first.through, 1, covered), 1).mul(rain?.beforeCloud ?? 1).toVar();
      const firstShare = isFirst.select(covered.mul(through.oneMinus()).oneMinus(), through).mul(rain?.beforeVortex ?? 1).toVar();
      gathered.assign(gathered.mul(cloudShare).add(first.gathered.mul(firstShare)).add(rain?.light ?? 0));
      seenAt.assign(seenAt.mul(cloudShare).add(first.seenAt.mul(firstShare)).add(rain?.seen ?? 0));
      through.mulAssign(first.through.mul(rain?.passed ?? 1));
      if (rain && this.rain) {
        // The veil of the rain is there for the sky behind the storm. The ground has all of the rain before it, or the field would be sharp as
        // far as a horizon in the rain. What is missing is drawn behind everything else, so the tornado keeps its contrast.
        const { passed, light: rainLight, seen: rainSeen } = rain;
        const rest = this.rain.beforeGround(passed);
        If(direction.z.lessThan(0).and(passed.lessThan(0.999)), () => {
          const more = rest.oneMinus().div(passed.oneMinus()).mul(through);
          gathered.addAssign(rainLight.mul(more));
          seenAt.addAssign(rainSeen.mul(more));
          through.mulAssign(rest);
        });
      }
      // Before another cloud the vapor would be a flat piece with a sharp border.
      gathered.addAssign(veilLight.mul(through));
      seenAt.addAssign(veilAt.mul(through));
      through.mulAssign(veil);
      const hidden = through.oneMinus().toVar();
      const distance = hidden.greaterThan(0.001).select(seenAt.div(hidden.max(0.001)), last).toVar();
      // Where the thin ice begins the distance goes over from that of the sky, or the light of the air would change there in a line.
      if (kind === 'open') If(ice.x.greaterThan(0), () => { distance.assign(mix(last, distance, hidden.smoothstep(0, 0.4))); });
      const air = sky.hazeAlong(inScene, distance);
      const result = gathered.mul(air.transmittance).add(air.light.mul(hidden)).toVar();

      const small = isOvercast ? null : this.#addSmall({ result, through, distance, hidden }, ray, inScene, last);

      // The air in the shadow of the cloud sends less light. This takes it away from the air before the cloud, and from the air
      // behind it as far as the cloud lets one see, also where the ground and the sky are drawn with clear air.
      const directShare = sky.directShare(direction.dot(toSun));
      const missing = vec3(0).toVar(); // of the light of the air as far as `reach`, with nothing before it
      const dimmed = (from: Float, to: Float, steps: number, seen: (at: Float) => Float) => {
        const before = sky.hazeAlong(inScene, from).light.toVar();
        Loop({ start: int(0), end: int(steps), type: 'int', condition: '<' }, ({ i }) => {
          const [p, q] = [float(i).div(steps), float(i).add(1).div(steps)];
          const middle = mix(from, to, mix(p.mul(p), q.mul(q), random)).toVar();
          const place = eye.add(direction.mul(middle)).toVar();
          const { sunThickness, sky: open } = light.sample(place);
          const { share: lit, below, far: away } = config.airLit;
          const fromBelow = place.z.smoothstep(...below).oneMinus().mul(middle.smoothstep(...away)).mul(lit);
          const share = mix(mix(fromBelow, 1, open), passing(sunThickness).mul(this.funnel.sunPast(place, toSun)).mul(mix(mix(float(config.underAnvil.shares[0]), config.underAnvil.shares[1], middle.smoothstep(...config.underAnvil.far)), 1, open.smoothstep(...config.underAnvil.open))), directShare(place.z));
          const until = sky.hazeAlong(inScene, mix(from, to, q.mul(q))).light.toVar();
          const lost = until.sub(before).mul(share.oneMinus()).toVar();
          result.subAssign(lost.mul(seen(middle)));
          missing.addAssign(lost);
          before.assign(until);
        });
      };
      const reach = last.min(config.hazeReach).toVar();
      // The first part ends at what is nearest, also at a small cloud. Otherwise the border of the storm would be seen through that cloud.
      const nearest = (small?.nearest ?? distance).min(reach).toVar();
      dimmed(float(0), nearest, config.hazeSteps, () => float(1));
      const left = small?.through ?? through;
      If(left.greaterThan(0).and(nearest.lessThan(reach.mul(0.99))), () => {
        dimmed(nearest, reach, config.hazeSteps, (at) => at.lessThan(small?.farthest ?? distance).select(left, through));
      });
      small?.finish();
      // The cirrus is one thin layer, before the other clouds or behind them. Most rays that meet it see nothing else.
      const counts = float(1).toVar();
      if (!isOvercast) counts.assign(this.#addIce({ result, through, distance }, ray, inScene, (at) => missing.mul(at.div(reach).min(1))));
      depth.assign(vec4(distance.div(1000), rain ? rain.passed.oneMinus() : 0, counts, this.#turn));
      return vec4(result, through);
    };
    const followed = Fn(follow)();
    const color = kind === 'open' ? onClearDay(followed) : followed;
    return kind === 'above' ? color : outputStruct(color, depth);
  }

  /**
   * Adds the small clouds to a ray. They are before the storm or behind it, never both: near it there are none. `distance` stays that of the
   * storm until `finish`. `nearest` and `farthest`: distances of the first and the last thing that the ray meets, m. `through`: what passes the
   * first one. It is read before the small cloud is added, or the air between the storm and a small cloud behind it would not be dimmed.
   */
  #addSmall({ result, through, distance, hidden }: RaySoFar & { readonly hidden: Float }, ray: VortexRay & Ray, inScene: Vector3Node, last: Float): SmallBefore {
    const small = this.cumulus.along(ray, through.greaterThan(0).select(last, distance));
    const smallHidden = small.through.oneMinus().toVar();
    const isBefore = hidden.lessThan(1e-3).or(small.distance.lessThan(distance)).toVar();
    const first = isBefore.select(small.through, through).toVar();
    const parts = vec2(1, 0).toVar(); // of the storm and of the small clouds, in what the ray has met
    If(smallHidden.greaterThan(1e-3), () => {
      const airBefore = this.#sky.hazeAlong(inScene, small.distance);
      const added = small.light.mul(airBefore.transmittance).add(airBefore.light.mul(smallHidden)).toVar();
      const [stormShare, smallShare] = [isBefore.select(small.through, 1).toVar(), isBefore.select(float(1), through).toVar()];
      result.assign(result.mul(stormShare).add(added.mul(smallShare)));
      parts.assign(vec2(hidden.mul(stormShare), smallHidden.mul(smallShare)));
      through.mulAssign(small.through);
    });
    return {
      nearest: isBefore.and(smallHidden.greaterThan(1e-3)).select(small.distance, distance),
      farthest: smallHidden.greaterThan(1e-3).select(distance.max(small.distance), distance),
      through: first,
      finish: () => {
        If(parts.y.greaterThan(0), () => { distance.assign(distance.mul(parts.x).add(small.distance.mul(parts.y)).div(parts.x.add(parts.y).max(1e-4))); });
      },
    };
  }

  /** Adds the cirrus to a ray. `missing`: light that the air as far as a distance does not send. Returns how much the distance of the ray counts. */
  #addIce({ result, through, distance }: RaySoFar, ray: VortexRay & Ray, inScene: Vector3Node, missing: (at: Float) => Vector3Node): Float {
    const counts = float(1).toVar();
    const ice = this.cirrus.along(ray);
    const iceHidden = ice.through.oneMinus().toVar();
    // How much the distance of this ray counts among its neighbors. The veil is thin and far away: beside a nearer cloud it would pull
    // the distance of the edge away, and the edge would leave a trail when the camera moves.
    If(iceHidden.greaterThan(1e-4), () => {
      const airBefore = this.#sky.hazeAlong(inScene, ice.distance);
      const others = through.oneMinus().toVar();
      const isBefore = ice.distance.lessThan(distance).toVar();
      // The air before the ice is in the same shadow. Without this the ice would bring back its whole light, and only the air below the ice,
      // at the horizon, would stay dark. Behind the other clouds nothing of `result` is hidden by the ice, so nothing comes back.
      const shaded = isBefore.select(missing(ice.distance), vec3(0));
      const added = ice.light.mul(airBefore.transmittance).add(airBefore.light.sub(shaded).max(0).mul(iceHidden)).toVar();
      const [othersShare, iceShare] = [isBefore.select(ice.through, 1).toVar(), isBefore.select(float(1), through).toVar()];
      result.assign(result.mul(othersShare).add(added.mul(iceShare)));
      const [ofOthers, ofIce] = [others.mul(othersShare).toVar(), iceHidden.mul(iceShare).toVar()];
      const [all, weight] = [ofOthers.add(ofIce).max(1e-5), ofOthers.add(ofIce.mul(cirrusDrawing.distanceShare)).max(1e-5).toVar()];
      distance.assign(distance.mul(ofOthers).add(ice.distance.mul(ofIce).mul(cirrusDrawing.distanceShare)).div(weight));
      counts.assign(weight.div(all));
      through.mulAssign(ice.through);
    });
    return counts;
  }

  /** Makes the storm and the layer over it one cloud: the base of the storm hangs down out of it. */
  #joinLayer(place: Vector3Node, shape: CloudShapeNodes, climb: Float): void {
    const { height: { over: [near, far], from }, merge, body } = overcast;
    const underside = this.nodes.bottom.add(mix(float(near), far, place.xy.length().smoothstep(...from)));
    const layer = underside.sub(place.z).toVar();
    const share = shape.distance.sub(layer).div(merge).add(0.5).smoothstep(0, 1).toVar(); // of the layer
    const both = float(merge).sub(shape.distance.sub(layer).abs()).max(0).toVar();
    shape.distance.assign(shape.distance.min(layer).sub(both.mul(both).div(4 * merge)));
    shape.lumps.assign(mix(shape.lumps, body.lumps, share));
    shape.edge.assign(mix(shape.edge, body.edge, share));
    shape.density.assign(mix(shape.density, 1, share));
    shape.spread.assign(shape.spread.mul(share.oneMinus()));
    shape.clear.assign(shape.clear.min(layer.sub(body.lumps + merge / 4).div(climb.max(0.02))));
  }

  /** Puts the new rays into the picture of the last frames. `hasCalmTiles`: some rays are those of the previous frame. */
  #join(hasCalmTiles: boolean): Node<'vec4'> {
    const [colors, depths] = this.#rays.textures;
    const ray = (cell: Node<'vec2'>) => vec4(texture(colors, cell.add(0.5).div(this.#small)).level(int(0)));
    return Fn(() => {
      const pixel = uv().mul(this.#full).floor().toVar();
      const farAt = (cell: Node<'vec2'>) => vec4(texture(depths, cell.add(0.5).div(this.#small)).level(int(0)));
      const isNew = (turn: Float) => turn.sub(this.#turn).abs().lessThan(0.5);
      const square = pixel.div(this.#scale).floor().toVar();
      const hasRay = hasCalmTiles ? isNew(farAt(square).w).toVar() : null; // else it is in a tile without new rays
      const isAtBorder = hasCalmTiles ? CalmTiles.isAtBorder(square).toVar() : null; // the next tile can have rays through other pixels of the squares
      const offset = hasRay ? hasRay.select(this.#offset, this.#offsetBefore).toVar() : this.#offset;
      const inRays = pixel.sub(offset).div(this.#scale).toVar();
      // A ray that ends at the ground before the tornado sees no dust, and the next one above it does. So around the
      // tornado the pixels on one side of this line take little from the rays on the other.
      const { place: eye, right, down } = this.#eye;
      const seenBy = this.#direction(pixel.add(0.5).div(this.#full)).toVar();
      const pixelSlope = down.length().mul(2).div(this.#full.y).toVar(); // of a direction, from one row to the next
      const toFoot = this.funnel.foot.sub(eye.xy).length();
      const overLine = seenBy.z.mul(toFoot).add(eye.z.mul(seenBy.xy.length())).toVar();
      // How this changes with the pixels.
      const change = vec2(right.z, down.z).mul(toFoot.mul(2)).div(this.#full).toVar();
      // Not where that line is less than a pixel below the horizon, because no ray goes between the two.
      const isCovered = this.#funnelRays.coversColumn(pixel.x.add(0.5).div(this.#full.x)).and(eye.z.greaterThan(toFoot.mul(pixelSlope)));
      const side = isCovered.select(overLine.greaterThan(0).select(float(1), -1), 0).toVar();
      // The same at the horizon everywhere: a ray just below it ends at the ground after a short way through the rain, and its
      // pixels would let the bright sky shine through the rain above. A pixel that is partly sky takes the rays above too.
      const horizon = vec2(right.z, down.z).mul(2).div(this.#full).toVar();
      const isSky = seenBy.z.greaterThan(pixelSlope.mul(-0.5).mul(this.#sharesHorizon)).toVar();
      // The rays above end in the sky, but a part of such a pixel is ground with less air before it. The shadow takes only this share of
      // what it takes there, or the row would be black.
      const airPart = float(1).toVar();
      If(isSky.and(seenBy.z.lessThan(pixelSlope.mul(0.5).mul(this.#sharesHorizon))), () => {
        const groundPart = seenBy.z.div(pixelSlope).sub(0.5).negate();
        airPart.assign(this.#airPart(seenBy, pixelSlope, groundPart));
      });
      // And below it: from row to row the ground is several times as far away, with as much more rain and air before it. What a
      // ray has met is changed to the distance of the pixel. From high up nothing changes so fast.
      const isNear = seenBy.z.abs().lessThan(pixelSlope.mul(config.horizonRows)).toVar();
      const isSteep = isSky.not().and(eye.z.lessThan(config.horizonHeight)).toVar();
      const groundAt = (slope: Float) => eye.z.div(slope.max(1e-6)).min(config.hazeReach);
      const nearest = inRays.add(0.5).floor().clamp(vec2(0), this.#small.sub(1)).toVar();

      const off = inRays.sub(nearest).mul(this.#scale).toVar(); // pixels to the next ray
      const sum = vec4(0).toVar();
      const weights = float(0).toVar();
      const mean = vec4(0).toVar();
      const squares = vec4(0).toVar();
      const kilometers = float(0).toVar();
      const coverage = float(0).toVar();
      const wet = float(0).toVar();
      const gather = (near: boolean) => {
        for (const y of [-1, 0, 1]) {
          for (const x of [-1, 0, 1]) {
            const cell = nearest.add(vec2(x, y)).clamp(vec2(0), this.#small.sub(1)).toVar();
            const value = ray(cell).toVar();
            const far = farAt(cell).toVar();
            const shift = hasCalmTiles ? vec2(0).toVar() : vec2(0);
            if (isAtBorder) If(isAtBorder, () => { shift.assign(isNew(far.w).select(this.#offset, this.#offsetBefore).sub(offset)); });
            const toRay = off.sub(vec2(x, y).mul(this.#scale)).sub(shift);
            const away = cell.sub(inRays).add(shift.div(this.#scale)).toVar();
            const weight = exp(away.dot(away).mul(-2.5)).toVar();
            const isOther = overLine.sub(change.dot(toRay)).mul(side).lessThan(0);
            weight.mulAssign(isOther.select(float(1e-3), 1));
            if (near) {
              const climb = seenBy.z.sub(horizon.dot(toRay)).toVar(); // of the ray
              weight.mulAssign(isSky.select(climb, climb.negate()).greaterThan(0).select(float(1), 1e-6));
              If(isSky, () => { value.assign(vec4(value.xyz.max(0).add(value.xyz.min(0).mul(airPart)), value.w)); });
              If(isSteep.and(climb.lessThan(0)), () => {
                const ratio = groundAt(seenBy.z.negate()).div(groundAt(climb.negate())).toVar();
                // A ray that went ten times as far tells nothing about this pixel. The next row of rays is nearer to it then.
                weight.mulAssign(ratio.greaterThan(0.2).and(ratio.lessThan(5)).select(float(1), 1e-3));
                const longer = ratio.clamp(0.2, 5).toVar();
                value.assign(this.#asFarAs(value, longer));
              });
            }
            sum.addAssign(value.mul(weight));
            weights.addAssign(weight);
            mean.addAssign(value.div(9));
            squares.addAssign(value.mul(value).div(9));
            const share = value.w.oneMinus().mul(far.z).add(1e-4).mul(weight).toVar();
            kilometers.addAssign(far.x.mul(share));
            wet.addAssign(far.y.div(9));
            coverage.addAssign(share);
          }
        }
      };
      // Two loops, because the questions above cost time in every pixel and only a few rows need them.
      If(isNear, () => gather(true)).Else(() => gather(false));
      const fresh = sum.div(weights).toVar();

      // Where this point of the cloud was in the previous picture. A place moves with the storm, so only the eye has moved.
      const direction = seenBy.normalize();
      const { place, forward, right: rightBefore, down: downBefore } = this.#before;
      const seen = eye.sub(place).add(direction.mul(kilometers.div(coverage).mul(1000))).toVar();
      const ahead = seen.dot(forward).toVar();
      const across = vec2(seen.dot(rightBefore).div(rightBefore.dot(rightBefore)), seen.dot(downBefore).div(downBefore.dot(downBefore))).div(ahead.max(1e-3));
      const point = across.mul(0.5).add(0.5).toVar();
      const isInside = ahead.greaterThan(0).and(point.x.greaterThan(0)).and(point.x.lessThan(1)).and(point.y.greaterThan(0)).and(point.y.lessThan(1));

      const deviation = squares.sub(mean.mul(mean)).max(0).sqrt().mul(config.spread).toVar();
      const old = vec4(this.#old.sample(point).level(int(0))).clamp(mean.sub(deviation).min(fresh), mean.add(deviation).max(fresh));
      const newest = mix(float(config.newest), config.newestInRain, wet.div(config.muchRain).min(1));
      const own = exp(off.dot(off).mul(-2)).mul(newest).max(0.02);
      const share = isInside.select(hasRay ? hasRay.select(own, 0) : own, 1).max(this.#newOnly);
      return mix(old, fresh, share);
    })();
  }

  /**
   * The picture of the cloud at a pixel of the screen. A softer one is enlarged with a cubic B-spline, which has no corners and never goes beyond the values
   * around it. At the horizon only points on the same side of it count, or the sky would run over the edge of the ground.
   */
  #enlarged(): Node<'vec4'> {
    return Fn(() => {
      const color = vec4(this.#shown.sample(screenUV).level(int(0))).toVar();
      If(this.#sharesHorizon.lessThan(0.5), () => {
        const { place: eye, down } = this.#eye;
        const at = screenUV.mul(this.#full).sub(0.5).toVar();
        const corner = at.floor().toVar();
        const part = at.sub(corner).toVar();
        const rest = part.oneMinus().toVar();
        const [first, last] = [rest.mul(rest).mul(rest).div(6).toVar(), part.mul(part).mul(part).div(6).toVar()];
        const second = part.mul(part).mul(part.sub(2)).mul(0.5).add(2 / 3).toVar();
        const third = vec2(1).sub(first).sub(second).sub(last).toVar();
        const seenBy = this.#direction(screenUV).toVar();
        const [pixelSlope, pointSlope] = [down.length().mul(2).div(this.#screen.y).toVar(), down.length().mul(2).div(this.#full.y).toVar()];
        If(seenBy.z.abs().lessThan(pointSlope.mul(config.softHorizon)).and(eye.z.lessThan(config.horizonHeight)), () => {
          const isSky = seenBy.z.greaterThan(pixelSlope.mul(-0.5)).toVar();
          const own = eye.z.div(seenBy.z.negate().max(1e-6)).min(config.hazeReach).toVar();
          const sum = vec4(0).toVar();
          const weights = float(0).toVar();
          Loop({ start: int(0), end: int(16), type: 'int', condition: '<' }, ({ i }) => {
            const step = vec2(float(i).mod(4), float(i).div(4).floor()).toVar();
            const weigh = (way: 'x' | 'y') => step[way].lessThan(0.5).select(first[way], step[way].lessThan(1.5).select(second[way], step[way].lessThan(2.5).select(third[way], last[way])));
            const point = corner.add(step).sub(1).clamp(vec2(0), this.#full.sub(1)).add(0.5).div(this.#full).toVar();
            const slope = this.#direction(point).z.toVar();
            const value = vec4(this.#shown.sample(point).level(int(0))).toVar();
            const weight = weigh('x').mul(weigh('y')).mul(isSky.select(slope, slope.negate()).greaterThan(0).select(float(1), 1e-6)).toVar();
            If(isSky.not(), () => { value.assign(this.#asFarAs(value, own.div(eye.z.div(slope.negate().max(1e-6)).min(config.hazeReach)).clamp(0.2, 5))); });
            sum.addAssign(value.mul(weight));
            weights.addAssign(weight);
          });
          color.assign(sum.div(weights));
          If(isSky.and(seenBy.z.lessThan(pixelSlope.mul(0.5))), () => {
            const groundPart = seenBy.z.div(pixelSlope).sub(0.5).negate();
            color.assign(vec4(color.xyz.max(0).add(color.xyz.min(0).mul(this.#airPart(seenBy, pixelSlope, groundPart))), color.w));
          });
        }).Else(() => {
          // Four readings between the points instead of sixteen: C. Sigg, M. Hadwiger, GPU Gems 2, chapter 20.
          const [low, high] = [first.add(second).toVar(), third.add(last).toVar()];
          const from = corner.sub(0.5).add(second.div(low)).toVar();
          const to = corner.add(1.5).add(last.div(high)).toVar();
          const read = (x: Float, y: Float) => vec4(this.#shown.sample(vec2(x, y).div(this.#full)).level(int(0)));
          color.assign(read(from.x, from.y).mul(low.x).add(read(to.x, from.y).mul(high.x)).mul(low.y)
            .add(read(from.x, to.y).mul(low.x).add(read(to.x, to.y).mul(high.x)).mul(high.y)));
        });
      });
      return color;
    })().toVar();
  }

  /** What a way to the ground has met, for one that is `longer` times as long: with as much more rain and air before it. */
  #asFarAs(value: Node<'vec4'>, longer: Float): Node<'vec4'> {
    const [hidden, passed] = [value.w.oneMinus().toVar(), value.w.max(1e-4).pow(longer).toVar()];
    const more = hidden.greaterThan(0.01).select(passed.oneMinus().div(hidden.max(0.01)), longer);
    // Below 0 is what the shadow takes from the air of the ground behind the rain: it goes with the distance and with what the
    // rain lets through.
    const less = longer.mul(passed.div(value.w.max(1e-4)).min(5));
    return vec4(value.xyz.max(0).mul(more).add(value.xyz.min(0).mul(less)), passed);
  }

  /** The share of what the shadow takes from the air that is left where `groundPart` of a pixel at the horizon is ground with less air before it. */
  #airPart(seenBy: Vector3Node, pixelSlope: Float, groundPart: Float): Float {
    const toGround = this.#eye.place.z.div(seenBy.z.negate().max(pixelSlope.mul(0.25))).min(config.hazeReach);
    const { transmittance } = this.#sky.hazeAlong(vec3(seenBy.x, seenBy.z, seenBy.y.negate()).normalize(), toGround);
    return groundPart.mul(transmittance.g).oneMinus();
  }

  #createObject(): Mesh {
    const material = new NodeMaterial();
    material.name = 'cloud';
    material.fog = false;
    material.transparent = true;
    material.depthWrite = false;
    material.blending = CustomBlending;
    material.blendSrc = OneFactor;
    material.blendDst = OneMinusSrcAlphaFactor;
    material.vertexNode = vec4(positionGeometry.xy, 0.5, 1);
    const color = this.#enlarged();
    material.fragmentNode = vec4(color.rgb, color.a.oneMinus());
    material.depthNode = Fn(() => {
      const direction = this.#direction(screenUV).toVar(); // its part along the view is 1
      const depths = this.#rays.textures[1];
      const distance = vec4(texture(depths, screenUV).level(int(0))).x.mul(1000);
      // In front of the ground, on which the shadow in the air is drawn too. The ray belongs to a pixel next to this one, and
      // near the horizon that one can see the ground much farther away. The ground itself is not exact there either.
      // A pixel at the horizon is partly ground, also when its middle is above. That part is as far away as the haze is dense
      // and would be a bright line in front of the rain and the dust, so the nearest ground in the pixel counts.
      const pixel = this.#eye.down.length().mul(2).div(this.#screen.y);
      const below = direction.z.negate().max(0).add(pixel.mul(0.6));
      const ground = direction.z.lessThan(pixel.mul(0.6)).select(this.#eye.place.z.div(below), 1e6);
      const viewZ = distance.div(direction.length()).mul(0.97).min(ground.mul(0.8)).negate().min(-0.2);
      const clip = cameraProjectionMatrix.mul(vec4(0, 0, viewZ, 1)).toVar();
      return this.toDepth(clip.z.div(clip.w));
    })();
    const geometry = new BufferGeometry();
    geometry.setAttribute('position', new Float32BufferAttribute([-1, 3, 0, -1, -1, 0, 3, -1, 0], 3));
    const mesh = new Mesh(geometry, material);
    mesh.name = 'cloud';
    mesh.frustumCulled = false;
    return mesh;
  }
}

function quad(name: string, output: Node): QuadMesh {
  const material = new NodeMaterial();
  material.name = name;
  material.fragmentNode = output as Node<'vec4'>;
  material.depthTest = false;
  material.depthWrite = false;
  return new QuadMesh(material);
}
