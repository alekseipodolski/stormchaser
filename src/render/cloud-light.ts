import { HalfFloatType, LinearFilter, Mesh, NodeMaterial, OrthographicCamera, RenderTarget, Scene, Vector2 } from 'three/webgpu';
import type { Node, TextureNode, WebGPURenderer } from 'three/webgpu';
import { Discard, float, floor, Fn, If, int, Loop, mix, outputStruct, positionGeometry, sinh, sqrt, texture, uniform, varying, vec2, vec3, vec4 } from 'three/tsl';
import { ease } from '../atmosphere/numeric';
import { cloudDetail } from '../config/cloud';
import { dusk } from '../config/mood';
import { overcast } from '../config/overcast';
import { cloudDrawing, cloudLight as config, cloudOptics, lowSun } from '../config/cloud-drawing';
import type { CloudFrame } from '../storm/cloud';
import type { CloudNodes } from './cloud-nodes';
import { cornerGeometry } from './corner-geometry';
import type { Sky } from './sky';

// The light in and around the cloud, computed ahead on a coarse grid that moves with the storm. The idea of keeping the
// summed density toward the sun on a grid that is renewed over several frames: A. Schneider, "Nubis Cubed", SIGGRAPH 2023,
// https://advances.realtimerendering.com/s2023/. Places are those of cloud-nodes.ts: [east, north, up] from the mesocyclone.
//
// The rays through the tornado are drawn in the same pass, into free rows below the cells: `beside`. Each of the two alone keeps only a few cores of the
// graphics card busy, and passes that read what others have drawn wait for each other. Together they took 0.7 ms less near the tornado.

type Float = Node<'float'>;
type Vector3Node = Node<'vec3'>;

const [across, along, levels] = config.cells;
const [lowU, lowV] = config.from.map((x) => Math.asinh(x / config.fine)) as [number, number];
const [highU, highV] = config.to.map((x) => Math.asinh(x / config.fine)) as [number, number];
const size = { width: across * config.columns, height: along * levels / config.columns };

const sunReach = 60_000; // m, how far toward the sun the cloud is looked for

/**
 * Share of the light that passes a cloud of an optical thickness and is not sent back, without absorption: 1 / (1 + this *
 * thickness). Two-stream approximation, G. Stephens, lecture notes AT622, section 15, example 15.3, Colorado State University.
 */
export const reflection = (1 - cloudOptics.asymmetry) / 2;
export const passing = (thickness: Float): Float => thickness.mul(reflection).add(1).reciprocal();
const thicknessOf = (share: Float): Float => share.max(1e-3).reciprocal().sub(1).div(reflection);

/**
 * Light of the sun that a cloud sends to the eye, 1/sr, for one unit of sunlight, docs/SPEC.md section 10, "Light scattered many
 * times". `phases`: the phase function for the asymmetry of the droplets and for the lower one of the second term. `cosine`:
 * between the sun and the surface.
 */
export function scatteredSun(phases: Node<'vec2'>, thickness: Float, cosine: Float): Float {
  const { second, diffuse } = cloudOptics;
  return phases.x.mul(thickness.negate().exp()).add(phases.y.mul(thickness.mul(-second.attenuation).exp()))
    .add(cosine.mul(diffuse.strength / (4 * Math.PI)).div(thickness.mul(diffuse.fading).add(1)));
}

/** Directions as places that stand for the upper half of the sphere, and their shares of the light on a level surface. */
const zenith = { vertical: Math.sin(40 * Math.PI / 180) ** 2, tilt: 62 * Math.PI / 180, count: 5 };
export const directions = [
  { x: 0, y: 0, up: 1, share: zenith.vertical },
  ...Array.from({ length: zenith.count }, (_, i) => {
    const azimuth = 2 * Math.PI * (i + 0.3) / zenith.count;
    const flat = Math.sin(zenith.tilt);
    return { x: flat * Math.cos(azimuth), y: flat * Math.sin(azimuth), up: Math.cos(zenith.tilt), share: (1 - zenith.vertical) / zenith.count };
  }),
];

/** What the cloud leaves of the light at a place. */
export interface CloudLightSample {
  /** Optical thickness of the cloud toward the sun. */
  readonly sunThickness: Float;
  /** Share of the light of the sky on a level surface that faces up, 0..1. */
  readonly sky: Float;
  /** Share of the light of the ground on a level surface that faces down, 0..1. */
  readonly ground: Float;
  /** Share of the light of the strip of sky under the base, toward `toOpen` of the cloud, 0..1. */
  readonly side: Float;
}

export class CloudLight {
  #targets = [0, 1].map(() => {
    const target = new RenderTarget(size.width, size.height, {
      count: 2, type: HalfFloatType, minFilter: LinearFilter, magFilter: LinearFilter, depthBuffer: false, generateMipmaps: false,
    });
    const [light, second] = target.textures;
    if (!light || !second) throw new Error('The light needs two textures.');
    light.name = 'light of the cloud';
    second.name = 'second value beside the light'; // empty at the cells
    return target;
  });
  readonly #shown = texture(this.#targets[0]?.texture);
  /** Pixels of the textures: the cells, and below them the rows for `beside`. */
  readonly #whole = uniform(new Vector2(size.width, size.height));
  readonly #scene = new Scene();
  readonly #camera = new OrthographicCamera(-1, 1, 1, -1, 0, 1);
  readonly #cells: Mesh;
  #beside: Mesh | null = null;
  readonly #drawnBeside = [0, 1].map((i) => texture(this.#targets[1]?.textures[i])) as [TextureNode<'vec4'>, TextureNode<'vec4'>];
  readonly #part = uniform(0);
  readonly #parts = uniform(1);
  readonly #top = uniform(15_000);
  readonly #sky: Sky;
  /** Strength of the light of `lowSun` for this height of the sun, 0..1. */
  readonly #low = uniform(0);
  /** `lowSun.wall.real` for this height of the sun, or `lowSun.real` without that trial. */
  readonly #wall = uniform(lowSun.real);
  /** The trial `lowSun.wall`. */
  isWallLit: boolean = lowSun.wall.isOn;
  /** Cosine and sine of the elevation of the way whose open part is `side`. */
  readonly #slant = uniform(new Vector2(1, 0));
  /** Light of the low sun on a surface that faces it, klx, where `side` is 1. The same for all rays. */
  readonly lowLight: Vector3Node;
  /** Light of the strip of sky at the horizon toward `toOpen` on a surface that faces it, klx. The same for all rays. */
  readonly #strip: Vector3Node;
  readonly #cloud: CloudNodes;
  /** Unit vector to the sun as a place. */
  readonly #toSun: Vector3Node;
  #next = 0;

  constructor(cloud: CloudNodes, sky: Sky) {
    this.#cloud = cloud;
    this.#toSun = vec3(sky.toSun.x, sky.toSun.z.negate(), sky.toSun.y);
    this.#sky = sky;
    const angle = cloudDrawing.horizon * Math.PI / 180;
    const { x: openX, y: openY } = cloud.toOpen;
    const middle = vec3(openX.mul(Math.cos(angle / 2)), Math.sin(angle / 2), openY.mul(-Math.cos(angle / 2)));
    this.#strip = varying(sky.seen(middle, { light: float(overcast.glow.near.light), clear: float(overcast.glow.near.clear) }).mul(2 * angle));
    this.lowLight = varying(sky.sunlight(float(0)).mul(sky.mood.sun).mul(this.#low));
    const material = new NodeMaterial();
    material.name = 'light of the cloud';
    const corner = positionGeometry.xy.mul(vec2(size.width, size.height));
    material.vertexNode = this.#clipPlace(corner);
    material.fragmentNode = outputStruct(this.#draw(sky, varying(corner, 'lightCell')), vec4(0)) as unknown as Node<'vec4'>;
    material.depthTest = false;
    material.depthWrite = false;
    this.#cells = new Mesh(cornerGeometry(), material);
    this.#cells.frustumCulled = false;
    this.#scene.add(this.#cells);
  }

  #clipPlace(pixel: Node<'vec2'>): Node<'vec4'> {
    const place = pixel.div(this.#whole);
    return vec4(place.x.mul(2).sub(1), place.y.mul(-2).add(1), 0.5, 1);
  }

  /** `mesh` is drawn in the pass of the light while it is visible. Its material writes two values to places from `placeBeside`. */
  addBeside(mesh: Mesh): void {
    this.#beside = mesh;
    this.#scene.add(mesh);
  }

  /** The place of a pixel of `beside` for `vertexNode`. */
  placeBeside(pixel: Node<'vec2'>): Node<'vec4'> {
    return this.#clipPlace(pixel.add(vec2(0, size.height)));
  }

  /** What `beside` has drawn in this frame at the middle of a pixel. */
  readBeside(pixel: Node<'vec2'>): [Node<'vec4'>, Node<'vec4'>] {
    const place = pixel.add(vec2(0.5, size.height + 0.5)).div(this.#whole);
    const [first, second] = this.#drawnBeside;
    return [vec4(first.sample(place).level(int(0))), vec4(second.sample(place).level(int(0)))];
  }

  /** Makes room for `beside`, pixels. If that changes something the light is lost, so all of it has to be drawn again. */
  resize(beside: Vector2): void {
    this.#whole.value.set(Math.max(size.width, beside.x), size.height + beside.y);
    for (const target of this.#targets) target.setSize(this.#whole.value.x, this.#whole.value.y);
  }

  /** Call when the storm has a new moment. */
  update({ field }: CloudFrame): void {
    this.#top.value = field.top + field.overshoot + config.headroom;
    const { azimuth, apparentElevation } = this.#sky.sun;
    const [from, full, until, end] = lowSun.elevations.map((x) => x * Math.PI / 180) as [number, number, number, number];
    const lowAt = (elevation: number) => ease((elevation - from) / (full - from)) * ease((end - elevation) / (end - until));
    this.#low.value = lowAt(apparentElevation);
    const [begins, whole] = lowSun.wall.elevations;
    const lit = this.isWallLit ? ease((apparentElevation * 180 / Math.PI - begins) / (whole - begins)) : 0;
    this.#wall.value = lowSun.real + lit * (lowSun.wall.real - lowSun.real);
    // Then the open side is that of the sun, also a while after sunset. In between it turns from the one to the other.
    const { holds, leaves: [stays, gone] } = lowSun.sunset;
    const degrees = apparentElevation * 180 / Math.PI;
    const low = lowAt(Math.max(apparentElevation, holds * Math.PI / 180)) * ease((degrees - gone) / (stays - gone));
    const [east, north] = field.inflow;
    const inflow = Math.atan2(east, north);
    const turn = Math.atan2(Math.sin(azimuth - inflow), Math.cos(azimuth - inflow));
    this.#cloud.toOpen.value.set(Math.sin(inflow + low * turn), Math.cos(inflow + low * turn));
    const slant = (config.sideElevation + low * (lowSun.slant - config.sideElevation)) * Math.PI / 180;
    this.#slant.value.set(Math.cos(slant), Math.sin(slant));
  }

  /**
   * Light from the horizon toward `toOpen` on the underside of the storm, klx: of the strip of sky there and of the low sun.
   * `smooth` is the slope of the large shape in that direction, `rough` that of the lumps, and `side` as in `CloudLightSample`.
   */
  fromHorizon(smooth: Float, rough: Float, side: Float, sunny: Float = float(1)): Vector3Node {
    const { horizonBack } = cloudDrawing;
    const facing = smooth.add(rough).toVar();
    const share = facing.div(facing.mul(facing).add(1).sqrt()).max(0).mul(1 - horizonBack).add(horizonBack);
    const low = this.lowLight.mul(sunny).mul(smooth.add(rough.mul(lowSun.relief)).smoothstep(...lowSun.around));
    return this.#strip.mul(share).mul(mix(float(lowSun.stripOnWalls), 1, sunny)).add(low).mul(side);
  }

  /** The same on the field, klx. Upright plants get the light of the strip too, and with it a field under the storm is not dark. */
  onField(side: Float): Vector3Node {
    return this.lowLight.mul(side.smoothstep(...lowSun.edgeOnField).mul(lowSun.onField)).add(this.#stripOnField(side));
  }

  /**
   * The same where a small cloud hides the sun from a field under the storm, klx: only the strip of sky, because that cloud hides the low sun too.
   * Never more than the sunlight that is missing, so that no shadow is brighter than the field around it.
   */
  besideSmall(side: Float): Vector3Node {
    const sunlight = this.#sky.clearSunlight(float(0)).mul(this.#sky.toSun.y.max(0));
    return this.#stripOnField(side).mul(lowSun.besideSmall).min(sunlight);
  }

  #stripOnField(side: Float): Vector3Node {
    const [least, most] = lowSun.stripOnField;
    const { mood, gray } = this.#sky;
    return this.#strip.mul(mix(float(least), most, side)).mul(mood.field).mul(mix(mood.lift, 1, gray));
  }

  /** Share of the sunlight on the surface of the cloud that is drawn. `under`: 1 on the underside of the storm, 0 higher up. `wall`: 1 on the wall of the tower. */
  direct(under: Float, wall?: Float): Float {
    const left = wall ? mix(float(lowSun.real), this.#wall, wall) : float(lowSun.real);
    return under.mul(this.#low).mul(left.oneMinus()).oneMinus();
  }

  /** Times the light that comes up from the ground to a height in m: at dusk more near the field, see `dusk.fromLand`. Not under a closed cover of cloud. */
  fromLand(height: Float): Float {
    return height.smoothstep(...dusk.fromLand.until).oneMinus().mul(this.#sky.mood.fromLand).mul(this.#sky.gray.oneMinus()).add(1);
  }

  /** The light from the sky and the ground where the cloud leaves this share of the sky, in the color of the shadow. */
  shade(light: Vector3Node, sky: Float): Vector3Node {
    const { shade, own } = this.#sky.mood;
    return mix(shade.mul(light.dot(vec3(0.2126, 0.7152, 0.0722))), light, sky.div(lowSun.openSky).max(own).min(1));
  }

  /**
   * Computes a part of the cells and `beside`. `all`: all the cells before it, for example after a jump. The light changes when all of them are done.
   */
  render(renderer: WebGPURenderer, all: boolean): void {
    const beside = this.#beside;
    const isSeen = beside?.visible === true;
    if (all) {
      if (beside) beside.visible = false;
      // Twice, because the light that comes up from the ground needs the shadow on the ground.
      for (let i = 0; i < 2; i++) {
        this.#drawPass(renderer, 0, 1);
        this.#swap();
      }
      this.#next = 0;
      if (!beside) return;
      beside.visible = isSeen;
      this.#cells.visible = false;
      if (isSeen) this.#drawPass(renderer, 0, 1);
      this.#cells.visible = true;
      return;
    }
    this.#drawPass(renderer, this.#next, config.parts);
    this.#next = (this.#next + 1) % config.parts;
    if (this.#next === 0) this.#swap();
  }

  #drawPass(renderer: WebGPURenderer, part: number, parts: number): void {
    const hidden = this.#targets[1];
    if (!hidden) return;
    this.#part.value = part;
    this.#parts.value = parts;
    for (const [i, drawn] of this.#drawnBeside.entries()) drawn.value = hidden.textures[i] ?? drawn.value;
    const { autoClear } = renderer;
    const target = renderer.getRenderTarget();
    renderer.autoClear = false; // the other parts stay
    renderer.setRenderTarget(hidden);
    renderer.render(this.#scene, this.#camera);
    renderer.setRenderTarget(target);
    renderer.autoClear = autoClear;
  }

  #swap(): void {
    this.#targets = this.#targets.toReversed();
    this.#shown.value = this.#targets[0]?.texture ?? this.#shown.value;
  }

  /** A place in the axes of the box: along the wind of the anvil, across it, up. */
  #turn(place: Vector3Node): Vector3Node {
    const { x, y } = this.#cloud.anvilWind;
    return vec3(place.x.mul(x).add(place.y.mul(y)), place.y.mul(x).sub(place.x.mul(y)), place.z);
  }

  /**
   * Direction in which the sun is looked for from a place. After sunset it points down, and near the ground it would leave the box of the cloud
   * through its bottom before it comes to the storm: the field under it lost its shadow, and with it `onField`, in one step as the sun set.
   * Higher up it only becomes flatter when the sun has nearly set there too.
   */
  #sunward(place: Vector3Node): Vector3Node {
    const lowest = this.#cloud.from.z.sub(place.z).min(0).div(sunReach);
    return vec3(this.#toSun.xy, this.#toSun.z.max(lowest));
  }

  /** The light at a place, also outside the box. Has to be called inside `Fn`. */
  sample(place: Vector3Node): CloudLightSample {
    const at = this.#turn(place).toVar();
    // There is no cloud outside the box, so the sunlight there is that of the point where the way to the sun enters the box.
    const toSun = this.#turn(this.#sunward(place)).toVar();
    const safe = toSun.abs().max(1e-4).mul(toSun.lessThan(0).select(vec3(-1), vec3(1))).toVar();
    const lowest = vec3(...config.from, 0).sub(at).div(safe).toVar();
    const highest = vec3(vec2(...config.to), this.#top).sub(at).div(safe).toVar();
    const [near, far] = [lowest.min(highest).toVar(), lowest.max(highest).toVar()];
    const enter = near.x.max(near.y).max(near.z).max(0).toVar();
    const hits = far.x.min(far.y).min(far.z).greaterThan(enter);
    const here = this.#read(at).toVar();
    const sunlit = here.x.toVar();
    If(enter.greaterThan(0), () => { sunlit.assign(this.#read(at.add(toSun.mul(enter)).toVar()).x); });
    const outside = at.sub(at.clamp(vec3(...config.from, 0), vec3(vec2(...config.to), this.#top))).length();
    const away = outside.div(config.fine).negate().exp().oneMinus();
    return {
      sunThickness: hits.select(thicknessOf(sunlit), 0).toVar(),
      sky: mix(here.y, 1, away).toVar(),
      ground: mix(here.z, 1, away).toVar(),
      side: mix(here.w, 1, away).toVar(),
    };
  }

  /** The same for a place inside the box, where all of the cloud and the rain is. It costs half as much. */
  sampleInside(place: Vector3Node): CloudLightSample {
    const here = this.#read(this.#turn(place).toVar()).toVar();
    return { sunThickness: thicknessOf(here.x).toVar(), sky: here.y, ground: here.z, side: here.w };
  }

  /** The stored values at a place in the axes of the box. A function of its own in the shader, so that its variables do not count for each call. */
  readonly #read = Fn(([at]: [Vector3Node]) => {
    const scaled = at.xy.div(config.fine).toVar();
    const angle = scaled.abs().add(sqrt(scaled.mul(scaled).add(1))).log().mul(scaled.sign());
    const cell = angle.sub(vec2(lowU, lowV)).div(vec2(highU - lowU, highV - lowV)).mul(vec2(across, along))
      .clamp(vec2(0.5), vec2(across - 0.5, along - 0.5)).toVar();
    const height = at.z.div(this.#top).mul(levels).sub(0.5).clamp(0, levels - 1).toVar();
    const level = height.floor().min(levels - 2).toVar();
    const read = (index: Float) => {
      const corner = vec2(index.mod(config.columns).mul(across), floor(index.div(config.columns)).mul(along));
      return vec4(this.#shown.sample(corner.add(cell).div(this.#whole)).level(int(0)));
    };
    return mix(read(level), read(level.add(1)), height.sub(level));
  }).setLayout({ name: 'lightInCloud', type: 'vec4', inputs: [{ name: 'at', type: 'vec3' }] });

  #draw(sky: Sky, inTexture: Node<'vec2'>): Node<'vec4'> {
    const cloud = this.#cloud;
    return Fn(() => {
      const pixel = inTexture.floor().toVar();
      const level = floor(pixel.y.div(along)).mul(config.columns).add(floor(pixel.x.div(across))).toVar();
      const share = level.div(levels).mul(this.#parts);
      const result = vec4(1).toVar();
      If(floor(share.add(1e-3)).notEqual(this.#part), () => { Discard(); }).Else(() => {
        const cell = vec2(pixel.x.mod(across), pixel.y.mod(along)).add(0.5).div(vec2(across, along));
        const flat = sinh(cell.mul(vec2(highU - lowU, highV - lowV)).add(vec2(lowU, lowV))).mul(config.fine).toVar();
        const wind = cloud.anvilWind;
        const place = vec3(
          flat.x.mul(wind.x).sub(flat.y.mul(wind.y)), flat.x.mul(wind.y).add(flat.y.mul(wind.x)), level.add(0.5).div(levels).mul(this.#top),
        ).toVar();

        /** Optical thickness of the cloud from here in a direction. The steps grow, because far from here only the sum counts. */
        const thickness = (from: Vector3Node, direction: Vector3Node, steps: Node<'int'>, reach: number, detailed: boolean): Float => {
          const way = direction.abs().max(1e-4).mul(direction.lessThan(0).select(vec3(-1), vec3(1))).toVar();
          const [a, b] = [cloud.from.sub(from).div(way).toVar(), cloud.to.sub(from).div(way).toVar()];
          const [near, far] = [a.min(b).toVar(), a.max(b).toVar()];
          const start = near.x.max(near.y).max(near.z).max(0).toVar();
          const length = far.x.min(far.y).min(far.z).min(start.add(reach)).sub(start).toVar();
          const sum = float(0).toVar();
          const ice = float(0).toVar();
          If(length.greaterThan(0), () => {
            Loop({ start: int(0), end: steps, type: 'int' }, ({ i }) => {
              const [p, q] = [float(i).div(float(steps)), float(i).add(1).div(float(steps))];
              const stride = q.mul(q).sub(p.mul(p)).mul(length).toVar();
              const at = from.add(direction.mul(p.mul(p).mul(length).add(stride.mul(0.5)).add(start))).toVar();
              const shape = cloud.shapeAt(at, float(1), stride.mul(0.5).add(detailed ? cloudDetail.towerLumps : 0));
              const surface = detailed ? cloud.surfaceAt(at, shape, { isRough: true }) : shape.distance;
              sum.addAssign(cloud.densityFrom(surface, shape, stride).mul(stride));
              if (detailed) ice.addAssign(cloud.iceAt(at, shape.distance).mul(stride));
            });
          });
          if (!detailed) return sum.mul(cloudOptics.extinction);
          const [allBelow, noneAbove] = cloudDrawing.ice.sun;
          const isLow = direction.z.smoothstep(Math.sin(allBelow * Math.PI / 180), Math.sin(noneAbove * Math.PI / 180)).oneMinus();
          // The ice only takes light. As the thickness of cloud that lets through as much as both together:
          return sum.mul(cloudOptics.extinction).mul(reflection).add(1).mul(ice.mul(isLow).exp()).sub(1).div(reflection);
        };

        // A function of its own in the shader. Written out for each of the 13 ways, its variables took more than the 8192 bytes that WGSL allows
        // for those of the whole shader, and Safari refused it: tests/browser/shader-limits.spec.ts. One loop over the ways cost 2 ms a frame.
        const roughly = Fn(([start, direction, steps]: [Vector3Node, Vector3Node, Node<'int'>]) => thickness(start, direction, steps, 40_000, false))
          .setLayout({
            name: 'thicknessOnWay', type: 'float',
            inputs: [{ name: 'start', type: 'vec3' }, { name: 'direction', type: 'vec3' }, { name: 'steps', type: 'int' }],
          });

        const sun = passing(thickness(place, this.#sunward(place), int(config.sunSteps), sunReach, true)).toVar();
        const above = float(0).toVar();
        const below = float(0).toVar();
        // How much of the light on the ground in clear weather comes straight from the sun.
        const direct = sky.sunlight(float(0)).g.mul(sky.toSun.y.max(0)).toVar();
        const sunPart = direct.div(direct.add(sky.ambient(float(0)).above.g).max(1e-6)).toVar();
        for (const { x, y, up, share: weight } of directions) {
          above.addAssign(passing(roughly(place, vec3(x, y, up), int(config.skySteps))).mul(weight));
          const down = passing(roughly(place, vec3(x, y, -up), int(config.groundSteps))).toVar();
          const onGround = this.#read(this.#turn(vec3(place.xy.add(vec2(x, y).mul(place.z.div(up))), 0)).toVar()).toVar();
          below.addAssign(down.mul(weight).mul(mix(onGround.y, onGround.x, sunPart)));
        }
        const toSide = vec3(cloud.toOpen.mul(this.#slant.x), this.#slant.y).toVar();
        const side = passing(roughly(place, toSide, int(config.sideSteps)));
        result.assign(vec4(sun, above, below, side));
      });
      return result;
    })();
  }

  /** Width of a cell at a place, m. */
  static cellAt(place: Vector3Node): Float {
    const width = (highU - lowU) / across * config.fine;
    return place.xy.length().div(config.fine).pow(2).add(1).sqrt().mul(width);
  }
}
