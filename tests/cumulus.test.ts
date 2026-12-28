import { describe, expect, it } from 'bun:test';
import { generateSounding } from '../src/atmosphere/hodograph';
import { dayIndices } from '../src/atmosphere/indices';
import { cumulusDrawing, cumulusField, cumulusNearStorm } from '../src/config/cumulus';
import { hodographs } from '../src/config/day';
import { anvilRimAt, cloudAt, cloudFrame, createCloudField } from '../src/storm/cloud';
import {
  createCumulusField, cumulusDistance, cumulusHeldAt, cumulusHeldBack, cumulusLife, cumulusLumpsReach, cumulusPlaces, cumulusShapes,
} from '../src/storm/cumulus';
import type { Cumulus } from '../src/storm/cumulus';
import { createPrecipitationField } from '../src/storm/precipitation';
import type { StormState } from '../src/storm/types';
import { createWindField } from '../src/storm/wind';

const fieldFor = (qv0: number, seed = 1) => {
  const sounding = generateSounding({ qv0, hodograph: hodographs.moderate });
  const indices = dayIndices(sounding);
  return { indices, field: createCumulusField(sounding, indices, seed) };
};
const { tile, cells, coarse } = cumulusField;
const sum = (values: readonly number[]) => values.reduce((total, value) => total + value, 0);
const median = (values: readonly number[]) => values.toSorted((a, b) => a - b)[Math.floor(values.length / 2)] ?? NaN;
const area = (clouds: readonly Cumulus[]) => sum(clouds.map(({ width }) => width ** 2));

describe('cumulus around the storm', () => {
  const [dry, usual, moist] = [fieldFor(0.012), fieldFor(0.014), fieldFor(0.016)];
  const usualDays = [usual, fieldFor(0.014, 2), fieldFor(0.014, 3)];
  const days = [dry, moist, ...usualDays];

  it('has its base above the LCL, at about 1300 m on the usual day', () => {
    // The measured bases are at the LCL. The author chose 1300 m for the look, and the height follows the LCL of the day.
    for (const { indices, field } of days) expect(field.base).toBe(cumulusField.base * indices.lcl);
    expect(Math.abs(usual.field.base - 1300)).toBeLessThan(20);
  });

  it('covers more of the sky on a moist day, as much as was measured at the ARM site', () => {
    expect(dry.field.cover).toBeLessThan(usual.field.cover);
    expect(usual.field.cover).toBeLessThan(moist.field.cover);
    // Oktem and Romps 2021, the mean of days with cumulus in all seasons: 0.12 at 14 h, about 0.09 at 16 h and 0.01 at 18 h, the last two by eye from
    // their figure. The usual day lies between the first two. The author found the 0.22 from before, near the values of Berg et al., too many clouds.
    for (const { field: { cover } } of usualDays) {
      expect(cover).toBeGreaterThan(0.09);
      expect(cover).toBeLessThan(0.12);
    }
    expect(dry.field.cover).toBeGreaterThan(0.01);
    expect(dry.field.cover).toBeLessThan(0.09);
    // Berg et al. 2006, Figure 1, summer days, 17 to 18 CST: 0.1 to 0.23.
    expect(moist.field.cover).toBeGreaterThan(0.1);
    expect(moist.field.cover).toBeLessThan(0.23);
  });

  // Oktem and Romps 2021. Their days have an LCL of 1.5 km on average, so 480 m and 3.8 km are 0.32 and 2.5 times its height.
  it('has the measured sizes: the width weighted by the area is about the height of the LCL', () => {
    for (const { indices: { lcl }, field: { clouds } } of days) {
      const weighted = sum(clouds.map(({ width }) => width ** 3)) / area(clouds);
      expect(weighted / lcl).toBeGreaterThan(0.75);
      expect(weighted / lcl).toBeLessThan(1.25);
      // 5% were measured on each side. The smaller ones are left out: they were the loose crumbs that the author did not want.
      expect(clouds.filter(({ width }) => width < 0.32 * lcl)).toHaveLength(0);
      expect(area(clouds.filter(({ width }) => width > 2.5 * lcl)) / area(clouds)).toBeLessThan(0.1);
    }
  });

  it('has the measured thickness: 400 to 600 m for about 1 km, and nothing like a tower', () => {
    for (const { field: { clouds, thickest } } of days) {
      const thickness = median(clouds.filter(({ width }) => width > 800 && width < 1200).map(({ height }) => height));
      expect(thickness).toBeGreaterThan(400);
      expect(thickness).toBeLessThan(600);
      expect(Math.max(...clouds.map(({ height }) => height))).toBeLessThanOrEqual(cumulusField.thickest);
      expect(thickest).toBeLessThanOrEqual(cumulusField.thickest); // also with the lumps on them
    }
  });

  it('has flat small clouds: only at their largest are they as thick as wide', () => {
    for (const { field: { clouds } } of days) {
      const shapes = clouds.filter(({ width }) => width < 600).map(({ width, height }) => height / width);
      // In the photo of ARM (Oklahoma, picture 4947) they are about a third to a half as thick as wide, by eye.
      expect(median(shapes)).toBeGreaterThan(0.25);
      expect(median(shapes)).toBeLessThan(0.6);
      expect(Math.max(...shapes)).toBeLessThan(1);
    }
  });

  it('has a third of clouds that dissolve', () => {
    // Lareau et al. 2018: 37% of 1791 have no rising air at the base.
    for (const { field: { clouds } } of days) {
      const share = clouds.filter(({ dissolving }) => dissolving > 0).length / clouds.length;
      expect(share).toBeGreaterThan(0.29);
      expect(share).toBeLessThan(0.45);
    }
  });

  // Measured are 2.7 to 3.1 heights of the LCL from one cloud to the next (Oktem and Romps 2021). The author chose banks with wide empty sky between them
  // instead, by photos of Kansas, so here the clouds have to be closer than by chance, where the measured ones are farther apart.
  it('gathers the clouds in banks where they run into each other, with empty sky between', () => {
    for (const { indices: { lcl }, field: { clouds, cover } } of days) {
      const squares = Math.round(tile / (2.83 * lcl));
      const counts = Array.from({ length: squares ** 2 }, () => 0);
      for (const { x, y } of clouds) {
        const at = Math.floor(y / tile * squares) * squares + Math.floor(x / tile * squares);
        counts[at] = (counts[at] ?? 0) + 1;
      }
      const mean = sum(counts) / counts.length;
      // Variance of the number in squares, by its mean: 1 if they are placed by chance, less if evenly, more in groups.
      expect(sum(counts.map((count) => (count - mean) ** 2)) / counts.length / mean).toBeGreaterThan(1);
      const empty = counts.filter((count) => count === 0).length / counts.length;
      expect(empty).toBeGreaterThan(2 * Math.exp(-mean)); // twice what there would be by chance
      expect(cover).toBeLessThan(0.75 * Math.PI / 4 * area(clouds) / tile ** 2);
    }
  });

  it('gives the same clouds for the same seed and others for another one', () => {
    expect(fieldFor(0.014).field.shapes).toEqual(usual.field.shapes);
    expect(fieldFor(0.014).field.places).toEqual(usual.field.places);
    expect(fieldFor(0.014, 2).field.shapes).not.toEqual(usual.field.shapes);
  });

  it('never lets a ray pass the edge of a cloud, also with the lumps on it', () => {
    const { square, height } = cumulusShapes;
    const { away, awayHigh } = cumulusPlaces;
    for (const { field: { shapes, places, thickest } } of days) {
      let wrong = 0;
      for (let j = 0; j < cells; j++) {
        for (let i = 0; i < cells; i++) {
          const cell = 4 * (j * cells + i);
          const place = 4 * (Math.floor(j * coarse / cells) * coarse + Math.floor(i * coarse / cells));
          const [top, high = NaN] = [1e6 * (shapes[cell + square] ?? NaN), 1000 * (shapes[cell + height] ?? NaN)];
          const reach = cumulusLumpsReach(high);
          const isCloudAt = (over: number) => cumulusDistance(over, top, high) < reach;
          if (isCloudAt(0) && (places[place + away] ?? NaN) > 0) wrong++;
          if (isCloudAt(cumulusField.level) && (places[place + awayHigh] ?? NaN) > 0) wrong++;
          if (isCloudAt(thickest + cumulusDrawing.headroom)) wrong++;
        }
      }
      expect(wrong).toBe(0);
    }
  });

  it('is held down by the storm only while there is one', () => {
    const storm = { develops: true };
    expect(cumulusHeldBack(storm, { phase: 'tower', phaseProgress: 0, mesoV: 0 })).toBe(0);
    expect(cumulusHeldBack(storm, { phase: 'tornado', phaseProgress: 0.5, mesoV: 25 })).toBe(1);
    expect(cumulusHeldBack(storm, { phase: 'decay', phaseProgress: 1, mesoV: 0 })).toBe(0);
    expect(cumulusHeldBack({ develops: false }, { phase: 'tower', phaseProgress: 1, mesoV: 0 })).toBe(0);
  });

  describe('near the anvil', () => {
    const sounding = generateSounding({ qv0: 0.014, hodograph: hodographs.moderate });
    const { indices } = usual;
    const storm = createCloudField(sounding, indices, createPrecipitationField(sounding, indices, createWindField(sounding, 1), 1), 1);
    const [atRim, open] = cumulusNearStorm.anvil;
    const openShadow = cumulusNearStorm.shadow[1];
    // At 900 s the anvil is young, at 5400 s it is long.
    const frames = [900, 1400, 2400, 5400].map((time) => {
      const state: StormState = {
        time, phase: 'tornado', phaseProgress: 0.5, cycle: 0, pos: [0, 0], motion: indices.motion, mesoV: 25, mesoR: 2500, rfd: 1, tornado: null,
      };
      return { frame: cloudFrame(storm, state), heldBack: cumulusHeldBack(storm, state) };
    });
    const places: [number, number][] = [];
    for (let x = -60_000; x <= 100_000; x += 2000) for (let y = -60_000; y <= 60_000; y += 2000) places.push([x, y]);

    it('has none under the anvil and around it, however long they last', () => {
      for (const { frame, heldBack } of frames) {
        let under = 0;
        for (const [x, y] of places) {
          const rim = anvilRimAt(frame, x, y);
          if (rim > atRim) continue;
          under++;
          expect(cumulusLife(1, cumulusHeldAt(Math.hypot(x, y), rim, Infinity, heldBack))).toBeCloseTo(0, 9);
        }
        expect(under).toBeGreaterThan(50);
      }
    });

    it('has all of them far away', () => {
      for (const { frame, heldBack } of frames) {
        const far = places.filter(([x, y]) => Math.hypot(x, y) >= cumulusNearStorm.distance[1] && anvilRimAt(frame, x, y) >= open);
        expect(far.length).toBeGreaterThan(1000);
        for (const [x, y] of far) expect(cumulusLife(0, cumulusHeldAt(Math.hypot(x, y), anvilRimAt(frame, x, y), openShadow, heldBack))).toBe(1);
      }
    });

    it('lets them shrink step by step on the way to it', () => {
      for (const lasting of [0.1, 0.5, 1]) {
        let before = 1;
        for (let rim = open; rim >= atRim; rim -= 50) {
          const life = cumulusLife(lasting, cumulusHeldAt(Infinity, rim, Infinity, 1));
          expect(life).toBeLessThanOrEqual(before + 1e-9);
          expect(before - life).toBeLessThan(0.1);
          before = life;
        }
        expect(before).toBeCloseTo(0, 9);
      }
    });

    it('knows where the rim of the drawn anvil is', () => {
      for (const { frame } of frames) {
        const height = frame.field.top - 400;
        let clouds = 0;
        for (const [x, y] of places) {
          if (cloudAt(frame, [x, y, height]) === 0) continue;
          clouds++;
          expect(anvilRimAt(frame, x, y)).toBeLessThan(atRim);
        }
        expect(clouds).toBeGreaterThan(50);
      }
    });
  });
});
