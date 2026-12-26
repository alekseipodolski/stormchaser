import { expect, it } from 'bun:test';
import { generateSounding } from '../src/atmosphere/hodograph';
import { startDay } from '../src/config/day';
import { rainBands } from '../src/config/precipitation';
import { bandFactor, bandsAt, noBands } from '../src/storm/rain-bands';
import { rainExtinction } from '../src/storm/rain-optics';
import { createStorm } from '../src/storm/storm';

const places = Array.from({ length: 60 }, (_, i) => [(300 + 100 * i) * Math.cos(i), (300 + 100 * i) * Math.sin(i)] as const);

it('leaves the rain of a usual day as it is', () => {
  expect(bandsAt(false, { rfd: 1, time: 900 })).toBe(noBands);
  expect(bandsAt(true, { rfd: 0, time: 900 })).toBe(noBands);
  for (const [x, y] of places) expect(bandFactor(noBands, x, y)).toBe(1);
});

it('changes the rain only around the mesocyclone, and without a jump', () => {
  const bands = bandsAt(true, { rfd: 1, time: 900 });
  for (const r of [0, rainBands.inner[0], rainBands.outer[1], 20_000]) expect(bandFactor(bands, r, 0)).toBe(1);
  for (const [x, y] of places) {
    expect(bandFactor(bands, x, y)).toBeGreaterThan(0);
    expect(Math.abs(Math.log(bandFactor(bands, x + 1, y) / bandFactor(bands, x, y)))).toBeLessThan(0.02);
  }
});

it('turns the bands counterclockwise, as the mesocyclone', () => {
  const later = 60;
  const angle = rainBands.turn * later;
  const [before, after] = [bandsAt(true, { rfd: 1, time: 900 }), bandsAt(true, { rfd: 1, time: 900 + later })];
  for (const [x, y] of places) {
    const [east, north] = [x * Math.cos(angle) - y * Math.sin(angle), x * Math.sin(angle) + y * Math.cos(angle)];
    expect(bandFactor(after, east, north)).toBeCloseTo(bandFactor(before, x, y), 9);
  }
});

it('dims the tornado from every side for a while, hides it from the west and opens again', () => {
  const [open, wrapped] = [false, true].map((isWrapped) => {
    const storm = createStorm(generateSounding(startDay), 1, isWrapped);
    const passed: number[][] = Array.from({ length: 8 }, () => []);
    while (storm.state().time < 1650) {
      storm.step(0.1);
      const { time, tornado } = storm.state();
      if (!tornado || Math.round(time * 10) % 300 !== 0) continue;
      for (const [i, values] of passed.entries()) {
        const [east, north] = [Math.sin(i * Math.PI / 4), Math.cos(i * Math.PI / 4)];
        let thickness = 0;
        for (let r = 250; r < 3000; r += 100) {
          const { rain, hail } = storm.precipAt([tornado.pos[0] + r * east, tornado.pos[1] + r * north, 250]);
          thickness += 100 * rainExtinction(rain, hail);
        }
        values.push(Math.exp(-thickness));
      }
    }
    return passed;
  });
  // From the east and the southeast, where the inflow comes from, a usual storm always shows its tornado.
  for (const side of [2, 3]) expect(Math.min(...open?.[side] ?? [])).toBeGreaterThan(0.3);
  for (const side of wrapped ?? []) expect(Math.max(...side)).toBeGreaterThan(1.3 * Math.min(...side));
  for (const side of [5, 6]) expect(Math.min(...wrapped?.[side] ?? [])).toBeLessThan(0.1);
  // There a band is a veil through which the tornado is still seen, and in a gap it keeps its contrast.
  for (const side of [2, 3]) {
    expect(Math.min(...wrapped?.[side] ?? [])).toBeGreaterThan(0.2);
    expect(Math.max(...wrapped?.[side] ?? [])).toBeGreaterThan(0.8);
  }
});
