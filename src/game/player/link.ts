import type { CameraPose } from '../../render/coordinates';
import { formatHour } from '../clock';
import { isOvercast, isWrapped } from '../run';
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
