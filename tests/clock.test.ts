import { expect, it } from 'bun:test';
import { startTime } from '../src/config/sky';
import { parseCamera } from '../src/debug/camera-pose';
import { formatHour, parseTime, withHour } from '../src/game/clock';

it('reads the date and the time from the address', () => {
  expect(parseTime('?date=2024-12-21&time=07:45')).toEqual({ year: 2024, month: 12, day: 21, hour: 7.75 });
  expect(parseTime('?time=00:00')).toEqual({ ...startTime, hour: 0 });
  expect(parseTime('')).toEqual(startTime);
});

it.each(['date=2023-02-29', 'date=2024-13-01', 'date=2024-1-1', 'date=today', 'time=24:00', 'time=7:45', 'time=12:60', 'time='])(
  'uses the default instead of %s', (search) => {
    expect(parseTime(`?${search}`)).toEqual(startTime);
  });

it('writes the time back and keeps the rest of the address', () => {
  expect(formatHour(18.5)).toBe('18:30');
  expect(formatHour(0)).toBe('00:00');
  expect(withHour('https://example.org/a/?renderer=webgl&time=07:00&seed=4#x', 20.25))
    .toBe('https://example.org/a/?renderer=webgl&seed=4&time=20:15#x');
  expect(withHour('https://example.org/', 6)).toBe('https://example.org/?time=06:00');
});

it('reads the place of the camera', () => {
  expect(parseCamera('?camera=1,-2,300,90,-45')).toEqual({ position: [1, -2, 300], heading: Math.PI / 2, pitch: -Math.PI / 4 });
  for (const search of ['', '?camera=', '?camera=1,2,3', '?camera=1,2,3,4,x', '?camera=1,2,3,4,', '?camera=1,2,3,4,5,6']) {
    expect(parseCamera(search)).toBeNull();
  }
});
