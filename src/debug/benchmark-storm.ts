import type { Vec2 } from '../atmosphere/types';
import { flightStorm as config } from '../config/benchmark';
import { stateBetween } from '../storm/moment';
import type { MapPair, StormMoment, StormRun } from '../storm/moment';
import { stepsPerSecond } from '../storm/phases';
import { Playback, stepsPerPair } from '../storm/playback';
import type { StormState } from '../storm/types';

export interface FlightMoment {
  readonly moment: StormMoment;
  /** The point of the storm that lies at the zero point of the scene. */
  readonly origin: Vec2;
}

/**
 * Calculates the storm of the benchmark for a flight of `duration` s before it begins. The returned function gives the moment
 * at a share of the flight, 0..1. In the scene the storm comes from a worker, but then a frame would show whatever has
 * arrived, and runs would differ.
 */
export function recordFlightStorm(duration: number): (share: number) => FlightMoment {
  const first = Math.floor(config.start * stepsPerSecond);
  const last = Math.ceil((config.start + duration) * stepsPerSecond);
  const runs: StormRun[] = [];
  const pairs: MapPair[] = [];
  const states: StormState[] = [];
  const playback = new Playback((answer) => {
    if ('run' in answer) runs.push(answer.run);
    else if ('maps' in answer) pairs.push(answer.maps);
    else states.push(...answer.states);
  });
  playback.ask({ jump: 1, from: first, until: last, start: config });
  playback.run(() => false);

  const [run] = runs;
  const tornado = states[0]?.tornado;
  if (!run || !tornado) throw new Error('The storm of the benchmark has no tornado at its start.');
  const origin: Vec2 = [tornado.pos[0] - config.tornado[0], tornado.pos[1] - config.tornado[1]];

  return (share) => {
    const clock = first + share * (last - first);
    const step = Math.min(Math.floor(clock), last - 1);
    const minute = Math.floor(step / stepsPerPair);
    const state = states[step - first];
    const next = states[step - first + 1];
    const maps = pairs.find((pair) => pair.minute === minute);
    if (!state || !next || !maps) throw new Error('The storm of the benchmark was not calculated for this moment.');
    return { moment: { run, state: stateBetween(state, next, clock - step), maps, mapShare: clock / stepsPerPair - minute }, origin };
  };
}
