import { describe, expect, it } from 'bun:test';
import { cloudDrawing } from '../src/config/cloud-drawing';
import { parseCalm, withCalm } from '../src/debug/ray-fields';
import { CalmFrames } from '../src/render/calm-tiles';
import type { FrameView } from '../src/render/calm-tiles';

const { calm } = cloudDrawing;

it('reads the choice of the rays from the address and writes it back', () => {
  expect(parseCalm('?calm=1')).toBe(true);
  expect(parseCalm('?seed=1&calm=0')).toBe(false);
  for (const other of ['', '?calm=', '?calm=2', '?calm=yes']) expect(parseCalm(other)).toBe(calm.isOn);
  expect(withCalm('https://example.org/a/?seed=4&calm=0#x', true)).toBe('https://example.org/a/?seed=4&calm=1#x');
});

describe('the frames in which calm tiles get no rays', () => {
  const still = { motion: 0, isLit: false, away: 20_000 };
  /** Frames from the first one on, of which some are different. */
  const play = (count: number, changed: Readonly<Record<number, Partial<FrameView>>> = {}) => {
    const frames = new CalmFrames();
    return Array.from({ length: count }, (_, i) => frames.isCalm({ count: i, ...still, ...changed[i] }));
  };

  it('begin after the picture has settled', () => {
    const frames = play(calm.rest + 5);
    expect(frames.indexOf(true)).toBe(calm.rest);
    expect(frames.slice(calm.rest)).not.toContain(false);
  });

  it('stop at once for a flash, a turn or a jump, and for a while after it', () => {
    const at = calm.rest + 10;
    for (const change of [{ isLit: true }, { motion: calm.motion * 1.01 }, { count: 0 }]) {
      const frames = play(at + calm.rest + 5, { [at]: change });
      expect(frames[at - 1]).toBe(true);
      const again = 'count' in change ? at + 1 : at + calm.rest; // after a jump the frames are counted anew, which this list does not do
      expect(frames.slice(at, again)).not.toContain(true);
    }
  });

  it('go on in a slow movement, but not near the storm', () => {
    const last = calm.rest + 1;
    expect(play(last + 1, { [last]: { motion: calm.motion * 0.99 } })[last]).toBe(true);
    expect(play(last + 1, { [last]: { away: calm.away * 0.99 } })[last]).toBe(false);
  });
});
