import { describe, expect, it } from 'vitest';
import { flashLight } from '../src/config/lightning';
import { footage } from '../src/config/footage';
import { moods } from '../src/config/mood';
import { lightningDrawing } from '../src/config/rain';
import { toneMapping } from '../src/config/sky';
import { linesOf, parseFootage } from '../src/debug/footage-fields';
import { withValue } from '../src/debug/radios';
import { eveningBrightness, eveningShare, shareOverHorizon, warmBetween } from '../src/render/evening-exposure';
import { filmedBrightness, lensWeights, noiseStrength } from '../src/render/footage';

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
    const curve = steps(0, 1, 1000).map(filmedBrightness);
    for (const [i, value] of curve.slice(0, 331).entries()) expect(value).toBeCloseTo(i / 1000, 9);
    expect(filmedBrightness(0.65)).toBeCloseTo(0.65 * 1.05, 9);
    expect(curve.at(-1)).toBeLessThan(0.95);
    const slopes = curve.slice(1).map((value, i) => 1000 * (value - (curve[i] ?? NaN)));
    expect(Math.min(...slopes)).toBeGreaterThan(0);
    expect(jump(slopes)).toBeLessThan(0.01);
  });

  it('has less noise by night, without a jump', () => {
    expect([71.4, 30.4, 7.6].map(noiseStrength)).toEqual([0.7, 0.7, 0.7]);
    expect(noiseStrength(-3.1)).toBeCloseTo(0.4, 9);
    expect(jump(steps(-10, 60, 350).map(noiseStrength))).toBeLessThan(0.03);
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

/** The curve of the tone mapping for gray, src/render/tone-mapping.ts and `agxToneMapping` of three.js. Gives relative luminance. */
function shownLuminance(light: number, contrast: number): number {
  const x = Math.min(Math.max((Math.log2(Math.max(light, 1e-10)) + 12.47393) / (4.026069 + 12.47393), 0), 1);
  const base = 15.5 * x ** 6 - 40.14 * x ** 5 + 31.96 * x ** 4 - 6.868 * x ** 3 + 0.4298 * x ** 2 + 0.1191 * x - 0.00232;
  const { pivot } = toneMapping;
  return (1 / (((1 - base) / base * pivot / (1 - pivot)) ** contrast * (1 - pivot) / pivot + 1)) ** 2.2;
}
const toScreen = (value: number) => value <= 0.0031308 ? value * 12.92 : 1.055 * value ** (1 / 2.4) - 0.055;
const fromScreen = (value: number) => value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;

/** The largest change of what is shown between two strokes, for a light of the flash up to `most` and any other light. */
function largestRipple(most: number, show: (light: number) => number): number {
  let change = 0;
  for (let around = 0.0005; around < 5; around *= 1.03) for (const part of steps(0.1, 1, 9)) {
    change = Math.max(change, show(around + most * part) - show(around + most * part * (1 - flashLight.ripple)));
  }
  return change;
}

it('does not make the light between two strokes of a flash change by more than the clean picture does', () => {
  // The surface of the cloud gets up to a third of the limit, see `glowLimit`.
  const light = lightningDrawing.glowLimit / 3;
  for (const [elevation, { picture: { contrast } }] of moods) {
    const clean = (value: number) => shownLuminance(value, contrast);
    const usual = largestRipple(light, clean);
    for (const share of steps(0, 1, 10)) for (const warmth of [0, 0.15, 0.3]) {
      const filmed = (value: number) => fromScreen(filmedBrightness(eveningBrightness(toScreen(clean(value)), share, warmth)));
      expect(largestRipple(light * footage.flashes, filmed), `sun at ${elevation}`).toBeLessThan(usual);
      expect(largestRipple(light * footage.flashes, filmed)).toBeLessThan(0.1); // what WCAG 2.3.1 begins to count
    }
  }
});
