import { describe, expect, it } from 'bun:test';
import { FlashGuard } from '../src/render/flash-guard';

/** Plays flashes with a storm that runs `speed` times as fast, and gives the real times at which new ones appear, s. */
function play(speed: number, slots: number): number[] {
  const guard = new FlashGuard();
  const seen = new Map<number, number>();
  const length = 0.8; // s of the storm that a flash lasts
  for (let frame = 0; frame / 60 * speed < slots * 0.5; frame++) {
    const time = frame / 60 * speed;
    const lit = Array.from({ length: slots }, (_, slot) => ({ slot, time: slot * 0.5 })).filter((flash) => flash.time <= time && time < flash.time + length);
    for (const { slot } of guard.admit(lit, 1 / 60)) if (!seen.has(slot)) seen.set(slot, frame / 60);
  }
  return [...seen.values()];
}

const mostInASecond = (times: number[]) => Math.max(...times.map((from) => times.filter((time) => time >= from && time < from + 1).length));

describe('FlashGuard', () => {
  it('shows every flash of a storm at its own speed', () => {
    expect(play(1, 40)).toHaveLength(40);
  });

  it('lets no more than three new flashes through in a second when the storm runs faster', () => {
    for (const speed of [2, 5, 20]) {
      const times = play(speed, 200);
      expect(times.length).toBeGreaterThan(5);
      expect(mostInASecond(times)).toBeLessThanOrEqual(3);
    }
  });

  it('never lets a flash appear in its middle', () => {
    const guard = new FlashGuard(1);
    expect(guard.admit([{ slot: 1 }, { slot: 2 }], 0.1)).toEqual([{ slot: 1 }]);
    for (let i = 0; i < 20; i++) expect(guard.admit([{ slot: 2 }], 0.1)).toEqual([]);
    expect(guard.admit([], 0.1)).toEqual([]);
    expect(guard.admit([{ slot: 3 }], 0.1)).toEqual([{ slot: 3 }]);
  });
});
