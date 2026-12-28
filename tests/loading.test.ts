import { describe, expect, it } from 'bun:test';
import { course, loading as config } from '../src/config/loading';
import { blocksOf, courseEnd, coverAt, halvesOf, jumpBefore, rows } from '../src/game/loading/course';
import type { BootState } from '../src/game/boot-signals';
import { litBy } from '../src/game/loading/screen';
import { cameraDate, playSign, rowLength, rowSign, write } from '../src/game/loading/signs';
import type { Drawing } from '../src/game/loading/signs';

const nothing: BootState = { hasScene: false, hasStorm: false, shaders: { built: 0, all: 0 }, hasPicture: false, isRunning: false };
const picture = ({ width, height, isLit }: Drawing) =>
  Array.from({ length: height }, (_, y) => Array.from({ length: width }, (__, x) => isLit(x, y) ? '#' : '.').join(''));

describe('the row of the loading', () => {
  it('lights the share of every finished step', () => {
    const steps: Partial<BootState>[] = [
      {}, { hasScene: true }, { shaders: { built: 5, all: 9 } }, { hasStorm: true }, { shaders: { built: 9, all: 37 } },
      { shaders: { built: 36, all: 37 } }, { shaders: { built: 37, all: 37 } }, { hasPicture: true }, { isRunning: true },
    ];
    let state = nothing;
    expect(steps.map((step) => litBy(state = { ...state, ...step }))).toEqual([1, 3, 4, 7, 8, 17, 18, 20, 20]);
    expect(rowLength).toBe(20);
  });

  it('is full with the picture also where there are fewer or more shaders than usual', () => {
    const drawn = { ...nothing, hasScene: true, hasStorm: true, hasPicture: true };
    for (const built of [8, config.shaders, 60]) expect(litBy({ ...drawn, shaders: { built, all: built } })).toBe(rowLength);
    expect(litBy({ ...nothing, shaders: { built: 60, all: 60 } })).toBe(config.row.code + config.row.shaders);
  });

  it('is drawn as rectangles and a line of points', () => {
    const [first = '', , , middle = ''] = picture(rowSign(2));
    expect(first).toBe(`##.##${'.'.repeat(54)}`);
    expect(middle).toBe(Array.from({ length: 20 }, () => '##').join('.'));
  });
});

describe('the signs', () => {
  it('write time and day of the game without a year', () => {
    expect(cameraDate({ year: 2016, month: 5, day: 21, hour: 18.5 })).toEqual(['PM 6:30', 'MAY 21']);
    expect(cameraDate({ year: 2016, month: 1, day: 3, hour: 0 })).toEqual(['AM 12:00', 'JAN 3']);
    expect(cameraDate({ year: 2016, month: 12, day: 31, hour: 12 + 5 / 60 })).toEqual(['PM 12:05', 'DEC 31']);
  });

  it('have a drawing for every letter that a date can need', () => {
    for (let month = 1; month <= 12; month++) {
      for (const text of cameraDate({ year: 2016, month, day: 20, hour: month })) {
        for (const sign of text.replaceAll(' ', '')) expect(picture(write(sign)).join(''), sign).toContain('#');
      }
    }
    expect(picture(write('P1'))).toEqual(['####....#..', '#...#..##..', '#...#...#..', '####....#..', '#.......#..', '#.......#..', '#......###.']);
  });

  it('have a triangle one point higher than a letter', () => {
    expect(picture(playSign).every((line) => line.length === playSign.width)).toBe(true);
    expect(playSign.height).toBe(write('8').height + 1);
  });
});

for (const isSmall of [false, true]) {
  describe(`the course of the blocks ${isSmall ? 'on a phone' : 'on a computer'}`, () => {
    const blocks = blocksOf(isSmall);
    const count = (time: number, cover: string) => blocks.filter((block) => coverAt(block, time) === cover).length;

    it('covers the whole picture once', () => {
      const seen = new Set(blocks.flatMap(({ x, row, width }) => Array.from({ length: width }, (_, i) => `${x + i},${row}`)));
      expect(seen.size).toBe(halvesOf(isSmall) * rows);
      expect(blocks.reduce((sum, { width }) => sum + width, 0)).toBe(seen.size);
    });

    it('takes the ground away for good, and leaves nothing at its end', () => {
      expect(count(0, 'ground')).toBeGreaterThan(blocks.length / 2);
      let before = blocks.length;
      for (const jump of course.jumps) {
        const now = count(jump, 'ground');
        expect(now).toBeLessThanOrEqual(before);
        before = now;
      }
      expect(count(courseEnd, 'nothing')).toBe(blocks.length);
      expect(courseEnd).toBeLessThanOrEqual(833);
    });

    // The flashes were counted for exactly this pattern. If this fails on purpose, they have to be counted again.
    it('is the one whose flashes were counted', () => {
      const all = course.jumps.map((jump) => blocks.map((block) => coverAt(block, jump)).join()).join(';');
      expect([...all].reduce((sum, letter) => (Math.imul(sum, 31) + letter.charCodeAt(0)) | 0, 0)).toBe(isSmall ? -1653672012 : -1198257704);
    });
  });
}

it('changes only at the jumps', () => {
  expect([0, 66, 67, 832, 833, 5000].map(jumpBefore)).toEqual([0, 0, 67, 800, 833, 833]);
});
