import { describe, expect, it } from 'bun:test';
import { parseCamera } from '../src/debug/camera-pose';
import { parseTime } from '../src/game/clock';
import { drawnWidth, fileName, inTurn, median, readOptions, splitBuild } from '../tools/look/options';
import type { Given } from '../tools/look/options';
import { privateBytes } from '../tools/look/private-memory';
import { sheetPage } from '../tools/look/sheet';
import { trembling } from '../tools/look/trembling';
import views from '../tools/look/views.json';

const given: Given = { build: ['main'], view: ['near'], out: 'x' };

describe('named views', () => {
  it.each(Object.entries(views))('%s has an address that the game understands', (_, { address }) => {
    expect(parseCamera(`?${address}`)).not.toBeNull();
    const query = new URLSearchParams(address);
    expect(Number(query.get('storm'))).toBeGreaterThanOrEqual(0);
    if (query.has('time')) expect(parseTime(`?${address}`)).not.toBeNull();
  });

  it('have titles that tell them apart on a sheet', () => {
    const titles = Object.values(views).map(({ title }) => title);
    expect(titles.filter((title, i) => titles.indexOf(title) !== i)).toEqual([]);
  });
});

describe('parameters', () => {
  it('fills in what is not given', () => {
    expect(readOptions('sheet', { ...given, build: ['main', 'draft/x'] }, views)).toMatchObject({
      builds: ['main', 'draft/x'], labels: ['Сейчас', 'Стало'], size: { width: 1920, height: 1080 }, ratio: 1,
      area: { x: 0, y: 0, width: 1920, height: 1080 }, port: 0,
    });
  });

  it('takes names with commas and keeps an address whole', () => {
    const address = 'seed=1&storm=1410&camera=-9000,14000,1.8,100,24';
    const { views: chosen } = readOptions('shots', { ...given, view: ['near,w2', address] }, views);
    expect(chosen.map(({ name }) => name)).toEqual(['near', 'w2', 'seed-1-storm-1410-camera--9000-14000-1.8-100-24']);
    expect(chosen[2]?.address).toBe(address);
  });

  it('measures the area in pixels of the picture', () => {
    expect(readOptions('tremble', { ...given, size: '1120x640', ratio: '2', area: '0,200,2240,1080' }, views).area)
      .toEqual({ x: 0, y: 200, width: 2240, height: 1080 });
    expect(() => readOptions('tremble', { ...given, size: '1120x640', area: '0,200,2240,1080' }, views)).toThrow('not inside');
  });

  it.each<[Given, string]>([
    [{ build: ['main'], view: ['near'] }, '--out is missing'],
    [{ out: 'x', view: ['near'] }, '--build is missing'],
    [{ out: 'x', build: ['main'] }, '--view is missing'],
    [{ ...given, view: ['nowhere'] }, 'no view "nowhere"'],
    [{ ...given, view: ['constructor'] }, 'no view "constructor"'],
    [{ ...given, size: '1920' }, '--size'],
    [{ ...given, mode: ['paused'] }, 'does not use --mode'],
  ])('refuses %j', (wrong, message) => {
    expect(() => readOptions('shots', wrong, views)).toThrow(message);
  });

  it('refuses a sheet that is too large for the browser', () => {
    const picture = Array.from({ length: 41 }, (_, i) => `${i}=x.png`);
    expect(() => readOptions('sheet', { out: 'x', picture }, views)).toThrow('at most 40');
    expect(readOptions('sheet', { out: 'x', picture: picture.slice(1) }, views).pictures).toHaveLength(40);
  });

  it('takes an address with a build', () => {
    expect(splitBuild('draft/x')).toEqual({ place: 'draft/x', address: '' });
    expect(splitBuild('draft/x?ratio=1.5&grass=0')).toEqual({ place: 'draft/x', address: 'ratio=1.5&grass=0' });
  });

  it('expects fewer pixels only where the address asks for them', () => {
    expect(drawnWidth(1728, 2, '?panel=off&ratio=1.5')).toBe(2592);
    expect(drawnWidth(1728, 1, '?ratio=1.5')).toBe(1728);
    expect(drawnWidth(1728, 2, '?panel=off')).toBe(3456);
  });

  it('makes names for files', () => {
    expect(fileName('draft/form-6b-joined')).toBe('draft-form-6b-joined');
    expect(fileName('../x')).toBe('x');
  });
});

const frames = (...values: number[][]) => values.map((frame) => new Uint8Array(frame));

describe('trembling', () => {
  it('is nothing for a still picture and for a steady change', () => {
    expect(trembling(frames([10, 10], [10, 13], [10, 16], [10, 19]))).toMatchObject({ mean: 0, p99: 0, share: 0 });
  });

  it('counts a pixel that jumps there and back', () => {
    const { worst, ...numbers } = trembling(frames([10, 10], [10, 18], [10, 10], [10, 18]));
    expect(numbers).toEqual({ mean: 4, p99: 8, share: 50 });
    expect([...worst]).toEqual([0, 8]);
  });

  it('does not let a single pixel out of a thousand into the 99th percentile', () => {
    const still = Array.from({ length: 1000 }, () => 50);
    expect(trembling(frames(still, still.with(0, 90), still))).toMatchObject({ mean: 0.04, p99: 0, share: 0.1 });
  });

  it('works from its source text alone, as in the page', () => {
    const copy = new Function(`return (${trembling.toString()})`)() as typeof trembling;
    expect(copy(frames([0], [6], [0]))).toMatchObject({ mean: 6, p99: 6, share: 100 });
  });
});

it('adds up private variables as WGSL lays them out', () => {
  expect(privateBytes('var<private> a : f32;\nvar<private> b : vec3<f32>;\nvar<private> c : array<vec3<f32>, 2>;')).toBe(4 + 12 + 32);
  expect(privateBytes('struct S {\n a : vec3<f32>,\n b : f32,\n c : f32\n}\nvar<private> s : S;\nvar<private> m : mat3x3<f32>;')).toBe(32 + 48);
});

it('measures the builds in turn and takes the middle', () => {
  expect([0, 1, 2].map((round) => inTurn(['a', 'b', 'c'], round).join(''))).toEqual(['abc', 'bca', 'cab']);
  expect(median([9, 1, 5])).toBe(5);
});

it('writes labels into the sheet as text', () => {
  const page = sheetPage([{ label: 'a <b> & "c"', source: 'data:,' }], 2);
  expect(page).toContain('a &lt;b> &amp; &quot;c&quot;');
  expect(page).toContain('repeat(2, 960px)');
});
