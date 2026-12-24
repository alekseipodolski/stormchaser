import type { Vec2, Vec3 } from '../atmosphere/types';
import { radialScale, reflectivityScale, viewer as config, windScale } from '../config/viewer';
import type { StormSim, StormState } from '../storm/types';
import { bandChannels, bandOf } from './color-scale';
import { toGround } from './map-view';
import type { MapView } from './map-view';
import { reflectivity } from '../storm/reflectivity';

export const layerScales = { reflectivity: reflectivityScale, wind: windScale, radial: radialScale };
export type Layer = keyof typeof layerScales;

/** What the values on the map mean. */
export interface Sampling {
  readonly layer: Layer | null;
  readonly height: number;          // m
  readonly stormRelative: boolean;  // the wind without the motion of the storm
  readonly radar: Vec2;
}

/** The wind at `p` in the chosen frame, m/s east, north and up. */
export function sampleWind(storm: StormSim, { motion }: StormState, { stormRelative }: Sampling, p: Vec3, out: Float64Array): void {
  storm.windAt(p, out);
  if (!stormRelative) return;
  out[0] = (out[0] ?? NaN) - motion[0];
  out[1] = (out[1] ?? NaN) - motion[1];
}

/** The part of a wind along the line from the radar, m/s. Positive is away from it. */
export function radialVelocity(radar: Vec2, [east, north]: Vec3, wind: Float64Array): number {
  const x = east - radar[0];
  const y = north - radar[1];
  return ((wind[0] ?? NaN) * x + (wind[1] ?? NaN) * y) / Math.hypot(x, y);
}

const wind = new Float64Array(3);

function sample(storm: StormSim, state: StormState, sampling: Sampling, layer: Layer, p: Vec3): number {
  if (layer === 'reflectivity') {
    const { rain, hail } = storm.precipAt(p);
    return reflectivity(rain, hail);
  }
  sampleWind(storm, state, sampling, p, wind);
  return layer === 'wind' ? Math.hypot(wind[0] ?? NaN, wind[1] ?? NaN) : radialVelocity(sampling.radar, p, wind);
}

/** The colored layer for one view of the storm at one moment. It is computed row by row, so the page stays responsive. */
export class LayerImage {
  readonly #image: ImageData;
  readonly #row: () => void;
  readonly #rows: number;
  #done = 0;

  /** The storm must not step until `run` returns true. */
  constructor(storm: StormSim, state: StormState, sampling: Sampling, layer: Layer, view: MapView) {
    const { cell } = config;
    const columns = Math.ceil(view.width / cell);
    this.#rows = Math.ceil(view.height / cell);
    this.#image = new ImageData(columns, this.#rows);
    const scale = layerScales[layer];
    const channels = bandChannels(scale);
    this.#row = () => {
      const { data } = this.#image;
      for (let column = 0; column < columns; column++) {
        const [east, north] = toGround(view, (column + 0.5) * cell, (this.#done + 0.5) * cell);
        const band = bandOf(scale, sample(storm, state, sampling, layer, [east, north, sampling.height]));
        if (band < 0) continue;
        const pixel = 4 * (this.#done * columns + column);
        data.set(channels.subarray(3 * band, 3 * band + 3), pixel);
        data[pixel + 3] = 255;
      }
      this.#done++;
    };
  }

  run(isLate: () => boolean): boolean {
    while (this.#done < this.#rows) {
      this.#row();
      if (isLate()) break;
    }
    return this.#done === this.#rows;
  }

  /** Puts the finished layer on a canvas, one pixel for each value. */
  paint(canvas: HTMLCanvasElement): void {
    canvas.width = this.#image.width;
    canvas.height = this.#image.height;
    canvas.getContext('2d')?.putImageData(this.#image, 0, 0);
  }
}
