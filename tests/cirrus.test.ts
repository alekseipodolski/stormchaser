import { describe, expect, it } from 'bun:test';
import { generateSounding } from '../src/atmosphere/hodograph';
import { cirrusField } from '../src/config/cirrus';
import { hodographs } from '../src/config/day';
import { cirrusChannels, createCirrusField, tropopauseHeight } from '../src/storm/cirrus';

const sounding = generateSounding({ qv0: 0.014, hodograph: hodographs.moderate });

describe('cirrus around the storm', () => {
  const fields = [1, 2, 3].map((seed) => createCirrusField(sounding, seed));

  it('finds the tropopause of the Weisman and Klemp profile at 12 km', () => {
    // The lapse rate just below it is still more than 2 K/km.
    expect(tropopauseHeight(sounding)).toBeCloseTo(12_000, -2);
  });

  it('takes the top of a sounding that ends below the tropopause', () => {
    const until = sounding.z.findIndex((z) => z > 9000);
    const cut = Object.fromEntries(Object.entries(sounding).map(([name, values]) => [name, values.slice(0, until)])) as unknown as typeof sounding;
    expect(tropopauseHeight(cut)).toBe(cut.z.at(-1));
  });

  it('lies where cirrus was measured over Oklahoma from spring to summer', () => {
    // Mean height of the middle in spring minus, and from May to September plus, one standard deviation: Mace et al. (2006), Table 2.
    for (const { height } of fields) {
      expect(height).toBeGreaterThan(9140 - 1450);
      expect(height).toBeLessThan(10_380 + 1480);
    }
  });

  it('has the direction and the speed of the wind at its height', () => {
    const { wind, along } = fields[0] ?? { wind: [NaN, NaN], along: [NaN, NaN] };
    expect(Math.hypot(...along)).toBeCloseTo(1);
    expect(wind[0] * along[0] + wind[1] * along[1]).toBeCloseTo(Math.hypot(...wind));
    expect(wind[0]).toBeCloseTo(sounding.u.at(-1) ?? NaN); // from 8 km on it is the same everywhere
  });

  it('leaves as much of the sky clear as it says', () => {
    for (const { cover, map } of fields) {
      let covered = 0;
      for (let i = cirrusChannels.clear; i < map.length; i += 4) if ((map[i] ?? NaN) < 255 * cover) covered++;
      expect(covered / cirrusField.cells ** 2).toBeCloseTo(cover, 1);
      expect(cover).toBeGreaterThanOrEqual(cirrusField.cover[0]);
      expect(cover).toBeLessThanOrEqual(cirrusField.cover[1]);
    }
  });

  it('has no seam where the map repeats', () => {
    const { cells } = cirrusField;
    const { map } = fields[0] ?? { map: new Uint8Array() };
    const step = (channel: number, from: number, to: number) => {
      let most = 0;
      for (let row = 0; row < cells; row++) most = Math.max(most, Math.abs((map[4 * (row * cells + from) + channel] ?? NaN) - (map[4 * (row * cells + to) + channel] ?? NaN)));
      return most;
    };
    for (const channel of Object.values(cirrusChannels)) {
      let inside = 0;
      for (let column = 1; column < cells; column++) inside = Math.max(inside, step(channel, column - 1, column));
      expect(step(channel, cells - 1, 0)).toBeLessThanOrEqual(inside);
    }
  });

  it('gives the same ice for the same seed and other ice for another one', () => {
    expect(createCirrusField(sounding, 1).map).toEqual(fields[0]?.map);
    expect(fields[1]?.map).not.toEqual(fields[0]?.map);
  });
});
