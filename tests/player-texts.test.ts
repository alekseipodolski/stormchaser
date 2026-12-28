import { describe, expect, it } from 'bun:test';
import { player as config } from '../src/config/player';
import { startTime } from '../src/config/sky';
import { sunTimes } from '../src/game/clock';
import { describeLife, formatSeconds, lightText, phaseText } from '../src/game/player/texts';
import { lifeOf } from '../src/game/storm-life';
import type { StormLife } from '../src/game/storm-life';
import { indicesOf } from './helpers/storm-day';

/** What the player says one after the other while the storm lives. */
function story(life: StormLife, isShort = false): string[] {
  const said: string[] = [];
  for (let second = 0; second <= life.end; second++) {
    const text = phaseText(life, second, isShort);
    if (text !== said.at(-1)) said.push(text);
  }
  return said;
}

const tornado = (n: number) => [`Tornado ${n} growing`, `Tornado ${n} at its peak`, `Tornado ${n} weakening`, 'Tornado thins to a rope'];
const later = ['Storm spins up again', 'Tornado may form soon'];

describe('the words for the storm', () => {
  // Its cycles 4, 6, 7, 8 and 10 bring no tornado.
  const life = lifeOf(indicesOf(1), 1);

  it('tell the whole life of a storm', () => {
    const again = 'Storm regroups';
    const none = 'No tornado this time';
    expect(story(life)).toEqual([
      'Cloud tower grows', 'Storm starts to spin', 'Tornado may form soon', ...tornado(1), again,
      ...later, ...tornado(2), again,
      ...later, ...tornado(3), again,
      ...later, none,
      ...later, ...tornado(4), again,
      ...later, none,
      ...later, none,
      ...later, none,
      ...later, ...tornado(5), again,
      ...later, 'Storm is dying out', 'Storm is over',
    ]);
  });

  it('have a short form for a phone', () => {
    const said = story(life, true);
    expect(said.slice(0, 8)).toEqual(['Cloud grows', 'Starts to spin', 'Tornado soon?', 'Growing', 'At its peak', 'Weakening', 'Thins to rope', 'Storm regroups']);
    expect(said.slice(-3)).toEqual(['Tornado soon?', 'Dying out', 'Storm is over']);
    expect(said).toContain('No tornado');
    for (const text of said) expect(text.length).toBeLessThanOrEqual(14);
  });

  it('call the rope by its real phase and the peak by the strongest moment', () => {
    for (const { phase, start, end } of life.phases) {
      if (phase === 'rope') for (const second of [start, end - 1]) expect(phaseText(life, second)).toBe('Tornado thins to a rope');
    }
    for (const [i, { strongest }] of life.tornadoes.entries()) expect(phaseText(life, strongest)).toBe(`Tornado ${i + 1} at its peak`);
  });

  it('do not end a storm that was only cut off', () => {
    const cut = { ...life, isCutOff: true };
    expect(phaseText(cut, life.end + 100)).not.toBe('Storm is over');
    expect(describeLife(cut)).toBe('5 tornadoes, lives longer than 4 h 58 min');
  });

  it('describe a storm in one line', () => {
    expect(describeLife(life)).toBe('5 tornadoes, lives 4 h 58 min');
    expect(describeLife(lifeOf(indicesOf(3), 3))).toMatch(/^No tornado, lives \d+ min$/);
    expect(formatSeconds(17_881.9)).toBe('4:58:01');
  });
});

describe('the words for the light', () => {
  const sun = sunTimes(startTime);
  const at = (hour: number, minute = 0) => lightText(hour * 60 + minute, sun);

  it('change at the times that the author chose', () => {
    expect([at(17, 29), at(17, 30), at(19, 59), at(20), at(20, 42), at(20, 43), at(21, 27), at(21, 28)])
      .toEqual(['Afternoon', 'Evening', 'Evening', 'Golden light', 'Golden light', 'Dusk', 'Dusk', 'Night']);
    expect([at(3), at(6), at(7), at(9), at(12)]).toEqual(['Night', 'Early morning', 'Early morning', 'Morning', 'Afternoon']);
  });

  it('follow the sunset of another date', () => {
    const winter = sunTimes({ year: 2016, month: 12, day: 21 });
    expect(lightText(winter.set - 10, winter)).toBe('Golden light');
    expect(lightText(winter.set + 1, winter)).toBe('Dusk');
    expect(lightText(winter.set + config.dusk, winter)).toBe('Night');
  });
});
