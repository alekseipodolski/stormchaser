import { describe, expect, it } from 'vitest';
import { ease } from '../src/atmosphere/numeric';
import { flashLight } from '../src/config/lightning';
import { footage } from '../src/config/footage';
import type { Mood } from '../src/config/mood';
import { lightningDrawing } from '../src/config/rain';
import { toneMapping } from '../src/config/sky';
import { linesOf, parseFootage } from '../src/debug/footage-fields';
import { withValue } from '../src/debug/radios';
import { eveningBrightness, eveningShare, shareOverHorizon, warmBetween } from '../src/render/evening-exposure';
import { filmedBrightness, flashShare, gainAt, lensWeights, noiseStrength } from '../src/render/footage';
import { moodAt } from '../src/render/mood';

const steps = (from: number, to: number, count: number) => Array.from({ length: count + 1 }, (_, i) => from + (to - from) * i / count);
/** The largest change between two neighbors. */
const jump = (values: readonly number[]) => Math.max(...values.slice(1).map((value, i) => Math.abs(value - (values[i] ?? NaN))));

describe('the address', () => {
  it('gives the look as it was chosen if it says nothing', () => {
    const usual = { look: 'footage', lines: null, noise: 1, lens: 1, hasEvening: true, hasLighterRain: false };
    for (const search of ['', '?look=', '?look=film', '?noise=&lens=-1&lines=600', '?noise=3&lens=x&eveningrain=1']) expect(parseFootage(search)).toEqual(usual);
    expect(linesOf(parseFootage(''))).toBe(720);
  });

  it('sets the look and its parts', () => {
    expect(parseFootage('?seed=1&look=footage&noise=0&lens=1.5&evening=0&lines=480'))
      .toEqual({ look: 'footage', lines: 480, noise: 0, lens: 1.5, hasEvening: false, hasLighterRain: false });
  });

  it('draws the look with 720 rows and the clean picture with all, if it does not say otherwise', () => {
    expect(parseFootage('?look=clean').look).toBe('clean');
    expect(linesOf(parseFootage('?look=clean'))).toBeNull();
    expect(linesOf(parseFootage('?look=footage'))).toBe(720);
    expect(linesOf(parseFootage('?look=footage&lines=480'))).toBe(480);
    expect(linesOf(parseFootage('?look=footage&lines=full'))).toBeNull();
    expect(linesOf(parseFootage('?look=clean&lines=720'))).toBe(720);
  });

  it('gets a changed value back and keeps the rest', () => {
    expect(withValue('https://example.org/a/?seed=4&look=clean#x', 'look', 'footage')).toBe('https://example.org/a/?seed=4&look=footage#x');
    expect(withValue('https://example.org/a/?seed=4', 'noise', 0)).toBe('https://example.org/a/?seed=4&noise=0');
  });
});

describe('the exposure of the evening', () => {
  it('comes and goes smoothly with the height of the sun', () => {
    // Heights of the sun in Kansas on 24 May at 14:00, 18:00, 19:00, 20:00 and 21:00.
    expect([71.4, 30.4, 18.8].map((sun) => eveningShare(sun))).toEqual([0, 0, 0]);
    expect(eveningShare(7.6)).toBe(1);
    expect(eveningShare(-3.1)).toBe(0);
    // The sun sinks by 0.2 degrees in a minute.
    expect(jump(steps(-10, 60, 350).map((sun) => eveningShare(sun)))).toBeLessThan(0.1);
  });

  it('leaves the brightest places, makes nothing brighter and never turns the order of two places', () => {
    for (const share of steps(0, 1, 5)) {
      const curve = steps(0, 1, 1000).map((value) => eveningBrightness(value, share));
      for (const [i, value] of curve.entries()) {
        if (i >= 950) expect(value).toBeCloseTo(i / 1000, 6);
        expect(value).toBeLessThanOrEqual(i / 1000 + 1e-9);
        if (i > 0) expect(value).toBeGreaterThan(curve[i - 1] ?? NaN);
      }
      expect(jump(curve)).toBeLessThan(0.0016);
    }
    expect(eveningBrightness(0.5, 0)).toBeCloseTo(0.5, 9);
    // The middle gets darker, but the drawing of a dark base stays far from black.
    expect(eveningBrightness(0.6, 1)).toBeLessThan(0.52);
    expect(eveningBrightness(0.3, 1)).toBeGreaterThan(0.2);
    expect(eveningBrightness(0.1, 1)).toBeGreaterThan(0.06);
    // Half of the strength in the dark: more than none and less than all of it.
    expect(eveningBrightness(0.1, 1)).toBeCloseTo(0.95 * (0.1 / 0.95) ** 1.2, 9);
    expect(eveningBrightness(0.5, 1)).toBeCloseTo(0.95 * (0.5 / 0.95) ** 1.4, 9);
  });

  it('does not touch the ground and is weak low over the horizon', () => {
    expect(shareOverHorizon(-0.01)).toBe(0);
    expect(shareOverHorizon(0)).toBeCloseTo(0.2, 9);
    expect(shareOverHorizon(0.23)).toBeCloseTo(1, 9);
    // Rain 40 km away under a base at 1000 m.
    expect(shareOverHorizon(1000 / 40_000)).toBeLessThan(0.25);
  });
});

// Goes away, or into the tests above, when the author has decided.
describe('the trial of a lighter rain in the evening', () => {
  it('is chosen in the address', () => {
    expect(parseFootage('?eveningrain=lighter').hasLighterRain).toBe(true);
  });

  it('darkens warm middle tones less, and cold and bright ones as before', () => {
    for (const value of steps(0, 1, 100)) for (const warmth of [-2, -0.3, 0]) {
      expect(eveningBrightness(value, 1, warmth)).toBe(eveningBrightness(value, 1));
    }
    expect(eveningBrightness(0.5, 1, 0.3)).toBeCloseTo(0.95 * (0.5 / 0.95) ** 1.16, 9);
    expect(eveningBrightness(0.8, 1, 0.5)).toBe(eveningBrightness(0.8, 1));
  });

  it('never turns the order of two brightnesses and has no edge between warm and cold', () => {
    for (const warmth of steps(0, 0.4, 8)) for (const share of [0.2, 0.6, 1]) {
      const curve = steps(0, 1, 1000).map((value) => eveningBrightness(value, share, warmth));
      const slopes = curve.slice(1).map((value, i) => value - (curve[i] ?? NaN));
      expect(Math.min(...slopes)).toBeGreaterThan(0);
      expect(Math.max(...slopes)).toBeLessThan(0.0016);
    }
    // A change of the color by 1% of the brightness changes the picture by less than two of the 255 steps.
    for (const value of steps(0, 1, 50)) expect(jump(steps(-0.1, 0.5, 60).map((warmth) => eveningBrightness(value, 1, warmth)))).toBeLessThan(2 / 255);
  });

  it('asks for a warmer color shortly before sunset, without a jump', () => {
    for (const sun of [71, 12.7, 7.2, 7]) expect(warmBetween(sun)).toEqual([0, 0.3]);
    for (const sun of [2, 0, -10]) expect(warmBetween(sun)).toEqual([0.3, 0.7]);
    // The sun sinks by 0.2 degrees in a minute: less than two of the 255 steps in that time.
    for (const value of [0.2, 0.4, 0.6]) for (const warmth of steps(0, 0.8, 16)) {
      const minutes = steps(0, 9, 45).map((sun) => eveningBrightness(value, 1, warmth, warmBetween(sun)));
      expect(jump(minutes)).toBeLessThan(2 / 255);
      expect(Math.min(...minutes.slice(1).map((next, i) => next - (minutes[i] ?? NaN)))).toBeGreaterThanOrEqual(-1e-9); // only one way
    }
  });

  it('works in full only higher over the horizon', () => {
    expect(shareOverHorizon(-0.01, true)).toBe(0);
    expect(shareOverHorizon(0, true)).toBeCloseTo(0.2, 9);
    expect(shareOverHorizon(0.45, true)).toBeCloseTo(1, 9);
    for (const slope of steps(0, 0.6, 60)) expect(shareOverHorizon(slope, true)).toBeLessThanOrEqual(shareOverHorizon(slope));
  });
});

describe('the camera', () => {
  it('leaves dark places as dark as they are and bends the lights without a corner', () => {
    expect(filmedBrightness(0.65, gainAt(30))).toBeCloseTo(0.65 * 1.05, 9);
    expect(filmedBrightness(0.65, gainAt(-3.1))).toBeCloseTo(0.65, 9);
    for (const sun of [30, 0, -1, -3]) {
      const curve = steps(0, 1, 1000).map((value) => filmedBrightness(value, gainAt(sun)));
      for (const [i, value] of curve.slice(0, 331).entries()) expect(value).toBeCloseTo(i / 1000, 9);
      expect(curve.at(-1)).toBeLessThan(0.95);
      const slopes = curve.slice(1).map((value, i) => 1000 * (value - (curve[i] ?? NaN)));
      expect(Math.min(...slopes)).toBeGreaterThan(0);
      expect(jump(slopes)).toBeLessThan(0.01);
    }
  });

  it('has less noise, no gain and more light of flashes by night, without a jump', () => {
    for (const [at, day, night] of [[noiseStrength, 0.7, 0.4], [gainAt, 1.05, 1], [flashShare, 0.75, 0.95]] as const) {
      expect([71.4, 30.4, 7.6, 1].map(at)).toEqual([day, day, day, day]);
      expect(at(-3.1)).toBeCloseTo(night, 9);
      expect(jump(steps(-10, 60, 350).map(at))).toBeLessThan(0.1 * Math.abs(day - night));
    }
  });

  it('has a lens that keeps the brightness', () => {
    for (const width of [0, 0.3, 1.6]) {
      const weights = lensWeights(width, 5);
      expect(weights.reduce((sum, weight) => sum + weight, 0)).toBeCloseTo(1, 9);
      expect(weights).toEqual(weights.toReversed());
    }
    expect(lensWeights(0, 5)[5]).toBe(1);
  });
});

type Color = [red: number, green: number, blue: number];
const each = (color: Color, change: (value: number, i: number) => number) => color.map(change) as Color;
const luminance = ([red, green, blue]: Color) => 0.2126 * red + 0.7152 * green + 0.0722 * blue;
const toScreen = (value: number) => value <= 0.0031308 ? value * 12.92 : 1.055 * value ** (1 / 2.4) - 0.055;
const fromScreen = (value: number) => value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
const unit = (value: number) => Math.min(Math.max(value, 0), 1);

/** Three columns, as `mat3` has them. */
type Matrix = readonly (readonly number[])[];
const times = (matrix: Matrix, color: Color) =>
  each([0, 0, 0], (_, row) => color.reduce((sum, value, column) => sum + value * (matrix[column]?.[row] ?? NaN), 0));
// `agxToneMapping` of three.js.
const agx = {
  toWide: [[0.6274, 0.0691, 0.0164], [0.3293, 0.9195, 0.0880], [0.0433, 0.0113, 0.8956]],
  fromWide: [[1.6605, -0.1246, -0.0182], [-0.5876, 1.1329, -0.1006], [-0.0728, -0.0083, 1.1187]],
  inset: [[0.8566271533, 0.1373189729, 0.1118982130], [0.0951212405, 0.7612419906, 0.0767994186], [0.0482516061, 0.1014390365, 0.8113023684]],
  outset: [[1.1271005818, -0.1413297635, -0.1413297635], [-0.1106066431, 1.1578237022, -0.1106066431], [-0.0164939387, -0.0164939387, 1.2519364066]],
} satisfies Record<string, Matrix>;

/** What the screen gets for a light, with the tone mapping of src/render/tone-mapping.ts. */
function shown(light: Color, { contrast, pale, shadows, lights }: Mood['picture']): Color {
  const logs = each(times(agx.inset, times(agx.toWide, light)), (value) => unit((Math.log2(Math.max(value, 1e-10)) + 12.47393) / (4.026069 + 12.47393)));
  const curved = each(logs, (x) => 15.5 * x ** 6 - 40.14 * x ** 5 + 31.96 * x ** 4 - 6.868 * x ** 3 + 0.4298 * x ** 2 + 0.1191 * x - 0.00232);
  const base = each(times(agx.fromWide, each(times(agx.outset, curved), (value) => Math.max(value, 0) ** 2.2)), (value) => Math.min(Math.max(value, 1e-4), 0.9999) ** (1 / 2.2));
  const { pivot, saturation: { strong, from: [low, high] }, between: [dark, bright] } = toneMapping;
  const steep = each(base, (value) => 1 / (((1 - value) / value * pivot / (1 - pivot)) ** contrast * (1 - pivot) / pivot + 1));
  const gray = luminance(steep);
  const colored = ease(((Math.max(...steep) - Math.min(...steep)) / Math.max(gray, 0.05) - low) / (high - low));
  const saturation = pale + (strong - pale) * colored;
  const share = ease((gray - dark) / (bright - dark));
  return each(steep, (value, i) => {
    const tint = (shadows[i] ?? NaN) + ((lights[i] ?? NaN) - (shadows[i] ?? NaN)) * share;
    return toScreen(unit((gray + (value - gray) * saturation) * (tint + (1 - tint) * colored)) ** 2.2);
  });
}

/** The same after the look: the exposure of the evening, then the gain and the bend of the lights. */
function filmed(color: Color, share: number, between: [number, number] | null, gain: number): Color {
  const value = luminance(color);
  const to = eveningBrightness(value, share, between ? (color[0] - color[2]) / Math.max(value, 0.02) : 0, between ?? undefined);
  const { color: richer, dark: { from: [least, most], share: ofDark } } = footage.evening;
  const rich = 1 + richer * share * (ofDark + (1 - ofDark) * ease((value - least) / (most - least)));
  const exposed = each(color, (part) => to + (part * to / Math.max(value, 1e-3) - to) * rich);
  const bright = 0.299 * exposed[0] + 0.587 * exposed[1] + 0.114 * exposed[2];
  const more = filmedBrightness(bright, gain) - bright;
  return each(exposed, (part) => unit(part + more));
}
const shownLuminance = (color: Color) => luminance(each(color, fromScreen));

/** The largest change of the relative luminance between two strokes of a flash, for surroundings of many colors and brightnesses. */
function largestRipples(sun: number, cape: number) {
  const { picture } = moodAt(sun, cape);
  // The surface of the cloud gets up to a third of the limit, see `glowLimit`.
  const bluish = lightningDrawing.color as unknown as Color;
  const flash = each(bluish, (part) => part / luminance(bluish) * lightningDrawing.glowLimit / 3);
  const most = { clean: 0, before: 0, lighter: 0 };
  for (const hue of [[1, 1, 1], [1.3, 0.95, 0.6], [1.6, 0.9, 0.35], [0.8, 1, 1.3], [0.6, 1, 1.5]] as Color[]) {
    for (let around = 0.001; around < 4; around *= 1.1) for (const part of [0.25, 0.5, 0.75, 1]) {
      const at = (light: number) => shown(each(hue, (value, i) => value / luminance(hue) * around + (flash[i] ?? NaN) * part * light), picture);
      const weaker = 1 - flashLight.ripple;
      most.clean = Math.max(most.clean, shownLuminance(at(1)) - shownLuminance(at(weaker)));
      const [high, low] = [at(flashShare(sun)), at(flashShare(sun) * weaker)];
      for (const [name, between] of [['before', null], ['lighter', warmBetween(sun)]] as const) for (const slope of [-1, 0, 0.1, 0.2, 1]) {
        const share = eveningShare(sun) * shareOverHorizon(slope, between !== null);
        const change = shownLuminance(filmed(high, share, between, gainAt(sun))) - shownLuminance(filmed(low, share, between, gainAt(sun)));
        most[name] = Math.max(most[name], Math.abs(change));
      }
    }
  }
  return most;
}

// WCAG 2.3.1 begins to count changes of 10% of white. `nightfall` and the evening pass over here, so every quarter of a degree there.
it('keeps the light between two strokes of a flash from counting as another flash, at every height of the sun', () => {
  for (const sun of [...steps(-5, 3, 32), 5.5, 7, 9, 10.5, 13, 16, 28, 45, 71]) {
    const { clean, before, lighter } = largestRipples(sun, 1800);
    for (const change of [before, lighter]) {
      expect(change, `sun at ${sun}`).toBeLessThan(0.1);
      expect(change, `sun at ${sun}`).toBeLessThan(clean);
    }
  }
});
