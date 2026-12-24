import { expect, it } from 'vitest';
import { playback } from '../src/config/playback';
import { parseFieldOptions } from '../src/debug/field-options';
import { parseStorm } from '../src/debug/storm-fields';

it('reads the options of the field from the address', () => {
  expect(parseFieldOptions('')).toEqual({ grid: false });
  expect(parseFieldOptions('?grid&wind=25')).toEqual({ grid: true, windSpeed: 25 });
  expect(parseFieldOptions('?wind=0')).toEqual({ grid: false, windSpeed: 0 });
  for (const wrong of ['-1', 'strong', '', 'Infinity']) expect(parseFieldOptions(`?wind=${wrong}`)).toEqual({ grid: false });
});

it('reads the moment of the storm from the address', () => {
  expect(parseStorm('')).toEqual({ time: playback.start, playing: true });
  expect(parseStorm('?storm=0&pause')).toEqual({ time: 0, playing: false });
  for (const wrong of ['-1', 'soon', '', 'Infinity', '1e9']) {
    expect(parseStorm(`?storm=${wrong}`)).toEqual({ time: playback.start, playing: true });
  }
});
