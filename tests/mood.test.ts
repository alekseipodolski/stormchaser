import { describe, expect, it } from 'bun:test';
import { dayColors, dusk, moods } from '../src/config/mood';
import { duskShare, fieldLift, moodAt, MoodNodes } from '../src/render/mood';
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

describe('the dusk', () => {
  it('changes nothing before the sun is as low as at the first height', () => {
    for (const elevation of [dusk.sun[0], 3, 10, 71]) {
      expect(fieldLift(elevation)).toBe(1);
      expect(duskShare(elevation)).toBe(0);
    }
  });

  it('leaves every value of the shaders alone until then', () => {
    const nodes = new MoodNodes();
    const state = () => [nodes.lift.value, nodes.exposure, nodes.glow.value, nodes.fromLand.value, nodes.body.value, nodes.land.value];
    nodes.set(dusk.sun[0] * Math.PI / 180 + 1e-9);
    expect(state()).toEqual([1, 1, 0, 0, 1, 0]);
    nodes.set(dusk.sun[1] * Math.PI / 180);
    expect(nodes.glow.value).toBeGreaterThan(1);
  });

  it('gives the field more and more light as the sun sinks, without a jump', () => {
    for (let elevation = 3; elevation > -8; elevation -= 0.2) {
      const [now, next] = [fieldLift(elevation), fieldLift(elevation - 0.2)];
      expect(next / now, `${elevation}`).toBeGreaterThan(1 - 1e-12);
      expect(next / now, `${elevation}`).toBeLessThan(1.3); // in a minute
      expect(duskShare(elevation - 0.2)).toBeGreaterThanOrEqual(duskShare(elevation));
    }
  });
});
