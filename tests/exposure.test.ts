import { Vector3 } from 'three/webgpu';
import { describe, expect, it } from 'bun:test';
import { generateSounding } from '../src/atmosphere/hodograph';
import { dayIndices } from '../src/atmosphere/indices';
import type { Vec2, Vec3 } from '../src/atmosphere/types';
import { cloudOptics } from '../src/config/cloud-drawing';
import { startDay } from '../src/config/day';
import { opening as config, startTime } from '../src/config/sky';
import { Cloud } from '../src/render/cloud';
import { directions, reflection } from '../src/render/cloud-light';
import { toScene } from '../src/render/coordinates';
import { Adaptation, Exposure, lightShare, openingFor } from '../src/render/exposure';
import type { Surroundings } from '../src/render/exposure';
import { Sky } from '../src/render/sky';
import { cloudAt, cloudFrame } from '../src/storm/cloud';
import type { CloudFrame } from '../src/storm/cloud';
import type { StormMoment } from '../src/storm/moment';
import { createPhases } from '../src/storm/phases';
import { createStormRun } from '../src/storm/playback';
import type { StormState } from '../src/storm/types';

// The storm of the page: seed 1, the day of src/config/day.ts. When these limits were written down, a first measurement had
// already given the light and the opening at 13 places, among them those of `underStorm` and the one 40 km away, and its
// agreement with the sum there. How fast the opening changes, and the adaptation, had not been measured.

const sounding = generateSounding(startDay);
const run = createStormRun(sounding, dayIndices(sounding), 1);
/** The state in every second. */
const states: StormState[] = [];
const phases = createPhases(run.indices, 1);
for (let step = 0; step <= 36_000; step++) {
  if (step % 10 === 0) states.push(phases.state());
  phases.step(0.1);
}
const stateAt = (time: number) => {
  const state = states[time];
  if (!state) throw new Error(`There is no state at ${time} s.`);
  return state;
};
const frameAt = (time: number) => cloudFrame(run.cloud, stateAt(time));

const afternoon = new Sky(startTime);
const night = new Sky({ ...startTime, hour: 23.5 });
const skies = [
  ['afternoon', afternoon], ['noon', new Sky({ ...startTime, hour: 13.5 })], ['sunset', new Sky({ ...startTime, hour: 20.5 })],
  ['dusk', new Sky({ ...startTime, hour: 20.9 })], ['night', night],
] as const;
function lightAt(frame: CloudFrame, place: Vec3, sky = afternoon) {
  const share = lightShare(frame, place, sky.sun, sky.daylight.sunPart);
  return { share, opening: openingFor(share, sky.daylight.level) };
}

/** Largest change from one value to the next, as a logarithm: 0.03 is 3%. */
const largestStep = (values: readonly number[]) => values.reduce((most, value, i) =>
  Math.max(most, i === 0 ? 0 : Math.abs(Math.log(value / (values[i - 1] ?? NaN)))), 0);

// Since the storm has a neck under its anvil (fdea31a) it is narrower, and two of the first places, 6 km southeast of the mesocyclone, lay near its edge.
// These lie deeper under it: halfway from the mesocyclone to the heaviest rain, 2.8 km southeast of the mesocyclone, and the third of the first places.
// They were chosen after a measurement, the limits are the first ones. They do not hold everywhere: at 640 s the opening reaches 5.7 in the darkest
// places, as it did before the neck.
const underStorm = [
  { time: 1230, place: [12_922, 14_233, 2] }, { time: 640, place: [8254, 1556, 2] }, { time: 1230, place: [14_000, 4000, 2] },
] as const;

describe('the light under the cloud', () => {
  it('agrees with a sum of the density in steps of 50 m', () => {
    const { sun: { azimuth, apparentElevation }, daylight: { sunPart } } = afternoon;
    const flat = Math.cos(apparentElevation);
    const toSun = { x: Math.sin(azimuth) * flat, y: Math.cos(azimuth) * flat, up: Math.sin(apparentElevation) };
    const frame = frameAt(1230);
    const [x0, y0] = frame.pos;
    const passed = (east: number, north: number, { x, y, up }: typeof toSun) => {
      let sum = 0;
      for (let way = 25; way * up < 16_000; way += 50) sum += cloudAt(frame, [east + x * way, north + y * way, up * way]);
      return 1 / (1 + reflection * cloudOptics.extinction * 50 * sum);
    };
    const differences = Array.from({ length: 20 }, (_, i) => {
      const [east, north] = [x0 + 2000 * i, y0 - 1000 * i];
      const sky = directions.reduce((sum, direction) => sum + direction.share * passed(east, north, direction), 0);
      const expected = sunPart * passed(east, north, toSun) + (1 - sunPart) * sky;
      return Math.abs(lightAt(frame, [east, north, 2]).share - expected);
    });
    expect(differences.reduce((sum, value) => sum + value) / differences.length).toBeLessThan(0.05);
  });

  it('opens the exposure by one to two stops under the storm, and it stays darker than outside', () => {
    for (const { time, place } of underStorm) {
      const { share, opening } = lightAt(frameAt(time), place);
      expect(opening).toBeGreaterThan(2);
      expect(opening).toBeLessThan(4);
      expect(share * opening).toBeGreaterThan(0.1);
      expect(share * opening).toBeLessThan(0.5);
    }
  });

  it('is never brighter than a clear day, at any height and time of day', () => {
    const frame = frameAt(1230);
    const [east, north] = frame.pos;
    for (const [name, sky] of skies) {
      for (const [x, y] of [[0, 0], [5000, -4000], [15_000, 5000], [60_000, 10_000]] as const) {
        for (let up = 2; up < 20_000; up += 1000) {
          const { share, opening } = lightAt(frame, [east + x, north + y, up], sky);
          expect(opening, `${name}, ${x} ${y} ${up}`).toBeGreaterThanOrEqual(1);
          expect(share * opening, `${name}, ${x} ${y} ${up}`).toBeLessThanOrEqual(1);
        }
        expect(lightAt(frame, [east + x, north + y, 20_000], sky).opening).toBe(1);
      }
    }
  });

  it('leaves the picture outside the shadow as it is', () => {
    const frame = frameAt(1230);
    for (const [name, sky] of skies) expect(lightAt(frame, [40_304, -21_450, 2], sky).opening, name).toBe(1);
    expect(lightAt(frame, [35, -20, 25]).opening).toBe(1);
  });

  it('stays dark at night', () => {
    expect(lightAt(frameAt(1230), underStorm[0].place, night).opening).toBe(1);
  });

  it('changes by less than 3% in 30 m on the way under the storm, and by less than 10% in 50 m up through the cloud', () => {
    const frame = frameAt(1230);
    const [east, north] = frame.pos;
    const step = 30 / Math.SQRT2;
    const way = Array.from({ length: 1886 }, (_, i) => lightAt(frame, [east + 40_000 - step * i, north - 40_000 + step * i, 2]).opening);
    expect(way[0]).toBe(1);
    expect(Math.max(...way)).toBeGreaterThan(2);
    expect(largestStep(way)).toBeLessThan(0.03);
    const climb = Array.from({ length: 400 }, (_, i) => lightAt(frame, [east + 2000, north, 2 + 50 * i]).opening);
    expect(climb.at(-1)).toBe(1);
    expect(largestStep(climb)).toBeLessThan(0.1);
  });

  it('changes by less than 3% in a second while the storm passes over', () => {
    const openings = states.slice(300, 3600).map((state) => lightAt(cloudFrame(run.cloud, state), [16_262, 2591, 2]).opening);
    expect(Math.max(...openings)).toBeGreaterThan(2);
    expect(largestStep(openings)).toBeLessThan(0.03);
  });
});

const start: Surroundings = { run, time: 1000, place: [0, 0, 2], sun: afternoon.sun };
const after = (seconds: number, change: Partial<Surroundings> = {}): Surroundings => ({ ...start, time: start.time + seconds, ...change });
const target = (time: number) => 2 + Math.sin(time / 20);
/** The opening at the end of 120 s of the storm with frames that are `step` s of the storm apart. */
const play = (step: number) => {
  const adaptation = new Adaptation();
  let value = NaN;
  for (let time = 0; time <= 120; time += step) value = adaptation.follow(target(time), after(time), 1 / 64);
  return value;
};

describe('the adaptation', () => {
  it('has the right value in the first frame', () => {
    expect(new Adaptation().follow(3, start, 0)).toBe(3);
  });

  it('follows the light with a delay, faster toward the light', () => {
    for (const [from, to, time] of [[1, 3, config.time.toDark], [3, 1, config.time.toLight]] as const) {
      const adaptation = new Adaptation();
      const values = [adaptation.follow(from, start, 0)];
      for (let i = 1; i <= 60 * time; i++) values.push(adaptation.follow(to, after(i / 60), 1 / 60));
      expect(Math.log((values.at(-1) ?? NaN) / from) / Math.log(to / from)).toBeCloseTo(1 - Math.exp(-1), 6);
      expect(largestStep(values)).toBeLessThan(0.02);
    }
  });

  it('gives the same at every speed of the storm', () => {
    for (const step of [1 / 8, 1 / 4, 1 / 2]) expect(Math.abs(play(step) / play(1 / 64) - 1)).toBeLessThan(0.02);
  });

  it('goes on while the clock runs', () => {
    for (const speed of [1, 60]) {
      const adaptation = new Adaptation();
      adaptation.follow(1, start, 0);
      const { sun } = new Sky({ ...startTime, hour: startTime.hour + speed / 60 / 3600 });
      expect(adaptation.follow(3, after(1 / 60, { sun }), 1 / 60), `${speed}`).toBeLessThan(1.1);
    }
  });

  it('begins anew after a jump and while the storm stands still', () => {
    for (const now of [
      after(config.jumpTime + 1), after(-1), after(0), after(1, { run: { ...run } }), after(1, { sun: night.sun }),
      after(1, { place: [0, config.jumpDistance + 1, 2] }),
    ]) {
      const adaptation = new Adaptation();
      adaptation.follow(1, start, 0);
      expect(adaptation.follow(3, now, 1 / 60)).toBe(3);
    }
  });
});

const camera = (place: Vec3) => toScene(place, new Vector3());
const momentAt = (time: number) => ({ run, state: stateAt(time), maps: { minute: 0, data: new Uint16Array() }, mapShare: 0 }) as unknown as StormMoment;

describe('the exposure of the picture', () => {
  it('is that of the clear day without a cloud, before the storm has come, and outside the shadow', () => {
    const cloud = new Cloud(afternoon);
    expect(new Exposure(afternoon, null).follow(camera(underStorm[0].place), 0)).toBe(afternoon.exposure);
    expect(new Exposure(afternoon, cloud).follow(camera(underStorm[0].place), 0)).toBe(afternoon.exposure);
    cloud.show(momentAt(1230));
    expect(new Exposure(afternoon, cloud).follow(camera([40_304, -21_450, 2]), 0)).toBe(afternoon.exposure);
  });

  it('opens under the storm, wherever the zero point of the scene lies', () => {
    const cloud = new Cloud(afternoon);
    const exposure = new Exposure(afternoon, cloud);
    const [{ time, place: [east, north, up] }] = underStorm;
    const expected = afternoon.exposure * lightAt(frameAt(time), [east, north, up]).opening;
    for (const origin of [[0, 0], [5000, -3000]] as Vec2[]) {
      cloud.show(momentAt(time), origin);
      expect(exposure.follow(camera([east - origin[0], north - origin[1], up]), 1 / 60)).toBeCloseTo(expected, 12);
    }
  });
});
