import { describe, expect, it } from 'bun:test';
import { air, groundAlbedo, hazeDays, sun } from '../src/config/sky';
import {
  ambientLight, angleCosine, buildSkyTables, distanceToGround, distanceToTop, horizonSine, lightAlong, luminance, skyLight,
  sunlight, transmittanceAlong,
} from '../src/render/sky-model';
import type { SkyTables } from '../src/render/sky-model';

const { exp, PI, sin } = Math;
const tables = buildSkyTables();
const [usual, thick] = [buildSkyTables(hazeDays.usual), buildSkyTables(hazeDays.thick)];
const sine = (degrees: number) => sin(degrees * PI / 180);
const elevations = [90, 60, 40, 20, 10, 5, 2, 1, 0, -1, -3, -6];

const redness = (height: number, elevation: number) => {
  const [red, , blue] = sunlight(tables, height, sine(elevation));
  return red / blue;
};

/** The sky opposite the sun, which is 60° high. */
const awayFromSun = (elevation: number) => skyLight(tables, {
  height: 2, mu: sine(elevation), muSun: sine(60), nu: angleCosine(sine(elevation), sine(60), PI),
}, 200);

/** Blue against red opposite the sun, which is 32° high as at 18:00. */
const bluenessAt = (day: SkyTables, elevation: number) => {
  const [red, , blue] = skyLight(day, {
    height: 2, mu: sine(elevation), muSun: sine(32), nu: angleCosine(sine(elevation), sine(32), PI),
  }, 200);
  return blue / red;
};

describe('geometry', () => {
  it('sees the horizon where the sphere has it', () => {
    // The usual rule: 3.57 km times the root of the height in meters.
    const height = 100;
    const edge = horizonSine(height);
    expect(distanceToGround(height, edge - 1e-9)).toBeCloseTo(35_700, -3);
    expect(distanceToGround(height, edge + 1e-6)).toBeNull();
    expect(distanceToGround(2, -1)).toBeCloseTo(2, 6);
    expect(distanceToTop(0, 1)).toBeCloseTo(air.top, 3);
    expect(distanceToTop(0, 0)).toBeCloseTo(Math.sqrt(air.top * (2 * air.planetRadius + air.top)), 3);
  });
});

describe('clear air', () => {
  it('weakens vertical light as the formula of the exponential atmosphere says', () => {
    const { rayleigh, ozone } = air;
    const haze = hazeDays.clear;
    const measured = transmittanceAlong(haze, 0, 1, air.top, 40);
    for (const [c, value] of measured.entries()) {
      const depth = (rayleigh.scattering[c] ?? NaN) * rayleigh.scaleHeight * (1 - exp(-air.top / rayleigh.scaleHeight))
        + (haze.scattering + haze.absorption) * haze.scaleHeight + (ozone.absorption[c] ?? NaN) * ozone.halfWidth;
      expect(value / exp(-depth)).toBeCloseTo(1, 2);
    }
  });

  // Direct sunlight in clear weather falls as exp(-0.21 / sin(elevation)) on average, from measurements of the National
  // Bureau of Standards; known from a search summary of an article in the Journal of the IES, 1984. The air of the
  // game only has to be similar.
  it.each([90, 60, 40, 30])('lets about as much sunlight through as measured with the sun at %i°', (elevation) => {
    const share = luminance(sunlight(tables, 0, sine(elevation))) / sun.illuminance;
    expect(share / exp(-0.21 / sine(elevation))).toBeGreaterThan(0.9);
    expect(share / exp(-0.21 / sine(elevation))).toBeLessThan(1.1);
  });

  it('gives less light the lower the sun is, and nothing far below the horizon', () => {
    for (const height of [0, 1000, 12_000]) {
      const light = elevations.map((elevation) => {
        const { above, below } = ambientLight(tables, height, sine(elevation));
        return [luminance(sunlight(tables, height, sine(elevation))), luminance(above), luminance(below)];
      });
      for (const [i, values] of light.slice(1).entries()) {
        // With the sun straight up the brightest part of the sky is also the one that counts most, so 90° is left out.
        if (i > 0) for (const [k, value] of values.entries()) expect(value).toBeLessThanOrEqual(light[i]?.[k] ?? NaN);
      }
      expect(light.flat().every((value) => value >= 0)).toBe(true);
    }
    expect(luminance(ambientLight(tables, 0, sine(-20)).above)).toBeLessThan(1e-6);
  });

  it('makes a low sun red, and leaves it less so high above the ground', () => {
    expect(redness(0, 5)).toBeGreaterThan(2 * redness(0, 60));
    expect(redness(10_000, 5)).toBeLessThan(redness(0, 5) / 2);
  });

  it('lights the top of a storm after sunset on the ground', () => {
    expect(luminance(sunlight(tables, 0, sine(-1.5)))).toBe(0);
    expect(luminance(sunlight(tables, 12_000, sine(-1.5)))).toBeGreaterThan(1);
  });

  it('has a blue sky overhead at noon and a white one at the horizon', () => {
    const [blueness, whiteness] = [awayFromSun(60), awayFromSun(1)].map(([red, , blue]) => blue / red);
    expect(blueness).toBeGreaterThan(2.5);
    expect(whiteness).toBeLessThan(1.6);
  });
});

describe('haze', () => {
  const ray = { height: 2, mu: 0, muSun: sine(24), nu: angleCosine(0, sine(24), 2) };

  it('hides more with the distance and ends in the color of the horizon', () => {
    const steps = [1e3, 1e4, 5e4, 1e5, 2e5].map((distance) => lightAlong(tables, ray, distance, 200));
    for (const [i, { light, transmittance }] of steps.slice(1).entries()) {
      expect(luminance(light)).toBeGreaterThan(luminance(steps[i]?.light ?? [NaN, NaN, NaN]));
      expect(luminance(transmittance)).toBeLessThan(luminance(steps[i]?.transmittance ?? [NaN, NaN, NaN]));
    }
    const horizon = luminance(skyLight(tables, { ...ray, mu: sine(0.1), nu: angleCosine(sine(0.1), sine(24), 2) }, 400));
    expect(luminance(steps.at(-1)?.light ?? [NaN, NaN, NaN]) / horizon).toBeGreaterThan(0.9);
  });

  it('has the visual range that src/config/sky.ts names', () => {
    // Koschmieder: a black object disappears where 2% of the light is left.
    for (const [day, range] of [[tables, 100_000], [usual, 40_000], [thick, 20_000]] as const) {
      const green = lightAlong(day, ray, range, 400).transmittance[1];
      expect(green).toBeGreaterThan(0.01);
      expect(green).toBeLessThan(0.05);
    }
  });

  it('whitens the horizon on a hazy day and leaves the sky blue high up', () => {
    expect(bluenessAt(thick, 5)).toBeLessThan(bluenessAt(usual, 5));
    expect(bluenessAt(usual, 5)).toBeLessThan(bluenessAt(tables, 5));
    expect(bluenessAt(thick, 5)).toBeLessThan(1.6); // white as in the test of the clear air above
    expect(bluenessAt(thick, 70)).toBeGreaterThan(1.5);
  });
});

it('lights the ground from below the clouds with the color of the ground', () => {
  const { below } = ambientLight(tables, 0, sine(60));
  const { above } = ambientLight(tables, 0, sine(60));
  const direct = sunlight(tables, 0, sine(60));
  for (const c of [0, 1, 2] as const) {
    expect(below[c] / (groundAlbedo[c] * (direct[c] * sine(60) + above[c]))).toBeCloseTo(1, 1);
  }
});
