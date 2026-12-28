import {
  DirectionalLight, Group, HalfFloatType, HemisphereLight, LinearFilter, NodeMaterial, QuadMesh,
  RenderTarget, Vector2, Vector3,
} from 'three/webgpu';
import type { Node, NodeMaterial as Material, WebGPURenderer } from 'three/webgpu';
import { cameraPosition, float, mix, output, positionLocal, positionWorld, uniform, vec2, vec4 } from 'three/tsl';
import { separation, sunPosition, toJulianDay } from '../atmosphere/sun';
import type { LocalTime, SunPosition } from '../atmosphere/sun';
import { directLight, exposure as exposureConfig, hazeDays, place, sunJump, tables } from '../config/sky';
import type { HazeOfDay } from '../config/sky';
import { overcast } from '../config/overcast';
import { MoodNodes } from './mood';
import { toScene } from './coordinates';
import { ambientLight, buildSkyTables, luminance, scatteredOnce, sunlight } from './sky-model';
import type { Rgb, SkyTables } from './sky-model';
import { createSkyReaders, drawHaze, drawSkyView, hazeSize, readHaze, readSkyView, skyAngles, solarLight, sunDisc } from './sky-nodes';
import type { Haze, SkyReaders } from './sky-nodes';
import { byDay } from './by-day';

const { cos, max, PI, sin } = Math;

/** Whether the time of day jumped between two frames. A clock that runs moves the sun much less. */
export const sunJumped = (before: SunPosition, now: SunPosition): boolean => separation(before, now) > sunJump * PI / 180;

type Float = Node<'float'>;
type Color3 = Node<'vec3'>;

/** The pale strip under an overcast layer: its light and the share of the clear sky in it. */
interface PaleStrip { readonly light: Float; readonly clear: Float }
const paleStrip = (): PaleStrip => ({ light: float(overcast.strip.light), clear: float(overcast.strip.clear) });

/**
 * The clear sky, the sun and the haze for one moment, docs/SPEC.md section 10. Light falling on a surface is in
 * kilolux, light seen by the camera in kilocandelas per m². A white, matte surface with E klx sends out E / π kcd/m².
 *
 * The methods that return nodes only read small tables, so they work in every material, in the vertex stage, and
 * inside a loop through a cloud.
 */
export class Sky {
  /** Unit vector to the sun in scene axes. */
  readonly toSun: Node<'vec3'>;
  /** For the materials of three.js that need lights: the sun and the sky at the ground, in klx. */
  readonly lights = new Group();
  readonly #direction = uniform(new Vector3(0, 1, 0));
  readonly #heading = uniform(new Vector2(1, 0)); // the horizontal part of `toSun`, a unit vector
  readonly #state = { height: uniform(1), muSun: uniform(1) };
  readonly #once = directLight.heights.map(() => uniform(new Vector2())); // `scatteredOnce` at these heights
  readonly #asymmetry = uniform(0);
  /** 1 on a day with a layer of low cloud, see overcast.ts, and how much of it is over the camera, 0..1: the layer ends far from the storm. */
  readonly gray = uniform(0);
  readonly #covered = uniform(0);
  /** Height above which the sun shines on such a day, m. */
  readonly layerTop = uniform(0);
  #onGround = { fromSun: 0, fromSky: 0 };
  /** Light under the layer on level ground, klx. */
  readonly grayLight = uniform(new Vector3());
  #model: SkyTables;
  readonly #read: SkyReaders;
  readonly #view = target(tables.view);
  readonly #haze = target(hazeSize);
  readonly #quads: { quad: QuadMesh; target: RenderTarget }[];
  readonly #sunLight = new DirectionalLight();
  readonly #skyLight = new HemisphereLight();
  #sun: SunPosition = { azimuth: 0, elevation: 0, apparentElevation: 0 };
  #exposure = 1;
  /** The colors that the picture gets for this height of the sun. */
  readonly mood = new MoodNodes();
  #daylight = { level: 0, sunPart: 0 };
  #isCurrent = false;
  #time: LocalTime;

  constructor(time: LocalTime, haze: HazeOfDay = hazeDays.clear) {
    this.#model = buildSkyTables(haze);
    this.#read = createSkyReaders(this.#model);
    this.#time = time;
    this.toSun = this.#direction;
    this.#quads = [
      { quad: quad('sky view', drawSkyView(this.#read, this.#state, this.mood.glow)), target: this.#view },
      { quad: quad('haze', drawHaze(this.#read, this.#state)), target: this.#haze },
    ];
    this.lights.name = 'sky lights';
    this.lights.add(this.#sunLight, this.#sunLight.target, this.#skyLight);
    this.setTime(time);
  }

  get sun(): SunPosition {
    return this.#sun;
  }

  /** What the light is multiplied by before the tone mapping on a clear day. Under a cloud it is more, see exposure.ts. */
  get exposure(): number {
    return this.#exposure;
  }

  /** Light of the clear day on level ground, klx, and how much of it comes straight from the sun, 0..1. */
  get daylight(): { readonly level: number; readonly sunPart: number } {
    return this.#daylight;
  }

  /** Changes to the air of another day. Takes about 0.1 s, so not for every frame. */
  setHaze(haze: HazeOfDay): void {
    this.#model = buildSkyTables(haze);
    this.#read.setTables(this.#model);
    this.setTime(this.#time);
  }

  /** Whether a layer of low cloud covers the sky around the storm. */
  setOvercast(isOvercast: boolean): void {
    this.gray.value = isOvercast ? 1 : 0;
    this.cover(this.gray.value);
  }

  /** How much of the layer is over the camera, 0..1. */
  cover(share: number): void {
    this.#covered.value = share * this.gray.value;
    this.#expose();
  }

  /** Puts the sun where it is in Kansas at this time. */
  setTime(time: LocalTime): void {
    this.#time = time;
    this.#sun = sunPosition(toJulianDay(time), place);
    this.mood.set(this.#sun.apparentElevation);
    const { azimuth, apparentElevation } = this.#sun;
    const flat = cos(apparentElevation);
    const muSun = sin(apparentElevation);
    toScene([sin(azimuth) * flat, cos(azimuth) * flat, muSun], this.#direction.value);
    this.#heading.value.set(this.#direction.value.x, this.#direction.value.z).normalize();
    this.#state.muSun.value = muSun;

    for (const [i, height] of directLight.heights.entries()) {
      const { clear, hazy } = scatteredOnce(this.#model, height, muSun);
      this.#once[i]?.value.set(clear, hazy);
    }
    this.#asymmetry.value = this.#model.haze.asymmetry;

    const direct = sunlight(this.#model, 0, muSun);
    const { above, below } = ambientLight(this.#model, 0, muSun);
    this.#sunLight.position.copy(this.#direction.value);
    setLight(this.#sunLight, direct);
    setLight(this.#skyLight, above);
    this.#skyLight.groundColor.setRGB(...below).multiplyScalar(1 / this.#skyLight.intensity);

    this.#onGround = { fromSun: luminance(direct) * max(muSun, 0), fromSky: luminance(above) };
    this.#expose();
    this.#isCurrent = false;
  }

  /** The exposure for the light on the ground around the camera. */
  #expose(): void {
    const { reference, white, adaptation, darkest } = exposureConfig;
    const { fromSun, fromSky } = this.#onGround;
    const clearLevel = fromSun + fromSky;
    const { value: gray } = this.#covered;
    const under = clearLevel * overcast.through;
    this.grayLight.value.set(...overcast.tint).multiplyScalar(under);
    const level = clearLevel + (under - clearLevel) * gray;
    this.#daylight = { level, sunPart: level > 0 ? fromSun * (1 - gray) / level : 0 };
    this.#exposure = white * PI / reference * (reference / max(level, darkest)) ** adaptation * this.mood.exposure;
  }

  /** Whether the tables have to be drawn again for a camera at this height, m. */
  needsUpdate(height: number): boolean {
    const drawn = this.#state.height.value;
    return !this.#isCurrent || Math.abs(max(height, 1) - drawn) > tables.heightStep * drawn;
  }

  /** After drawings that were only recorded, see shader-warm-up.ts: what is drawn once has to be drawn again. */
  startOver(): void {
    this.#isCurrent = false;
  }

  /** Draws the tables that depend on the camera and the sun. Call it before the scene is drawn. */
  update(renderer: WebGPURenderer, height: number): void {
    this.#state.height.value = max(height, 1);
    this.#isCurrent = true;
    const previous = renderer.getRenderTarget();
    for (const { quad: mesh, target: into } of this.#quads) {
      renderer.setRenderTarget(into);
      mesh.render(renderer);
    }
    renderer.setRenderTarget(previous);
  }

  /** The background of the scene: the sky and the disc of the sun. */
  background(): Node<'vec4'> {
    const direction = positionLocal.normalize(); // of the sphere that three.js draws around the camera
    return vec4(this.#glowing(this.#clear(direction)).add(sunDisc(this.#read, this.#state.height, direction, this.toSun)), 1);
  }

  /** Light of the clear sky from a direction, kcd/m², without the disc of the sun. Below the horizon, that of the ground. */
  radiance(direction: Color3, strip: PaleStrip = paleStrip()): Color3 {
    return this.#underLayer(this.#clear(direction).rgb, strip);
  }

  /** The same as it is drawn, with the brighter horizon after sunset, see `dusk.glow`. */
  seen(direction: Color3, strip: PaleStrip = paleStrip()): Color3 {
    return this.#underLayer(this.#glowing(this.#clear(direction)), strip);
  }

  // Under an overcast layer, the light is that of the pale strip. Without variables: the rays of the cloud have no room for them.
  #underLayer(sky: Color3, { light, clear }: PaleStrip): Color3 {
    return byDay(sky, mix(sky, this.grayLight.mul(light).div(PI), this.gray.mul(clear.oneMinus())));
  }

  #glowing(sky: Node<'vec4'>): Color3 {
    return sky.rgb.mul(sky.a);
  }

  #clear(direction: Color3): Node<'vec4'> {
    const { elevation, cosAzimuth } = skyAngles(direction, this.#heading);
    return readSkyView(this.#view.texture, this.#state.height, elevation, cosAzimuth);
  }

  /** Sunlight on a surface that faces the sun at a height in m, klx: its color and how much the air has left of it. */
  sunlight(height: Float): Color3 {
    const sun = this.clearSunlight(height);
    return byDay(sun, sun.mul(this.#under(height).oneMinus()));
  }

  /** 1 under an overcast layer, 0 above it and without one. */
  #under(height: Float): Float {
    return height.sub(this.layerTop).div(overcast.top.soft).saturate().oneMinus().mul(this.gray);
  }

  /** A height for the light of clouds that are only drawn where there is no overcast layer, although they are not higher than it. */
  besideLayer(height: Float): Float {
    return byDay(height, height.add(this.layerTop.add(overcast.top.soft).mul(this.gray)));
  }

  /** The same above an overcast layer. */
  clearSunlight(height: Float): Color3 {
    return this.#read.sunlight(max0(height), this.#state.muSun).mul(solarLight);
  }

  /**
   * Light on a level surface at a height in m, klx: `above` from the sky on one facing up, `below` from the ground and
   * the air under it on one facing down. Divided by π it is the mean radiance of that half of the sphere, kcd/m².
   */
  ambient(height: Float): { above: Color3; below: Color3 } {
    const side = (name: 'above' | 'below') => {
      const clear = this.#read.ambient(max0(height), this.#state.muSun, name).mul(solarLight);
      return byDay(clear, mix(clear, this.grayLight.mul(name === 'above' ? 1 : 0.2), this.#under(height)));
    };
    return { above: side('above'), below: side('below') };
  }

  /**
   * Light on a surface with this normal, klx. `sunShare` and `skyShare`, 0 to 1, say how much of the sun and of the sky
   * the clouds leave.
   */
  irradiance(normal: Color3, height: Float, sunShare: Float = float(1), skyShare: Float = float(1)): Color3 {
    const { above, below } = this.ambient(height);
    const direct = this.clearSunlight(height).mul(normal.dot(this.toSun).max(0)).mul(sunShare);
    const upward = normal.y.mul(0.5).add(0.5);
    return below.mul(upward.oneMinus()).add(above.mul(upward)).mul(skyShare).add(direct);
  }

  /** Air between the camera and a point `distance` m away in a direction, a unit vector. */
  hazeAlong(direction: Color3, distance: Float): Haze {
    const { elevation, cosAzimuth } = skyAngles(direction, this.#heading);
    const { light, transmittance } = readHaze(this.#haze.texture, this.#state.height, elevation, cosAzimuth, distance);
    return { light: byDay(light, mix(light, this.#grayAir().mul(transmittance.oneMinus()), this.#covered)), transmittance };
  }

  /** How much less light the air sends out along a way under the overcast layer than on a clear day, kcd/m², negative. */
  dullAir(direction: Color3, distance: Float): Color3 {
    const { elevation, cosAzimuth } = skyAngles(direction, this.#heading);
    const { light, transmittance } = readHaze(this.#haze.texture, this.#state.height, elevation, cosAzimuth, distance);
    return this.#grayAir().mul(transmittance.oneMinus()).sub(light).mul(this.#covered);
  }

  /** Radiance of endless air that is lit evenly from above and by the ground, kcd/m². */
  #grayAir(): Color3 {
    return this.grayLight.mul(overcast.air / PI);
  }

  /**
   * How much of the light of the air comes from the sun directly, 0 to 1, for a view whose angle to the sun has this cosine: what a
   * shadow takes away. Returns it for a height, m. Has to be called inside `Fn`.
   */
  directShare(cosine: Float): (height: Float) => Float {
    const g = this.#asymmetry;
    const round = cosine.mul(cosine).add(1).toVar();
    const wide = g.mul(g).add(1);
    // `rayleighPhase` and `hazePhase` of sky-model.ts.
    const phases = vec2(round.mul(3 / (16 * PI)), round.mul(3 / (8 * PI)).mul(g.mul(g).oneMinus()).div(g.mul(g).add(2))
      .div(wide.sub(g.mul(cosine).mul(2)).pow(1.5))).toVar();
    const parts = this.#once.map((once) => once.dot(phases).toVar());
    return (height) => {
      const once = directLight.heights.slice(1).reduce<Float>((below, top, i) =>
        mix(below, parts[i + 1] ?? below, height.sub(directLight.heights[i] ?? 0).div(top - (directLight.heights[i] ?? 0)).saturate()), parts[0] ?? float(0));
      const share = once.div(once.add(1));
      return byDay(share, share.mul(this.gray.oneMinus()));
    };
  }

  /** Air between the camera and a point in scene axes. */
  hazeTo(position: Color3): Haze {
    const way = position.sub(cameraPosition);
    const distance = way.length().max(1e-3);
    return this.hazeAlong(way.div(distance), distance);
  }

  /** For `scene.fogNode`: puts the haze over every material whose `fog` is on, which is the default. */
  fog(): Node<'vec4'> {
    const { light, transmittance } = this.hazeTo(positionWorld);
    // The haze belongs to the part of the pixel that the surface covers.
    return vec4(output.rgb.mul(transmittance).add(light), output.a);
  }

  /** Makes an unlit material matte and lit by the sun and the sky: its color becomes the share of the light it reflects. */
  light(material: Material, normal: Color3): void {
    if (!material.colorNode) throw new Error('The material has no colorNode');
    const albedo = vec4(material.colorNode as Node<'vec4'>).rgb;
    material.colorNode = albedo.mul(this.irradiance(normal, positionWorld.y)).div(PI);
  }
}

const max0 = (value: Float) => value.max(0);

function target({ width, height }: { width: number; height: number }): RenderTarget {
  return new RenderTarget(width, height, {
    type: HalfFloatType, minFilter: LinearFilter, magFilter: LinearFilter, depthBuffer: false, generateMipmaps: false,
  });
}

function quad(name: string, color: Node<'vec4'>): QuadMesh {
  const material = new NodeMaterial();
  material.name = name;
  material.fragmentNode = color;
  material.depthTest = false;
  material.depthWrite = false;
  return new QuadMesh(material);
}

/** three.js keeps the color between 0 and 1 and the strength apart. */
function setLight(light: DirectionalLight | HemisphereLight, color: Rgb): void {
  light.intensity = max(...color, 1e-6);
  light.color.setRGB(...color).multiplyScalar(1 / light.intensity);
}
