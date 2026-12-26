import { describe, expect, it } from 'bun:test';
import { dayColors, moods } from '../src/config/mood';
import { moodAt } from '../src/render/mood';
import { luminance } from '../src/render/sky-model';

const [weak, strong] = dayColors.cape;
const between = (weak + strong) / 2;
const values = (elevation: number, cape: number): number[] => {
  const { shade, sun, funnel, field, picture } = moodAt(elevation, cape);
  return [...shade.color, shade.own, sun.strength, ...sun.tint, funnel, field, picture.contrast, picture.pale, ...picture.shadows, ...picture.lights];
};

describe('the colors over the day', () => {
  it('has the mood of the list at each of its heights in the evening and at night, on a weak and on a strong day', () => {
    const late = moods.filter(([elevation]) => elevation <= dayColors.from[0]);
    expect(late.length).toBeGreaterThan(2);
    for (const cape of [weak, strong]) for (const [elevation, mood] of late) expect(moodAt(elevation, cape)).toEqual(mood);
  });

  it('has the colors of a weak or a strong day by day, as bright as the shadow of the list', () => {
    for (const [cape, look] of [[0, dayColors.weak], [weak, dayColors.weak], [strong, dayColors.strong], [5000, dayColors.strong]] as const) {
      for (const [elevation, mood] of moods.filter(([one]) => one >= dayColors.from[1])) {
        const { shade, picture } = moodAt(elevation, cape);
        const bright = luminance(mood.shade.color);
        for (const [i, value] of shade.color.entries()) expect(value).toBeCloseTo((look.color[i] ?? NaN) * bright, 12);
        for (const [i, value] of picture.shadows.entries()) expect(value).toBeCloseTo(look.shadows[i] ?? NaN, 12);
        expect(picture.pale).toBeCloseTo(look.pale, 12);
        expect(luminance(shade.color) / bright).toBeCloseTo(1, 1);
      }
    }
  });

  it('stays the same above the highest and below the lowest of them', () => {
    for (const cape of [weak, strong]) {
      expect(values(80, cape)).toEqual(values(moods.at(-1)?.[0] ?? NaN, cape));
      expect(values(-40, cape)).toEqual(values(moods[0]?.[0] ?? NaN, cape));
    }
  });

  it('has no jumps', () => {
    // The sun sinks by 0.2 degrees in a minute. No value may change by more than 0.05 in it.
    for (const cape of [weak, between, strong]) {
      for (let elevation = -10; elevation < 80; elevation += 0.2) {
        const [now, next] = [values(elevation, cape), values(elevation + 0.2, cape)];
        for (const [i, value] of now.entries()) expect(Math.abs((next[i] ?? NaN) - value), `${elevation}, ${cape}`).toBeLessThan(0.05);
      }
    }
  });
});
