import type { DayIndices, Sounding, Vec2, Vec3 } from '../atmosphere/types';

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

export interface StormSim {
  readonly indices: DayIndices;
  step(dt: number): void;       // dt is always 0.1 s
  state(): StormState;
  windAt(p: Vec3, out: Float64Array): void;   // wind relative to the ground
  pressureDeficitAt(p: Vec3): number;         // Pa
  precipAt(p: Vec3): { rain: number; hail: number };   // mm/h; diameter, mm
}

// A type rather than `declare function`, which would let callers import a value that does not exist yet.
export type CreateStorm = (sounding: Sounding, seed: number) => StormSim;
