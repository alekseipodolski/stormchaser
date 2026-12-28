import { describe, expect, it } from 'bun:test';
import { rainbow } from '../src/config/rainbow';
import { dropLight, rainbowTable, waterIndex } from '../src/render/rainbow-model';

const table = rainbowTable();
const [red, green, blue] = [0, 1, 2] as const;
const width = rainbow.reach / rainbow.texels; // degrees

/** Light in one color at this many degrees from the point opposite to the sun, 1/sr. */
const lightAt = (angle: number, channel: number) => table[Math.floor(angle / width) * 3 + channel] ?? NaN;

/** Where a color is brightest between two angles, degrees. */
function brightest(channel: number, from: number, to: number): number {
  let best = from;
  for (let angle = from; angle < to; angle += width) if (lightAt(angle, channel) > lightAt(best, channel)) best = angle;
  return best;
}

describe('the light of raindrops', () => {
  it('has the refractive index that handbooks have for water', () => {
    expect(waterIndex(589.3)).toBeCloseTo(1.333, 3);
    expect(waterIndex(400)).toBeGreaterThan(waterIndex(700) + 0.01);
  });

  // The angles of the rays that are turned the least, by Snell: 42.4 and 50.4 degrees for red (index 1.331), 40.6 and 53.5 for violet (1.343).
  it('has a first bow at 42 degrees, red outside and blue inside', () => {
    expect(brightest(red, 30, 46)).toBeGreaterThan(41.5);
    expect(brightest(red, 30, 46)).toBeLessThan(42.4);
    expect(brightest(blue, 30, 46)).toBeGreaterThan(40);
    expect(brightest(blue, 30, 46)).toBeLessThan(41.2);
    expect(brightest(green, 30, 46)).toBeGreaterThan(brightest(blue, 30, 46));
    expect(brightest(green, 30, 46)).toBeLessThan(brightest(red, 30, 46));
  });

  it('has a weaker second bow at 51 to 53 degrees with the colors in reversed order', () => {
    const [first, second, third] = [red, green, blue].map((channel) => brightest(channel, 46, 58)) as [number, number, number];
    expect(first).toBeGreaterThan(50.4);
    expect(second).toBeGreaterThan(first);
    expect(third).toBeGreaterThan(second);
    expect(third).toBeLessThan(53.5);
    for (const channel of [red, green, blue]) {
      expect(lightAt(brightest(channel, 46, 58), channel)).toBeLessThan(0.4 * lightAt(brightest(channel, 30, 46), channel));
    }
  });

  it('is dark between the bows, and brighter inside the first than outside the second', () => {
    for (const channel of [red, green, blue]) {
      for (let angle = 43.5; angle < 49.5; angle += width) expect(lightAt(angle, channel)).toBeLessThan(0.01 * lightAt(38, channel));
      expect(lightAt(38, channel)).toBeGreaterThan(3 * lightAt(56, channel));
    }
  });

  it('sends out no more light than falls on the drop', () => {
    // One reflection inside sends back a few hundredths of it: the inner side of a drop reflects little but at a flat angle.
    for (const [reflections, least, most] of [[[1], 0.01, 0.06], [[2], 0.001, 0.03]] as const) {
      const light = dropLight(1.333, reflections);
      const all = light.reduce((sum, value, i) => sum + value * 2 * Math.PI * Math.sin((i + 0.5) * width * Math.PI / 180) * width * Math.PI / 180, 0);
      expect(all).toBeGreaterThan(least);
      expect(all).toBeLessThan(most);
    }
  });
});
