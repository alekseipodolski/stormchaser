import { playback } from '../config/playback';
import { viewer } from '../config/viewer';

const longest = viewer.longestRun * 3600; // s

/** `?storm=1200&pause`: the second of the storm at which the page begins, and whether it stands still there. */
export function parseStorm(search: string): { time: number; playing: boolean } {
  const parameters = new URLSearchParams(search);
  const text = parameters.get('storm');
  const time = text ? Number(text) : NaN;
  return { time: time >= 0 && time <= longest ? time : playback.start, playing: !parameters.has('pause') };
}
