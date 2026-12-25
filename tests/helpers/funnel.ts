import { generateSounding } from '../../src/atmosphere/hodograph';
import { dayIndices } from '../../src/atmosphere/indices';
import type { Vec3 } from '../../src/atmosphere/types';
import { hodographs } from '../../src/config/day';
import { cloudFrame, createCloudField } from '../../src/storm/cloud';
import { funnelFrame } from '../../src/storm/funnel';
import type { FunnelFrame } from '../../src/storm/funnel';
import { createPrecipitationField } from '../../src/storm/precipitation';
import type { StormState } from '../../src/storm/types';
import { axisAt, createWindField, windFrame } from '../../src/storm/wind';

/** What the funnel needs of a run: as in `createStormRun`, without the cumulus and the cirrus, which take most of its time. */
export const runOf = (day: keyof typeof hodographs, qv0: number, seed: number) => {
  const sounding = generateSounding({ qv0, hodograph: hodographs[day] });
  const indices = dayIndices(sounding);
  const wind = createWindField(sounding, seed);
  return { indices, seed, wind, cloud: createCloudField(sounding, indices, createPrecipitationField(sounding, indices, wind, seed), seed) };
};
export type Run = ReturnType<typeof runOf>;

export const frameOf = (run: Run, state: StormState) => funnelFrame(cloudFrame(run.cloud, state), windFrame(run.wind, state), state);

/** The place at a distance to the east of the axis. */
export const beside = ({ foot, top, bend, base }: FunnelFrame, r: number, z: number): Vec3 =>
  [foot[0] + axisAt(z, base, top[0], bend[0]) + r, foot[1] + axisAt(z, base, top[1], bend[1]), z];
