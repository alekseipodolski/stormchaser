import { describe, expect, it } from 'vitest';
import { moods } from '../src/config/mood';
import { moodAt } from '../src/render/mood';

const values = (elevation: number): number[] => {
  const { shade, sun, funnel, field, picture } = moodAt(elevation);
  return [...shade.color, shade.own, sun.strength, ...sun.tint, funnel, field, picture.contrast, picture.pale, ...picture.shadows, ...picture.lights];
};

describe('the colors over the day', () => {
  it('has the mood of the list at each of its heights', () => {
    for (const [elevation, mood] of moods) expect(moodAt(elevation)).toEqual(mood);
  });

  it('stays the same above the highest and below the lowest of them', () => {
    expect(values(80)).toEqual(values(moods.at(-1)?.[0] ?? NaN));
    expect(values(-40)).toEqual(values(moods[0]?.[0] ?? NaN));
  });

  it('has no jumps', () => {
    // The sun sinks by 0.2 degrees in a minute. No value may change by more than 0.05 in it.
    for (let elevation = -10; elevation < 80; elevation += 0.2) {
      const [now, next] = [values(elevation), values(elevation + 0.2)];
      for (const [i, value] of now.entries()) expect(Math.abs((next[i] ?? NaN) - value), `${elevation}`).toBeLessThan(0.05);
    }
  });
});
