import { sunPosition, toJulianDay } from '../atmosphere/sun';
import type { LocalTime } from '../atmosphere/sun';
import { place, startTime } from '../config/sky';

/**
 * Date and time in Kansas from `?date=2016-05-21&time=18:30`. A missing or wrong one gives that of src/config/sky.ts.
 */
export function parseTime(search: string): LocalTime {
  const parameters = new URLSearchParams(search);
  return {
    ...(parseDate(parameters.get('date') ?? '') ?? { year: startTime.year, month: startTime.month, day: startTime.day }),
    hour: parseHour(parameters.get('time') ?? '') ?? startTime.hour,
  };
}

function parseDate(text: string): Pick<LocalTime, 'year' | 'month' | 'day'> | null {
  const match = /^(\d{4})-(\d\d)-(\d\d)$/.exec(text);
  if (!match) return null;
  const [year = 0, month = 0, day = 0] = match.slice(1).map(Number);
  // A day that does not exist, such as February 30, comes back as another one.
  const isReal = new Date(Date.UTC(year, month - 1, day)).toISOString().startsWith(text);
  return isReal ? { year, month, day } : null;
}

/** Hours since midnight, or null if it is not a time from 00:00 to 23:59. */
function parseHour(text: string): number | null {
  const match = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(text);
  return match ? Number(match[1]) + Number(match[2]) / 60 : null;
}

/** 18.5 as "18:30". */
export function formatHour(hour: number): string {
  const minutes = Math.round(hour * 60);
  return `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;
}

/** The same address with another time of day. */
export function withHour(href: string, hour: number): string {
  const [address = '', hash] = href.split('#');
  const [path = '', query = ''] = address.split('?');
  // By hand, because URLSearchParams would write the colon as %3A.
  const others = query.split('&').filter((part) => part !== '' && !part.startsWith('time='));
  return `${path}?${[...others, `time=${formatHour(hour)}`].join('&')}${hash === undefined ? '' : `#${hash}`}`;
}

/** Minutes since midnight. */
export interface SunTimes {
  readonly rise: number;
  readonly set: number;
}

/** When the middle of the sun, lifted by the air, crosses the horizon on this day in Kansas. An almanac waits for its upper edge, about a minute more. */
export function sunTimes(date: Omit<LocalTime, 'hour'>): SunTimes {
  const isUp = (minute: number) => sunPosition(toJulianDay({ ...date, hour: minute / 60 }), place).apparentElevation > 0;
  const crossing = (from: number, to: number) => {
    let [dark, light] = [from, to];
    while (Math.abs(light - dark) > 0.01) {
      const middle = (dark + light) / 2;
      if (isUp(middle)) light = middle;
      else dark = middle;
    }
    return light;
  };
  const noon = 13 * 60; // the sun is high then on every day of the year
  return { rise: crossing(0, noon), set: crossing(24 * 60 - 1, noon) };
}
