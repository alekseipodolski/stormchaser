import { expect, it } from 'vitest';
import { parseFieldOptions } from '../src/debug/field-options';

it('reads the options of the field from the address', () => {
  expect(parseFieldOptions('')).toEqual({ grid: false });
  expect(parseFieldOptions('?grid&wind=25&time=0')).toEqual({ grid: true, windSpeed: 25, time: 0 });
  expect(parseFieldOptions('?wind=-1&time=soon')).toEqual({ grid: false });
  expect(parseFieldOptions('?wind=&time=Infinity')).toEqual({ grid: false });
});
