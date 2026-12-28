import { describe, expect, it } from 'bun:test';
import { waves } from '../src/config/field';
import { waveAt, waveIn } from './helpers/waves';
import type { Wind } from './helpers/waves';

// The helper calculates the waves as the shaders do: tests/browser/grass.spec.ts compares the two.

const heading = 0.6; // rad, clockwise from north
const along = [Math.sin(heading), -Math.cos(heading)] as const; // scene axes x and z
const even = (speed: number): Wind => () => [speed * Math.sin(heading), speed * Math.cos(heading)];
/** Wind of the map for a wind at the top of the crop. */
const map = (crown: number) => crown / waves.crownShare;
const turning: Wind = (x, z) => {
  const angle = heading + 0.3 * Math.sin(x / 400) + 0.3 * Math.sin(z / 300);
  return [map(2.5) * Math.sin(angle), map(2.5) * Math.cos(angle)];
};
const mean = (values: number[]) => values.reduce((sum, value) => sum + value, 0) / values.length;
const strength = (values: number[]) => Math.sqrt(mean(values.map((value) => value * value)));

/** Mean slope over mean size: it grows if the waves get shorter. */
const steepness = (rows: number[][]) => strength(rows.flatMap((row) => row.slice(1).map((value, i) => value - (row[i] ?? NaN)))) / strength(rows.flat());

/** Places on lines along the wind, far enough from each other to be independent. */
const lines = Array.from({ length: 12 }, (_, i) => [i * 50 - along[1] * i * 40, i * 30 + along[0] * i * 40] as const);
const profile = (start: readonly [number, number], seconds: number, wind: Wind, step: number, count: number) =>
  Array.from({ length: count }, (_, i) => waveAt([start[0] + along[0] * i * step, start[1] + along[1] * i * step], seconds, wind));

/** The shift at which `later` is most like `earlier`, in steps from 0 to `most`. */
function bestShift(pairs: (readonly [earlier: number[], later: number[]])[], most: number): number {
  const likeness = Array.from({ length: most + 1 }, (_, shift) =>
    mean(pairs.map(([earlier, later]) => mean(earlier.slice(0, earlier.length - most).map((value, i) => value * (later[i + shift] ?? NaN))))));
  return likeness.indexOf(Math.max(...likeness));
}

/** What the crop shows of the sum of the packets, as in `WaveMap.over`. */
function shown(sum: number): number {
  const wave = sum * waves.gain;
  return wave / Math.sqrt(1 + wave * wave);
}

describe('the waves over the wheat', () => {
  // A wave is 1 to 4 heights of the crop long (Py 2006) and gets longer with the wind.
  it('get longer with the wind', () => {
    const lengths = [1, 2, 3, 4, 5].map((crown) => waveIn(map(crown)).length);
    expect(lengths).toEqual(lengths.toSorted((a, b) => a - b));
    for (const length of lengths) expect(length >= waves.crown && length <= 6 * waves.crown).toBe(true);
  });

  it.each([1.8, 2.3, 2.7])('swing a stalk at its own frequency at %d m/s', (crown) => {
    const step = 0.1; // s
    const powers = Array.from({ length: 40 }, (_, k) => {
      const frequency = 0.1 + k * 0.05;
      return { frequency, power: mean(lines.map((place) => {
        const series = Array.from({ length: 200 }, (__, i) => waveAt(place, 700 + i * step, even(map(crown))));
        const part = (turn: number) => mean(series.map((value, i) => value * Math.cos(2 * Math.PI * frequency * i * step + turn)));
        return part(0) ** 2 + part(Math.PI / 2) ** 2;
      })) };
    });
    const total = powers.reduce((sum, { power }) => sum + power, 0);
    const center = powers.reduce((sum, { frequency, power }) => sum + frequency * power, 0) / total;
    expect(center).toBeGreaterThan(waves.frequency * 0.85);
    expect(center).toBeLessThan(waves.frequency * 1.15);
  });

  it.each([1.8, 2.3, 2.7])('run with the wind, 1 to 1.8 times as fast as it is at the top of the crop, at %d m/s', (crown) => {
    const wind = even(map(crown));
    const [step, later] = [0.1, 0.3]; // m, s
    const pairs = lines.map((place) => [profile(place, 700, wind, step, 160), profile(place, 700 + later, wind, step, 160)] as const);
    const speed = bestShift(pairs, 25) * step / later;
    expect(speed / crown).toBeGreaterThan(1);
    expect(speed / crown).toBeLessThan(1.8);
  });

  it('stay the same far from the origin, after hours and in a wind that turns', () => {
    const near = lines.map((place) => profile(place, 700, even(map(2.5)), 0.25, 160));
    const far = lines.map(([x, z]) => profile([x + 60_000, z - 45_000], 9000, turning, 0.25, 160));
    expect(steepness(far) / steepness(near)).toBeGreaterThan(0.8);
    expect(steepness(far) / steepness(near)).toBeLessThan(1.2);
  });

  it('are short crests in a field that is calm between them, and no ripples from end to end', () => {
    const wind = even(map(2.3));
    const step = 0.5; // m
    const crest = lines.map(([x, z]) => Array.from({ length: 80 }, (_, i) => shown(waveAt([x - along[1] * i * step, z + along[0] * i * step], 700, wind))));
    const calm = crest.flat().filter((wave) => Math.abs(wave) < 0.2).length / crest.flat().length;
    expect(calm).toBeGreaterThan(0.4);
    // Half as like itself after less than 2 m along a crest.
    const likeness = (shift: number) => mean(crest.map((line) => mean(line.slice(shift).map((wave, i) => wave * (line[i] ?? NaN)))));
    expect(likeness(2 / step)).toBeLessThan(0.5 * likeness(0));
  });

  it('begin with the wind and are nearly gone in a storm', () => {
    const strengths = [0.5, 1.5, 3, 12].map((crown) => strength(lines.flatMap((place) => profile(place, 700, even(map(crown)), 0.5, 80))));
    const [calm = NaN, light = NaN, usual = NaN, storm = NaN] = strengths;
    expect(calm).toBe(0);
    expect(light).toBeGreaterThan(0);
    expect(usual).toBeGreaterThan(light);
    expect(storm).toBeLessThan(0.3 * usual);
  });
});
