import { dayIndices } from '../atmosphere/indices';
import type { Vec3 } from '../atmosphere/types';
import { precipitationMap } from '../config/precipitation';
import { createPhases } from './phases';
import { advanceMap, createPrecipitationField, finishMap, readMap, startMap } from './precipitation';
import type { MapJob } from './precipitation';
import { bandFactor, bandsAt } from './rain-bands';
import type { CreateStorm, Precipitation, StormState } from './types';
import { createWindField, pressureDeficitAt, windAt, windFrame } from './wind';

const stepsPerMap = precipitationMap.interval * 10;

/**
 * The whole storm. The same sounding and seed give the same storm, whatever is asked of it and in which order.
 *
 * Rain and hail are a blend of the maps before and after the present time. Maps are computed only while somebody asks for
 * precipitation: the first question computes two of them at once, and then every `step` computes a small part of the next.
 */
export const createStorm: CreateStorm = (sounding, seed, wrapped = false) => {
  const indices = dayIndices(sounding);
  const windField = createWindField(sounding, seed);
  const precipitationField = createPrecipitationField(sounding, indices, windField, seed, wrapped);
  const phases = createPhases(indices, seed);

  // The same course of events, ahead of the storm: a map is needed before its time comes.
  const ahead = createPhases(indices, seed);
  const mapStates = [ahead.state()]; // at the time of every map so far
  const jobs = new Map<number, MapJob>();

  let steps = 0;
  let state: StormState = phases.state();
  let frame = windFrame(windField, state);
  let asked = false; // for precipitation since the last map

  function mapJob(number: number): MapJob {
    while (mapStates.length <= number) {
      for (let i = 0; i < stepsPerMap; i++) ahead.step(0.1);
      mapStates.push(ahead.state());
    }
    const mapState = mapStates[number];
    if (!mapState) throw new RangeError(`There is no map ${number}.`);
    const job = jobs.get(number) ?? startMap(precipitationField, mapState);
    jobs.set(number, job);
    return job;
  }

  function precipitation(): Precipitation {
    asked = true;
    const minute = Math.floor(steps / stepsPerMap);
    return {
      minute,
      share: steps / stepsPerMap - minute,
      before: finishMap(mapJob(minute)),
      after: finishMap(mapJob(minute + 1)),
    };
  }

  return {
    indices,

    step(dt) {
      phases.step(dt);
      steps++;
      state = phases.state();
      frame = windFrame(windField, state);
      const current = Math.floor(steps / stepsPerMap);
      if (steps % stepsPerMap === 0) {
        for (const number of jobs.keys()) if (number < current) jobs.delete(number);
        asked = false;
      }
      if (asked) advanceMap(mapJob(current + 2));
    },

    state: () => state,
    windAt: (p, out) => windAt(frame, p, out),
    pressureDeficitAt: (p) => pressureDeficitAt(frame, p),

    precipAt([east, north, up]) {
      const { share, before, after } = precipitation();
      const p: Vec3 = [east - state.pos[0], north - state.pos[1], up];
      const mix = (from: number, to: number) => from + (to - from) * share;
      return {
        rain: mix(readMap(before.rain, p), readMap(after.rain, p)) * bandFactor(bandsAt(wrapped, state), p[0], p[1]),
        hail: mix(readMap(before.hail, p), readMap(after.hail, p)),
      };
    },

    precipitation,
  };
};
