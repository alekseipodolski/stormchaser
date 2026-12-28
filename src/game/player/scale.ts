import { player as config } from '../../config/player';
import { formatHour } from '../clock';
import type { SunTimes } from '../clock';
import type { StormLife } from '../storm-life';

// The calculations of the two bars. Times are seconds on the bar of the storm and minutes on that of the day.

export type Range = readonly [from: number, to: number];

export const clamp = (value: number, low: number, high: number) => Math.max(low, Math.min(high, value));

/** Where a value stands on the bar, 0..1. What lies outside stands at the end. */
export const shareOf = ([from, to]: Range, value: number) => clamp((value - from) / (to - from), 0, 1);

export const valueAt = ([from, to]: Range, share: number) => from + clamp(share, 0, 1) * (to - from);

export const isInside = ([from, to]: Range, value: number) => value >= from && value <= to;

/** What the magnifier shows: the tornado whose strongest moment is the nearest to the present time, and always this time itself. */
export function nearRange({ tornadoes, end }: StormLife, now: number): Range {
  const { before, after, without } = config.near;
  const at = Math.min(now, end);
  const [first] = tornadoes;
  if (!first) return [Math.max(at - without, 0), Math.min(at + without, end)];
  const nearest = tornadoes.reduce((best, next) => Math.abs(next.strongest - at) < Math.abs(best.strongest - at) ? next : best, first);
  // With a margin around the present time, so that a storm that plays does not leave the bar at once again.
  const from = at < nearest.start - before ? at - before : nearest.start - before;
  const to = at > nearest.end + after ? at + before : nearest.end + after;
  return [Math.max(from, 0), Math.min(to, end)];
}

/** The strongest moment of the next tornado, or null. */
export function nextTornado({ tornadoes }: StormLife, now: number): number | null {
  return tornadoes.find(({ strongest }) => strongest > now + 1)?.strongest ?? null;
}

/** The strongest moment of a tornado that is nearer than `reach`, or else the value itself, in whole seconds. */
export function catchPeak({ tornadoes }: StormLife, value: number, reach: number): number {
  return tornadoes.find(({ strongest }) => Math.abs(value - strongest) < reach)?.strongest ?? Math.round(value);
}

/** All 24 hours, or the useful ones if the present minute is one of them. */
export function dayRange(isWhole: boolean, minute: number): Range {
  return isWhole || !isInside(config.usefulDay, minute) ? config.wholeDay : config.usefulDay;
}

/** A word or a time on the bar. */
export interface Tick {
  readonly at: number;
  readonly text: string;
  /** It has a ground of its own, and a tick that has no room beside it goes away. */
  readonly isKey?: boolean;
  /** Before or after its place instead of over it. */
  readonly beside?: 'before' | 'after';
  /** A sign is drawn, and the text comes with the focus of the keyboard. */
  readonly sign?: 'sunset' | 'sunrise';
}
export interface PlacedTick extends Tick {
  /** px from the left end of the bar. */
  readonly x: number;
  /** The text begins or ends at its place instead of lying over it. */
  readonly side: 'first' | 'last' | null;
}

/** px, a little more than the text needs, with room on both sides or, beside its place, on one. */
export const widthOf = ({ text, beside, sign }: Pick<Tick, 'text' | 'beside' | 'sign'>) => sign ? 26 : beside ? text.length * 6.6 + 6 : text.length * 7.7 + 14;
/** px. A wider bar gets longer words. */
const wideBar = 620;

/** Leaves out what lies outside, and what would cover something before it in the list or one of the `taken` stretches, px. */
export function placeTicks(ticks: readonly Tick[], range: Range, width: number, taken: readonly Range[] = []): PlacedTick[] {
  const used = [...taken];
  return ticks.flatMap((tick) => {
    if (!isInside(range, tick.at)) return [];
    const x = shareOf(range, tick.at) * width;
    const space = widthOf(tick);
    const { beside } = tick;
    const side = beside === 'before' ? 'last' : beside === 'after' ? 'first' : x < space / 2 ? 'first' : x > width - space / 2 ? 'last' : null;
    const left = side === 'first' ? x : side === 'last' ? x - space : x - space / 2;
    if (left < 0 || left + space > width) return [];
    if (used.some(([from, to]) => left < to - 0.01 && left + space > from + 0.01)) return []; // they may touch
    used.push([left, left + space]);
    return [{ ...tick, x, side }];
  });
}

/** Something written on the bar, px from its left end. */
export interface Label {
  readonly left: number;
  readonly width: number;
  /** Where it may step aside, or null if it goes away instead. */
  readonly within: Range | null;
}

/**
 * Keeps what is written clear of the handle: a label steps to the nearer side of it, and what then lies under one goes away.
 * Gives how far to move each, px, or null to hide it.
 */
export function stepAside(labels: readonly Label[], handle: Range): (number | null)[] {
  const used: Range[] = [];
  const isFree = (left: number, width: number) => [handle, ...used].every(([from, to]) => left >= to || left + width <= from);
  const steps = labels.map(({ left, width, within }) => {
    if (!within) return null;
    const places = [left, handle[0] - width, handle[1]].filter((place) => place >= within[0] && place + width <= within[1] && isFree(place, width));
    const best = places.toSorted((one, other) => Math.abs(one - left) - Math.abs(other - left))[0];
    if (best === undefined) return null;
    used.push([best, best + width]);
    return best - left;
  });
  return labels.map(({ left, width, within }, i) => within ? steps[i] ?? null : isFree(left, width) ? 0 : null);
}

/** Every multiple of the first of the steps whose ticks are at least `apart` px from each other. */
function multiples([from, to]: Range, width: number, steps: readonly number[], apart: number): number[] {
  const step = steps.find((each) => each / (to - from) * width > apart) ?? steps.at(-1) ?? to - from;
  const first = Math.ceil(from / step);
  return Array.from({ length: Math.max(Math.floor(to / step) - first + 1, 0) }, (_, i) => (first + i) * step);
}

/** The ticks of the storm. Under the magnifier also what the tornado does. */
export function stormTicks({ tornadoes }: StormLife, range: Range, width: number, isNear: boolean): Tick[] {
  const isWide = width > wideBar;
  const events = !isNear ? [] : tornadoes.filter(({ strongest }) => isInside(range, strongest)).flatMap(({ start, strongest, end }) => [
    { at: strongest, text: 'strongest', isKey: true },
    { at: start, text: isWide ? 'tornado begins' : 'begins', beside: 'before' as const },
    { at: end, text: 'ends', beside: 'after' as const },
  ]);
  const times = multiples(range, width, [60, 120, 300, 600, 1800, 3600], isWide ? 74 : 62);
  const isHours = (times[1] ?? 0) - (times[0] ?? 0) >= 1800;
  return [...events, ...times.map((at) => ({
    at, text: isHours ? `${Math.floor(at / 3600)}:${String(at / 60 % 60).padStart(2, '0')}` : `${at / 60} min`,
  }))];
}

export const sunText = (sign: 'sunset' | 'sunrise', at: number) => `${sign === 'sunset' ? 'Sunset' : 'Sunrise'} ${formatHour(at / 60)}`;
const sunTick = (sign: 'sunset' | 'sunrise', at: number) => ({ at, text: sunText(sign, at), isKey: true, sign });

/** The hours, and signs for sunset and sunrise. */
export function dayTicks({ rise, set }: SunTimes, range: Range, width: number): Tick[] {
  const hours = multiples(range, width, [60, 120, 180, 360], width > wideBar ? 74 : 62);
  return [sunTick('sunset', set), sunTick('sunrise', rise), ...hours.map((at) => ({ at, text: formatHour(at / 60) }))];
}
