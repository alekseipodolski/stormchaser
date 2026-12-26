import type { DayIndices, Sounding, Vec2, Vec3 } from '../atmosphere/types';
import type { PrecipitationMap } from './precipitation';

export type Phase = 'tower' | 'organizing' | 'rfd' | 'tornado' | 'rope' | 'decay';

export interface TornadoState {
  pos: Vec2;                    // point at the ground
  topOffset: Vec2;              // offset of the top relative to the bottom
  vm: number;                   // max tangential speed, m/s
  rm: number;                   // its radius, m
  base: number;                 // base height under the mesocyclone, m
}

export interface StormState {
  time: number;                 // s from scenario start
  phase: Phase;
  phaseProgress: number;        // 0..1
  cycle: number;                // 0 for the first mesocyclone, 1 for the next one
  pos: Vec2;                    // mesocyclone center
  motion: Vec2;                 // velocity of pos and of the tornado, m/s
  mesoV: number; mesoR: number; // max tangential speed, m/s; its radius, m
  rfd: number;                  // 0..1
  tornado: TornadoState | null;
}

/** Rain and hail around the storm at one moment: a linear blend of the maps at two full minutes, read with `readMap`. */
export interface Precipitation {
  readonly minute: number;      // of the map `before`; `after` belongs to the next one
  readonly share: number;       // of `after`, 0 to less than 1
  readonly before: PrecipitationMap;  // complete, and the storm still uses it: do not change it
  readonly after: PrecipitationMap;
}

export interface StormSim {
  readonly indices: DayIndices;
  step(dt: number): void;       // dt is always 0.1 s
  state(): StormState;
  windAt(p: Vec3, out: Float64Array): void;   // wind relative to the ground
  pressureDeficitAt(p: Vec3): number;         // Pa
  precipAt(p: Vec3): { rain: number; hail: number };   // mm/h; diameter, mm
  precipitation(): Precipitation;             // the maps that precipAt reads, for the GPU, without the bands of rain-bands.ts
}

// A type rather than `declare function`, which would let callers import a value that does not exist yet.
// `wrapped`: the tornado is wrapped in rain. false without it.
export type CreateStorm = (sounding: Sounding, seed: number, wrapped?: boolean) => StormSim;
