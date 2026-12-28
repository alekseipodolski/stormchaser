import { player as config } from '../../config/player';
import type { SunTimes } from '../clock';
import type { StormLife } from '../storm-life';

// All words of the player for what the storm and the light do. The author chose them on 2026-12-28 after the advice of the
// meteorologist. The second one of a pair is the short form for a phone.

const phaseTexts = {
  tower: ['Cloud tower grows', 'Cloud grows'],
  firstSpin: ['Storm starts to spin', 'Starts to spin'],
  nextSpin: ['Storm spins up again', 'Spins up again'],
  rfd: ['Tornado may form soon', 'Tornado soon?'],
  // Nothing like "ending" or "almost over": a rope is still dangerous.
  rope: ['Tornado thins to a rope', 'Thins to rope'],
  regroups: ['Storm regroups', 'Storm regroups'],
  noTornado: ['No tornado this time', 'No tornado'],
  dying: ['Storm is dying out', 'Dying out'],
  over: ['Storm is over', 'Storm is over'],
} as const;
const tornadoTexts = {
  growing: ['growing', 'Growing'],
  peak: ['at its peak', 'At its peak'],
  weakening: ['weakening', 'Weakening'],
} as const;

export const calculatingText = ['Calculating the storm…', 'Calculating…'] as const;
/** When that has failed. */
export const failedText = ['Calculation failed', 'Failed'] as const;

/** What the storm does at this second. */
export function phaseText({ phases, tornadoes, end, isCutOff }: StormLife, second: number, isShort = false): string {
  const form = isShort ? 1 : 0;
  if (second >= end && !isCutOff) return phaseTexts.over[form];
  const i = second >= end ? phases.length - 1 : phases.findLastIndex(({ start }) => start <= second);
  const phase = phases[i]?.phase ?? 'tower';
  if (phase === 'tornado') {
    const number = tornadoes.findLastIndex(({ start }) => start <= second);
    const strongest = tornadoes[number]?.strongest ?? second;
    const stage = Math.abs(second - strongest) < config.peak ? 'peak' : second < strongest ? 'growing' : 'weakening';
    const text = tornadoTexts[stage][form];
    return isShort ? text : `Tornado ${number + 1} ${text}`;
  }
  if (phase === 'organizing') {
    return (phases.findIndex((span) => span.phase === 'organizing') === i ? phaseTexts.firstSpin : phaseTexts.nextSpin)[form];
  }
  if (phase === 'decay') {
    if (i === phases.length - 1 && !isCutOff) return phaseTexts.dying[form];
    return (phases[i - 1]?.phase === 'rope' ? phaseTexts.regroups : phaseTexts.noTornado)[form];
  }
  return phaseTexts[phase][form];
}

/** What the light is like at this minute of the day. */
export function lightText(minute: number, { rise, set }: SunTimes): string {
  if (minute < rise - 30 || minute >= set + config.dusk) return 'Night';
  if (minute >= set) return 'Dusk';
  if (minute >= Math.min(config.golden, set - config.goldenAtLeast)) return 'Golden light';
  if (minute < rise + 60) return 'Early morning';
  if (minute < 12 * 60) return 'Morning';
  return minute < 17 * 60 + 30 ? 'Afternoon' : 'Evening';
}

const pad = (value: number) => String(value).padStart(2, '0');

/** 1:02:03 */
export function formatSeconds(seconds: number): string {
  const whole = Math.floor(seconds);
  return `${Math.floor(whole / 3600)}:${pad(Math.floor(whole / 60) % 60)}:${pad(whole % 60)}`;
}

/** "5 tornadoes, lives 4 h 58 min" */
export function describeLife({ tornadoes, end, isCutOff }: StormLife): string {
  const count = tornadoes.length;
  const minutes = Math.floor(end / 60);
  const span = minutes < 60 ? `${minutes} min` : `${Math.floor(minutes / 60)} h ${pad(minutes % 60)} min`;
  return `${count === 0 ? 'No tornado' : count === 1 ? '1 tornado' : `${count} tornadoes`}, lives ${isCutOff ? 'longer than ' : ''}${span}`;
}
