import {
  AdditiveBlending, DataTexture, Float32BufferAttribute, FloatType, HalfFloatType, InstancedBufferAttribute, InstancedBufferGeometry, Mesh,
  NearestFilter, NodeMaterial, QuadMesh, RenderTarget, RGBAFormat, Vector2, Vector3,
} from 'three/webgpu';
import type { Node, PerspectiveCamera, Texture, WebGPURenderer } from 'three/webgpu';
import {
  attribute, Break, cameraPosition, cameraProjectionMatrix, cameraViewMatrix, exp, float, Fn, If, int, ivec2, Loop, mix, positionGeometry,
  renderGroup, screenCoordinate, smoothstep, textureLoad, uniform, uniformArray, varying, vec2, vec3, vec4,
} from 'three/tsl';
import type { Vec2, Vec3 } from '../atmosphere/types';
import { cloudOptics } from '../config/cloud-drawing';
import { lightningDrawing as config } from '../config/rain';
import { channelPaths } from '../storm/lightning';
import type { ChannelPath } from '../storm/lightning';
import type { Cloud } from './cloud';
import type { LightningLight } from './lightning';
import type { Sky } from './sky';

// The bright channels of lightning, docs/SPEC.md section 10, task 2.7. All points of the lines are in a small texture. A first
// pass finds for each how much cloud and rain is before it, a second one what may be shown of it: a line fades softly into the
// cloud, and what would hang in the air without a connection is left out. The scene gets a small quad for each straight piece.

type Float = Node<'float'>;
type Vector3Node = Node<'vec3'>;

/** Texels for the points, and the most pieces of all channels at the same time. */
const table = { width: 128, height: 64 };
const mostPoints = table.width * table.height;

const clip = (place: Vector3Node) => cameraProjectionMatrix.mul(cameraViewMatrix.mul(vec4(place, 1)));

function dataTexture(): DataTexture {
  const { width, height } = table;
  const texture = new DataTexture(new Float32Array(4 * mostPoints), width, height, RGBAFormat, FloatType);
  texture.minFilter = NearestFilter;
  texture.magFilter = NearestFilter;
  texture.needsUpdate = true;
  return texture;
}

/** The value of a point with this whole number. */
function pointOf(map: Texture, point: Float): Node<'vec4'> {
  const index = int(point.add(0.5));
  return vec4(textureLoad(map, ivec2(index.mod(table.width), index.div(table.width))));
}

/** The part of a line from `from` to `to` whose light reaches a point `aside` from it. Pieces that meet add up to the whole line. */
function lightFrom(from: Float, to: Float, aside: Float, radius: Float): Float {
  // Each point of the line gives (1 - r² / radius²)² at the distance r, and this is the integral over it.
  const open = aside.mul(aside).div(radius.mul(radius)).oneMinus().max(0).toVar();
  const reach = open.sqrt().toVar();
  const upTo = (end: Float) => {
    const x = end.div(radius).clamp(reach.negate(), reach).toVar();
    const square = x.mul(x).toVar();
    return x.mul(open.mul(open).sub(open.mul(square).mul(2 / 3)).add(square.mul(square).div(5)));
  };
  return upTo(to).sub(upTo(from)).mul(15 / 16);
}

export class LightningChannels {
  /** Has to be in the scene, after the cloud. */
  readonly object: Mesh;
  readonly #light: LightningLight;
  readonly #geometry = new InstancedBufferGeometry();
  readonly #pieces = ['pieceFrom', 'pieceTo', 'pieceKind'].map((name) => {
    const part = new InstancedBufferAttribute(new Float32Array(4 * mostPoints), 4);
    this.#geometry.setAttribute(name, part);
    return part;
  });
  /** Place in the scene, m. */
  readonly #places = dataTexture();
  /** The first and the last point of its line, the point of another line where that begins or -1, and m to the next point. */
  readonly #links = dataTexture();
  readonly #seen = pointTarget();       // share of a point that the cloud and the rain let through
  readonly #shown = pointTarget();      // what is drawn of the line and of its glare
  readonly #passes: readonly { readonly quad: QuadMesh; readonly target: RenderTarget }[];
  readonly #count = uniform(0);
  readonly #eye = uniform(new Vector3());
  #isDrawn = false;
  readonly #strengths = Array.from({ length: config.most }, () => new Vector2());
  readonly #strengthNode = uniformArray<'vec2'>(this.#strengths, 'vec2').setGroup(renderGroup);
  readonly #white = uniform(1).setGroup(renderGroup); // kcd/m²
  readonly #size = uniform(new Vector2(1, 1));
  #slots = '';

  constructor(light: LightningLight, cloud: Cloud, sky: Sky) {
    this.#light = light;
    this.#geometry.setAttribute('position', new Float32BufferAttribute([0, -1, 0, 1, -1, 0, 1, 1, 0, 0, 1, 0], 3));
    this.#geometry.setIndex([0, 1, 2, 0, 2, 3]);
    this.#geometry.instanceCount = 0;
    this.#passes = [
      { quad: this.#createPass('lightning behind the cloud', (point) => vec4(this.#through(cloud, point), 0, 0, 1)), target: this.#seen },
      { quad: this.#createPass('lightning that is shown', (point) => vec4(this.#connected(point), 0, 1)), target: this.#shown },
    ];
    this.object = new Mesh(this.#geometry, this.#createMaterial(cloud, sky));
    this.object.name = 'lightning';
    this.object.frustumCulled = false;
    this.object.visible = false;
  }

  /** Call after `LightningLight.update`. `origin` as in `StormNodes.update`. */
  update(renderer: WebGPURenderer, camera: PerspectiveCamera, seed: number, origin: Vec2): void {
    const { shown } = this.#light;
    renderer.getDrawingBufferSize(this.#size.value);
    if (camera.position.distanceTo(this.#eye.value) > config.cover.moved) {
      this.#eye.value.copy(camera.position);
      this.#isDrawn = false;
    }
    this.#white.value = 1 / renderer.toneMappingExposure;
    this.object.visible = shown.length > 0;
    const slots = `${seed} ${origin.join()} ${shown.map(({ flash }) => flash.slot).join()}`;
    if (slots !== this.#slots && shown.length > 0) {
      this.#slots = slots;
      this.#isDrawn = false;
      this.#setPaths(shown.map(({ flash }) => channelPaths(seed, flash)), ([east, north, up]) => [east - origin[0], up, origin[1] - north]);
    }
    for (const [i, value] of this.#strengths.entries()) value.set(shown[i]?.channel ?? 0, shown[i]?.first ?? 0);
  }

  /**
   * Draws the two tables, if the flashes or the camera are others. Call it before the scene is drawn. Not in every frame, because
   * all corners of the scene wait for a pass that one of them reads: that costs more than the pass, and cloud moves little in a flash.
   */
  render(renderer: WebGPURenderer): void {
    if (!this.object.visible || this.#isDrawn) return;
    this.#isDrawn = true;
    const previous = renderer.getRenderTarget();
    for (const { quad, target } of this.#passes) {
      renderer.setRenderTarget(target);
      quad.render(renderer);
    }
    renderer.setRenderTarget(previous);
  }

  /** As `Sky.startOver`. */
  startOver(): void {
    this.#isDrawn = false;
  }

  #setPaths(flashes: readonly (readonly ChannelPath[])[], toScene: (place: Vec3) => Vec3): void {
    const [from, to, kind] = this.#pieces;
    if (!from || !to || !kind) return;
    let [point, piece] = [0, 0];
    for (const [flash, paths] of flashes.entries()) {
      const starts: number[] = [];
      for (const { points, strengths, parent, at } of paths) {
        if (point + points.length > mostPoints) break;
        const [first, last] = [point, point + points.length - 1];
        starts.push(first);
        const places = points.map(toScene);
        for (const [i, place] of places.entries()) {
          const beside = places[i + 1] ?? places[i - 1] ?? place;
          const spacing = Math.max(Math.hypot(beside[0] - place[0], beside[1] - place[1], beside[2] - place[2]), 0.1);
          (this.#places.image.data as Float32Array).set(place, 4 * point);
          (this.#links.image.data as Float32Array).set([first, last, parent < 0 ? -1 : (starts[parent] ?? 0) + at, spacing], 4 * point);
          const next = places[i + 1];
          if (next) {
            from.array.set([...place, strengths[i] ?? 0], 4 * piece);
            to.array.set([...next, strengths[i + 1] ?? 0], 4 * piece);
            kind.array.set([point, parent < 0 ? 0 : 1, flash, 0], 4 * piece);
            piece++;
          }
          point++;
        }
      }
    }
    this.#count.value = point;
    this.#geometry.instanceCount = piece;
    for (const changed of [...this.#pieces, this.#places, this.#links]) changed.needsUpdate = true;
  }

  #createPass(name: string, value: (point: Float) => Node<'vec4'>): QuadMesh {
    const material = new NodeMaterial();
    material.name = name;
    material.depthTest = false;
    material.depthWrite = false;
    material.fragmentNode = Fn(() => {
      const cell = screenCoordinate.xy.floor();
      const point = cell.y.mul(table.width).add(cell.x).toVar();
      const result = vec4(0, 0, 0, 1).toVar();
      If(point.lessThan(this.#count), () => { result.assign(value(point)); });
      return result;
    })();
    return new QuadMesh(material);
  }

  /** What cloud and rain leave of a point on the way to the camera. */
  #through({ nodes, rain }: Cloud, point: Float): Float {
    const { steps } = config.cover;
    const eye = nodes.placeOf(this.#eye).toVar();
    const way = nodes.placeOf(pointOf(this.#places, point).xyz).sub(eye).toVar();
    const length = way.length().max(1).toVar();
    const direction = way.div(length).toVar();
    const [cloudy, rainy] = [float(0).toVar(), float(0).toVar()]; // optical thickness
    const t = float(0).toVar();
    const least = length.div(steps).toVar();
    Loop({ start: int(0), end: int(steps), type: 'int', condition: '<' }, () => {
      If(t.greaterThanEqual(length).or(cloudy.greaterThan(8)), () => { Break(); });
      const step = least.min(length.sub(t)).toVar();
      const place = eye.add(direction.mul(t.add(step.mul(0.5)))).toVar();
      const shape = nodes.shapeAt(place);
      If(shape.clear.lessThan(step), () => {
        const density = nodes.densityFrom(nodes.surfaceAt(place, shape), shape, step.min(150));
        cloudy.addAssign(density.mul(cloudOptics.extinction).mul(step));
      });
      if (rain) rainy.addAssign(rain.extinctionAt(place).mul(step));
      t.addAssign(step);
    });
    // The line is much brighter than white, and rain has to hide all of that before it gets paler.
    return exp(cloudy.negate()).mul(exp(rainy.negate()).mul(config.channel.excess).min(1));
  }

  /** What is drawn of a point: the line itself in `x`, its glare in `y`. */
  #connected(point: Float): Node<'vec2'> {
    const { softness, visible } = config.cover;
    const seen = (at: Float) => pointOf(this.#seen.texture, at).x;
    /** Mean of what is seen of the points between two numbers. */
    const mean = (from: Float, to: Float, samples: number) =>
      Array.from({ length: samples }, (_, i) => seen(mix(from, to, i / (samples - 1)).round())).reduce((sum, x) => sum.add(x)).div(samples);
    const around = (at: Float, { x: first, y: last, w: spacing }: Node<'vec4'>, reach: number, samples: number) => {
      const half = float(reach / 2).div(spacing).toVar();
      return mean(at.sub(half).max(first), at.add(half).min(last), samples);
    };
    const own = pointOf(this.#links, point).toVar();
    const soft = around(point, own, softness, 7).toVar();

    // From here back to the main channel. A branch is there as far as its way from there can be seen.
    const connection = float(1).toVar();
    const at = point.toVar();
    Loop({ start: int(0), end: int(3), type: 'int', condition: '<' }, () => {
      const line = pointOf(this.#links, at).toVar();
      If(line.z.lessThan(0), () => {
        connection.mulAssign(smoothstep(0.2, 0.6, around(at, line, visible, 9)));
        Break();
      });
      connection.mulAssign(smoothstep(0.5, 0.9, mean(line.x, at, 8)));
      at.assign(line.z);
      connection.mulAssign(smoothstep(0.2, 0.7, around(at, pointOf(this.#links, at).toVar(), softness, 5)));
    });
    return vec2(seen(point).mul(smoothstep(0.4, 0.95, soft)), smoothstep(0.1, 0.9, soft)).mul(connection);
  }

  #createMaterial(cloud: Cloud, sky: Sky): NodeMaterial {
    const { brightness, width, pixels, paling, glare, glaring } = config.channel;
    const material = new NodeMaterial();
    material.name = 'lightning';
    material.fog = false;
    material.transparent = true;
    material.depthWrite = false;
    material.blending = AdditiveBlending;

    const [from, to, kind] = [attribute<'vec4'>('pieceFrom', 'vec4'), attribute<'vec4'>('pieceTo', 'vec4'), attribute<'vec4'>('pieceKind', 'vec4')];
    const end = positionGeometry.x;
    const here = mix(from.xyz, to.xyz, end);
    const distance = here.sub(cameraPosition).length();
    const rows = this.#size.y.div(1080);

    // Half the width of the line on the screen, pixels. Where it would be thinner than `pixels` it gets paler instead.
    const seen = float(width / 2).mul(cameraProjectionMatrix.mul(vec4(0, 1, 0, 0)).y).mul(this.#size.y).div(2)
      .div(from.xyz.add(to.xyz).div(2).sub(cameraPosition).length().max(1)).toVar();
    const [atStart, atEnd] = [pointOf(this.#shown.texture, kind.x).xy.toVar(), pointOf(this.#shown.texture, kind.x.add(1)).xy.toVar()];
    const strongest = from.w.max(to.w).mul(atStart.max(atEnd).x.greaterThan(0.002).select(float(1), 0)).toVar(); // 0 where the cloud hides it
    const core = seen.max(rows.mul(pixels)).toVar();
    const glareRadius = strongest.greaterThan(glaring).select(core.mul(glare.widths).max(rows.mul(glare.radius)), core).toVar();

    const strength = vec2(this.#strengthNode.element(int(kind.z)));
    const air = sky.hazeTo(here).transmittance;
    const flash = mix(strength.x, strength.y, kind.y).mul(mix(from.w, to.w, end)).mul(seen.div(core).pow(paling));
    const color = varying(air.mul(vec3(...config.color)).mul(flash).mul(this.#white).mul(brightness));
    const shares = varying(mix(atStart, atEnd, end));

    // The corners are projected here and get w = 1, so everything changes evenly over the screen.
    const [a, b] = [clip(from.xyz).toVar(), clip(to.xyz).toVar()];
    const half = this.#size.mul(0.5);
    const [p, q] = [a.xyz.div(a.w.max(1e-3)).toVar(), b.xyz.div(b.w.max(1e-3)).toVar()];
    const way = q.xy.sub(p.xy).mul(half).toVar();
    const length = way.length().toVar();
    const unit = length.greaterThan(1e-3).select(way.div(length.max(1e-3)), vec2(1, 0)).toVar();
    material.vertexNode = Fn(() => {
      const beyond = unit.mul(end.mul(2).sub(1)).add(vec2(unit.y.negate(), unit.x).mul(positionGeometry.y)).mul(glareRadius);
      const own = mix(p, q, end).toVar();
      const isShown = a.w.min(b.w).greaterThan(1).and(strongest.greaterThan(0));
      return isShown.select(vec4(own.xy.add(beyond.div(half)), own.z, 1), vec4(0, 0, -2, 1)); // not what is behind the camera
    })();
    const [radius, wide, pieceLength] = [varying(core), varying(glareRadius), varying(length)];
    const along = varying(mix(glareRadius.negate(), length.add(glareRadius), end));
    const aside = varying(positionGeometry.y.mul(glareRadius)).abs();
    material.fragmentNode = Fn(() => {
      const [start, stop] = [along.negate().toVar(), pieceLength.sub(along).toVar()];
      const light = lightFrom(start, stop, aside, radius).mul(shares.x).toVar();
      If(wide.greaterThan(radius.mul(1.01)), () => {
        const [near, far] = [wide.mul(glare.near), wide].map((reach) => lightFrom(start, stop, aside, reach));
        light.addAssign((near ?? float(0)).mul(glare.shares[0]).add((far ?? float(0)).mul(glare.shares[1])).mul(shares.y));
      });
      return vec4(color.mul(light).mul(cloud.throughTornado(varying(distance))), 1);
    })();
    return material;
  }
}

function pointTarget(): RenderTarget {
  return new RenderTarget(table.width, table.height, {
    type: HalfFloatType, minFilter: NearestFilter, magFilter: NearestFilter, depthBuffer: false,
  });
}
