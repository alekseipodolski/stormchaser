import type { CameraPose } from '../../render/coordinates';
import { dayLimits, startDay } from '../../config/day';
import { formatHour } from '../clock';
import { createRun, isOvercast, isWrapped, moistureOf } from '../run';
import type { RunSettings } from '../run';

const degree = Math.PI / 180;
const round = (value: number) => Number(value.toFixed(1));

export interface Shown {
  readonly run: RunSettings;
  readonly storm: number;       // s
  readonly isPlaying: boolean;
  readonly minute: number;      // of the day
  readonly pose: CameraPose;
}

/** The address of the page with everything that the view needs. The wind and the moisture of the day have no place in an address. */
export function linkTo(href: string, { run: { seed, day }, storm, isPlaying, minute, pose }: Shown): string {
  const [address = ''] = href.split('#');
  const [path = '', query = ''] = address.split('?');
  const own = /^(seed|storm|pause|time|camera|flyover|rain|sky)(=|$)/;
  const heading = (pose.heading / degree + 360) % 360;
  // By hand, because URLSearchParams would write commas and colons as numbers.
  return `${path}?${[
    ...query.split('&').filter((part) => part !== '' && !own.test(part)),
    `seed=${seed}`,
    `storm=${Math.floor(storm)}`,
    `time=${formatHour(minute / 60)}`,
    `camera=${[...pose.position, heading, pose.pitch / degree].map(round).join(',')}`,
    ...day.wrapped === isWrapped(seed) ? [] : [`rain=${day.wrapped ? 'wrapped' : 'open'}`],
    ...day.overcast === isOvercast(seed) ? [] : [`sky=${day.overcast ? 'overcast' : 'open'}`],
    ...isPlaying ? [] : ['pause'],
  ].join('&')}`;
}

const windKeys = ['u0', 'v0', 'L', 'S'] as const;

/** The address of the storm viewer with the storm of this run. What the seed does not say goes along: rain, moisture in g/kg and the wind. */
export function viewerLink({ seed, day }: RunSettings): string {
  const { qv0, hodograph, wrapped } = day;
  return `?${[
    'viewer',
    `seed=${seed}`,
    ...wrapped === isWrapped(seed) ? [] : [`rain=${wrapped ? 'wrapped' : 'open'}`],
    ...qv0 === moistureOf(seed) ? [] : [`moisture=${Number((qv0 * 1000).toFixed(3))}`],
    ...windKeys.every((key) => hodograph[key] === startDay.hodograph[key]) ? [] : [`wind=${windKeys.map((key) => hodograph[key]).join(',')}`],
  ].join('&')}`;
}

/** A number of the address within the limits of its slider, otherwise null. */
function read(text: string | undefined, { min, max }: { min: number; max: number }, scale = 1): number | null {
  const value = text?.trim() ? Number(text) / scale : NaN;
  return value >= min && value <= max ? value : null;
}

/** The run of such an address. A value that is missing, wrong or past the sliders is that of the usual run. */
export function viewedRun(search: string): RunSettings {
  const parameters = new URLSearchParams(search);
  const { seed, day } = createRun(search);
  const parts = parameters.get('wind')?.split(',') ?? [];
  const [u0 = null, v0 = null, L = null, S = null] = parts.length === 4 ? windKeys.map((key, i) => read(parts[i], dayLimits[key])) : [];
  return {
    seed,
    day: {
      ...day,
      qv0: read(parameters.get('moisture') ?? '', dayLimits.qv0, 1000) ?? day.qv0,
      hodograph: u0 === null || v0 === null || L === null || S === null ? day.hodograph : { u0, v0, L, S },
    },
  };
}
