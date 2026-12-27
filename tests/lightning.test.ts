import { describe, expect, it } from 'vitest';
import { generateSounding } from '../src/atmosphere/hodograph';
import { dayIndices } from '../src/atmosphere/indices';
import type { Vec3 } from '../src/atmosphere/types';
import { hodographs } from '../src/config/day';
import { flashLight, flashRate } from '../src/config/lightning';
import { lightningDrawing, rainShafts } from '../src/config/rain';
import { parseFlashStrands } from '../src/debug/flash-fields';
import { shareOfStrand } from '../src/render/lightning';
import { cloudAt, cloudFrame, createCloudField } from '../src/storm/cloud';
import { createCloudNoise, noiseChannels, noiseSize, readCloudNoise } from '../src/storm/cloud-noise';
import { channelOf, createLightning, lightOf, longestFlash, rateFor } from '../src/storm/lightning';
import type { Flash } from '../src/storm/lightning';
import { createPhases, stepsPerSecond } from '../src/storm/phases';
import { createPrecipitationField } from '../src/storm/precipitation';
import { createRandom, streams } from '../src/storm/random';
import type { StormState } from '../src/storm/types';
import { createWindField } from '../src/storm/wind';

const runOf = (qv0: number, hodograph: (typeof hodographs)[keyof typeof hodographs], seed: number) => {
  const sounding = generateSounding({ qv0, hodograph });
  const indices = dayIndices(sounding);
  const rain = createPrecipitationField(sounding, indices, createWindField(sounding, seed), seed);
  return { indices, seed, cloud: createCloudField(sounding, indices, rain, seed) };
};
const runs = Object.entries(hodographs).map(([name, hodograph]) => ({ name, run: runOf(0.014, hodograph, 1) }));
type Run = ReturnType<typeof runOf>;
const [, moderate, , extreme] = runs.map(({ run }) => run);
if (!moderate || !extreme) throw new Error('A day is missing.');

const hour = 3600;

const same = (a: Vec3 | undefined, b: Vec3 | undefined) => a?.every((value, i) => value === b?.[i]);

/** The state of a run at a time, s. */
function stateOf({ indices, seed }: Run, time: number): StormState {
  const phases = createPhases(indices, seed);
  for (let step = 0; step < Math.floor(time * stepsPerSecond); step++) phases.step(1 / stepsPerSecond);
  return phases.state();
}

describe('lightning', () => {
  it('is the same for the same seed and another one for another seed', () => {
    const flashes = createLightning(moderate).flashesBetween(0, hour);
    expect(flashes.length).toBeGreaterThan(100);
    expect(createLightning({ ...moderate }).flashesBetween(0, hour)).toEqual(flashes);
    expect(createLightning({ ...moderate, seed: 2 }).flashesBetween(0, hour)).not.toEqual(flashes);
    const [flash] = flashes;
    if (flash) expect(channelOf(1, flash)).toEqual(channelOf(1, flash));
  });

  it('is the same after jumps in time as without them', () => {
    const whole = createLightning(moderate).flashesBetween(0, hour);
    const jumping = createLightning(moderate);
    for (const [from, to] of [[3000, 3100], [700, 760.3], [2999.5, 3000.2], [0, 50], [1230, 1231.85], [1229.9, 1231.8]] as const) {
      expect(jumping.flashesBetween(from, to)).toEqual(whole.filter(({ time }) => time >= from && time < to));
    }
    // Asked frame by frame, as the picture does.
    const seen = new Set<number>();
    for (let time = 1200; time < 1260; time += 1 / 60) {
      for (const { slot } of jumping.flashesBetween(time - longestFlash, time)) seen.add(slot);
    }
    const expected = whole.filter(({ time }) => time >= 1200 - longestFlash && time < 1260 - 1 / 60).map(({ slot }) => slot);
    expect([...seen].toSorted((a, b) => a - b)).toEqual(expected);
  });

  it('flashes as often as its updraft says', () => {
    // The limits were set before the first count. Severe storms have tens of flashes in a minute up to a few hundred.
    for (const { name, run } of runs) {
      const full = rateFor(run.indices, { ...stateOf(run, 0), mesoV: 25 });
      expect(full, name).toBeGreaterThan(5);
      expect(full, name).toBeLessThanOrEqual(flashRate.most);
      // Many seeds, in the ten minutes when the updraft is as strong as it gets.
      let [counted, expected] = [0, 0];
      for (let seed = 1; seed <= 6; seed++) {
        const lightning = createLightning({ ...run, seed });
        counted += lightning.flashesBetween(1000, 1600).length;
        for (let time = 1000; time < 1600; time += 10) expected += lightning.rateAt(time) / 6;
      }
      expect(Math.abs(counted / expected - 1), `${name}: ${counted} instead of ${expected}`).toBeLessThan(0.15);
    }
    const rates = runs.map(({ run }) => rateFor(run.indices, { ...stateOf(run, 0), mesoV: 25 }));
    expect(rates).toEqual(rates.toSorted((a, b) => a - b)); // the stronger the day, the more
  });

  it('does not flash without an updraft', () => {
    const dry = runOf(0.008, hodographs.moderate, 1);
    expect(dry.indices.lfc).toBeNull();
    expect(createLightning(dry).flashesBetween(0, hour)).toEqual([]);
    expect(rateFor(moderate.indices, { ...stateOf(moderate, 0), mesoV: 0 })).toBe(0);
    expect(createLightning(moderate).flashesBetween(0, 30)).toEqual([]); // the sky is still empty
    // After the last decay.
    let end = 0;
    const phases = createPhases(moderate.indices, 2);
    while (phases.state().mesoV > 0 || end === 0) {
      phases.step(1 / stepsPerSecond);
      end += 1 / stepsPerSecond;
    }
    expect(createLightning({ ...moderate, seed: 2 }).flashesBetween(end + 1, end + hour)).toEqual([]);
  });

  it('never begins more than three flashes within a second', () => {
    for (let seed = 1; seed <= 10; seed++) {
      const times = createLightning({ ...extreme, seed }).flashesBetween(0, hour).map(({ time }) => time);
      expect(times.length).toBeGreaterThan(300);
      for (let i = 3; i < times.length; i++) expect((times[i] ?? NaN) - (times[i - 3] ?? NaN)).toBeGreaterThan(1);
    }
  });

  it('lets the light of a flash rise once and sink once, with small changes in between', () => {
    const flashes = createLightning(moderate).flashesBetween(600, 1800);
    for (const flash of flashes) {
      const last = flash.strokes.at(-1)?.delay ?? NaN;
      const glow = Array.from({ length: 1000 }, (_, i) => lightOf(flash, i / 1000 * longestFlash).glow);
      expect(Math.max(...glow)).toBeGreaterThan(0.6);
      expect(Math.max(...glow)).toBeLessThanOrEqual(1);
      // WCAG counts pairs of opposite changes. Here only what is larger than the ripple counts.
      let [low, high, turns] = [0, 0, 0];
      let rising = true;
      for (const value of glow) {
        if (rising) {
          high = Math.max(high, value);
          if (value < high - flashLight.ripple - 0.01) { rising = false; low = value; turns++; }
        } else {
          low = Math.min(low, value);
          if (value > low + flashLight.ripple + 0.01) { rising = true; high = value; turns++; }
        }
      }
      expect(turns).toBe(1);
      expect(lightOf(flash, last + flashLight.after)).toEqual({ channel: 0, first: 0, glow: 0 });
      expect(lightOf(flash, -0.001).glow).toBe(0);
    }
  });

  it('has flashes of every kind with a few strokes, in the cloud and down to the ground', () => {
    const flashes = runs.flatMap(({ run }) => createLightning(run).flashesBetween(600, 2400).map((flash) => ({ run, flash })));
    const ofKind = (kind: Flash['kind']) => flashes.filter(({ flash }) => flash.kind === kind);
    for (const kind of ['inCloud', 'cloudToCloud', 'toGround'] as const) {
      expect(ofKind(kind).length / flashes.length, kind).toBeGreaterThan(0.1);
      expect(ofKind(kind).length / flashes.length, kind).toBeLessThan(0.75);
    }
    expect(ofKind('toGround').every(({ flash }) => flash.end[2] === 0)).toBe(true);
    const meanStrokes = flashes.reduce((sum, { flash }) => sum + flash.strokes.length, 0) / flashes.length;
    expect(meanStrokes).toBeGreaterThan(3);
    expect(meanStrokes).toBeLessThan(5);
    // They begin in the cloud. Its large shape leaves no more than a few of them outside.
    const inside = flashes.filter(({ run, flash }) => cloudAt(cloudFrame(run.cloud, stateOf(run, flash.time)), flash.start) > 0);
    expect(inside.length / flashes.length).toBeGreaterThan(0.95);
  }, 60_000);

  it('draws a channel without gaps from its start to its end', () => {
    for (const flash of createLightning(moderate).flashesBetween(900, 1500)) {
      const pieces = channelOf(1, flash);
      const main = pieces.filter(({ isBranch }) => !isBranch);
      expect(main[0]?.from).toEqual(flash.start);
      expect(main.at(-1)?.to).toEqual(flash.end);
      expect(main.slice(1).every(({ from }, i) => same(from, main[i]?.to))).toBe(true);
      const ends = new Set(pieces.map(({ to }) => to));
      expect(pieces.every(({ from }) => from === flash.start || ends.has(from))).toBe(true);
      expect(pieces.every(({ from, to }) => from[2] >= 0 && to[2] >= 0)).toBe(true);
      expect(pieces.length).toBeLessThan(2500);
    }
  });
});

it('gives the rain no more light of a flash than the surface of the cloud may get, and less the lower it falls', () => {
  // The formulas of `inCloud` and `#fromCloud` in src/render/lightning.ts, in shares of the light right at the flash.
  const { spread: { inCloud }, reach, inRain: { strength, spread, low, heights } } = lightningDrawing;
  const spreadLight = (away: number, least: number) => {
    const r = Math.hypot(away, least);
    return Math.exp(-r / reach) / r;
  };
  const inCloudAt = (away: number) => spreadLight(away, inCloud) / spreadLight(0, inCloud);
  const inRainAt = (away: number) => strength * spreadLight(away, spread) / spreadLight(0, inCloud);
  // The third of `glowLimit`, for which footage.test.ts looks at the changes between two strokes.
  expect(inRainAt(0)).toBeLessThan(1 / 3);
  for (let away = 0; away < 20_000; away += 250) {
    expect(inRainAt(away)).toBeLessThan(inCloudAt(away));
    // From 2.5 km on, where the cloud ends, the rain has at least a quarter of its light: a soft passage between them.
    if (away >= 2500) expect(inRainAt(away) / inCloudAt(away)).toBeGreaterThan(0.25);
  }
  expect(low).toBeLessThan(1);
  expect(heights[0]).toBeLessThan(heights[1]);
});

it('makes dense strands darker before a flash behind them, not lower down or beside it, and keeps the mean', () => {
  const { strands: { heights: [low, high] }, inRain: { strength } } = lightningDrawing;
  expect(shareOfStrand(1.4, 1, high)).toBeLessThan(1);
  expect(shareOfStrand(0.3, 1, high)).toBeGreaterThan(1);
  expect(shareOfStrand(1.4, 1, (low + high) / 2)).toBeGreaterThan(shareOfStrand(1.4, 1, high));
  expect(shareOfStrand(1.4, 0.5, high)).toBeGreaterThan(shareOfStrand(1.4, 1, high));
  for (const density of [0, 0.5, 1, 1.7, 5]) {
    for (const behind of [0, -1]) expect(shareOfStrand(density, behind, high)).toBe(1);
    expect(shareOfStrand(density, 1, low)).toBe(1);
    // Nowhere more light than all of the strength would give, see above, and never less than none.
    expect(shareOfStrand(density, 1, high)).toBeGreaterThan(0);
    expect(shareOfStrand(density, 1, high) * strength).toBeLessThan(1);
  }

  // The noise of the shafts as in `RainNodes.#shaft`.
  const noise = createCloudNoise(1);
  const random = createRandom(4, streams.cloud);
  const value = () => readCloudNoise(noise, noiseChannels.wisps, random() * noiseSize, random() * noiseSize, random() * noiseSize);
  const { shares, contrast, balance, least, densest } = rainShafts;
  const shafts = Array.from({ length: 40_000 }, () => Math.max(least, 1 + contrast * (shares[0] * value() + shares[1] * value() + balance)));
  const sum = shafts.reduce((all, shaft) => all + shaft);
  expect(shafts.reduce((all, shaft) => all + shaft * shaft, 0) / sum).toBeCloseTo(densest, 1);
  const light = shafts.reduce((all, shaft) => all + shaft * shareOfStrand(shaft / densest, 1, high), 0);
  expect(light / sum).toBeCloseTo(1, 1);
});

it('reads from the address whether the strands are told apart', () => {
  expect(parseFlashStrands('?seed=1&flashstrands=1')).toBe(true);
  for (const other of ['', '?flashstrands=', '?flashstrands=0', '?flashstrands=yes']) expect(parseFlashStrands(other)).toBe(false);
});
