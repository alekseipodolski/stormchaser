import { expect, it } from 'vitest';
import { playback } from '../src/config/playback';
import { rainCurtain } from '../src/config/rain';
import { isCloudDrawn, parseCurtain, parseFieldOptions } from '../src/debug/field-options';
import { parseStorm } from '../src/debug/storm-fields';

it('reads the options of the field from the address', () => {
  expect(parseFieldOptions('')).toEqual({ grid: false });
  expect(parseFieldOptions('?grid&wind=25')).toEqual({ grid: true, windSpeed: 25 });
  expect(parseFieldOptions('?wind=0')).toEqual({ grid: false, windSpeed: 0 });
  for (const wrong of ['-1', 'strong', '', 'Infinity']) expect(parseFieldOptions(`?wind=${wrong}`)).toEqual({ grid: false });
});

it('reads the share of the blades from the address', () => {
  for (const share of [0, 0.5, 1]) expect(parseFieldOptions(`?grass=${share}`)).toEqual({ grid: false, blades: share });
  for (const wrong of ['-1', '2', 'much', '']) expect(parseFieldOptions(`?grass=${wrong}`)).toEqual({ grid: false });
});

it('leaves out the cloud only if the address says so', () => {
  expect(isCloudDrawn('?cloud=0')).toBe(false);
  for (const search of ['', '?cloud', '?cloud=1', '?grass=0']) expect(isCloudDrawn(search)).toBe(true);
});

it('reads how the upper end of the rain is drawn from the address', () => {
  for (const kind of [0, 1, 2, 3, 4]) expect(parseCurtain(`?curtain=${kind}`)).toBe(kind);
  for (const search of ['', '?curtain', '?curtain=5', '?curtain=thin']) expect(parseCurtain(search)).toBe(rainCurtain.kind);
});

it('reads the moment of the storm from the address', () => {
  expect(parseStorm('')).toEqual({ time: playback.start, playing: true });
  expect(parseStorm('?storm=0&pause')).toEqual({ time: 0, playing: false });
  for (const wrong of ['-1', 'soon', '', 'Infinity', '1e9']) {
    expect(parseStorm(`?storm=${wrong}`)).toEqual({ time: playback.start, playing: true });
  }
});
