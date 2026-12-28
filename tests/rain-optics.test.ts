import { describe, expect, it } from 'bun:test';
import { generateSounding } from '../src/atmosphere/hodograph';
import type { Vec3 } from '../src/atmosphere/types';
import { startDay } from '../src/config/day';
import { reflectivity } from '../src/config/precipitation';
import { rainDrawing, rainOptics } from '../src/config/rain';
import { packMaps } from '../src/storm/precipitation';
import { createRandom, streams } from '../src/storm/random';
import { rainExtinction, readPair, wetBox } from '../src/storm/rain-optics';
import { createStorm } from '../src/storm/storm';

/** Twice the area of all drops in a m³, 1/m, added up over their diameters, mm. */
function sumOfAreas(number: (diameter: number) => number, from: number, to: number): number {
  const step = (to - from) / 20_000;
  let sum = 0;
  for (let d = from + step / 2; d < to; d += step) sum += number(d) * Math.PI / 4 * d * d * 1e-6 * step;
  return 2 * sum;
}

describe('extinction of rain and hail', () => {
  it('is that of the drops of Marshall and Palmer', () => {
    for (const rain of [1, 5, 25, 100]) {
      const { number, slope, power } = rainOptics.drops;
      const expected = sumOfAreas((d) => number * Math.exp(-slope * rain ** power * d), 0, 40);
      expect(rainExtinction(rain, 0) / expected).toBeCloseTo(1, 3);
    }
  });

  it('gives the visibility in rain that others have found', () => {
    // V = 11.6 R^-0.63 km (a thesis from Albany, 1973, for the same drops, known from a summary), with a contrast of 2%: 3.912 / V.
    for (const rain of [2, 10, 50, 100]) {
      const visibility = 3.912 / rainExtinction(rain, 0) / 1000;
      expect(visibility / (11.6 * rain ** -0.63)).toBeGreaterThan(0.85);
      expect(visibility / (11.6 * rain ** -0.63)).toBeLessThan(1.15);
    }
  });

  it('is that of the hail behind the reflectivity', () => {
    for (const hail of [5, 20, 50]) {
      const l = reflectivity.hailSlope / hail;
      const expected = sumOfAreas((d) => reflectivity.hailConcentration * l ** 4.11 * Math.exp(-l * d), rainOptics.leastHail, 60 * hail);
      expect(rainExtinction(0, hail) / expected).toBeCloseTo(1, 2);
    }
  });

  it('grows with the rain and vanishes without it', () => {
    expect(rainExtinction(0, 0)).toBe(0);
    let last = 0;
    for (let rain = 0.01; rain < 200; rain *= 1.1) {
      expect(rainExtinction(rain, 0)).toBeGreaterThan(last);
      last = rainExtinction(rain, 0);
    }
    // A trace of rain, which no radar shows, does not hide the horizon 20 km away.
    expect(rainExtinction(0.05, 0) * 20_000).toBeLessThan(0.5);
  });
});

describe('maps on the page', () => {
  const storm = createStorm(generateSounding(startDay), 1);
  while (storm.state().time < 640) storm.step(0.1);
  const { before, after, share } = storm.precipitation();
  const pair = { minute: 10, data: packMaps(before, after) };
  const [east, north] = storm.state().pos;
  const random = createRandom(3, streams.precipitation);
  const places = Array.from({ length: 5000 }, (): Vec3 => [-26_000 + 82_000 * random(), -31_000 + 82_000 * random(), 11_000 * random()]);

  it('are read as precipAt', () => {
    let wet = 0;
    for (const place of places) {
      const { rain, hail } = readPair(pair, share, place);
      const expected = storm.precipAt([place[0] + east, place[1] + north, place[2]]);
      expect(Math.abs(rain - expected.rain)).toBeLessThan(0.1);  // half floats
      expect(Math.abs(hail - expected.hail)).toBeLessThan(0.05);
      if (expected.rain > 1) wet++;
    }
    expect(wet).toBeGreaterThan(200);
  });

  it('have all their rain in the box where the rays look for it', () => {
    const box = wetBox(pair, rainDrawing.wet);
    if (!box) throw new Error('There is no rain.');
    let inside = 0;
    for (const place of places) {
      const isInside = place.every((value, i) => value >= (box.from[i] ?? NaN) && value <= (box.to[i] ?? NaN));
      if (isInside) inside++;
      else expect(readPair(pair, share, place).rain).toBeLessThan(2 * rainDrawing.wet);
    }
    expect(inside).toBeLessThan(places.length * 0.7);
  });

  it('have no box without rain', () => {
    expect(wetBox({ minute: 0, data: new Uint16Array(pair.data.length) }, rainDrawing.wet)).toBeNull();
  });
});
