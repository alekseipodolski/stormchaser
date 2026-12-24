import { describe, expect, it } from 'vitest';
import { g } from '../src/atmosphere/constants';
import { generateSounding } from '../src/atmosphere/hodograph';
import { dayIndices } from '../src/atmosphere/indices';
import type { Vec3 } from '../src/atmosphere/types';
import { hodographs } from '../src/config/day';
import { dust as dustConfig, funnel as config } from '../src/config/funnel';
import { cloudFrame } from '../src/storm/cloud';
import { dustAt, funnelDepthAt, funnelFrame } from '../src/storm/funnel';
import type { FunnelFrame } from '../src/storm/funnel';
import { createPhases } from '../src/storm/phases';
import { createStormRun } from '../src/storm/playback';
import type { StormState } from '../src/storm/types';
import { funnelRadius, touchdownSpeed } from '../src/storm/vortex';
import { axisAt, windFrame } from '../src/storm/wind';

const runOf = (day: keyof typeof hodographs, qv0: number, seed: number) => {
  const sounding = generateSounding({ qv0, hodograph: hodographs[day] });
  return createStormRun(sounding, dayIndices(sounding), seed);
};
type Run = ReturnType<typeof runOf>;

const frameOf = (run: Run, state: StormState) => funnelFrame(cloudFrame(run.cloud, state), windFrame(run.wind, state), state);

/** Every moment of a storm until its first tornado is over, and a little longer. */
function* life(run: Run): Generator<StormState, void> {
  const phases = createPhases(run.indices, run.seed);
  let after = 0;
  let hadTornado = false;
  while (after < 100) {
    const state = phases.state();
    yield state;
    hadTornado ||= state.tornado !== null;
    if (hadTornado && !state.tornado) after++;
    if (state.time > 7200) throw new Error('There is no tornado.');
    phases.step(0.1);
  }
}

/** The place at a distance to the east of the axis. */
const beside = ({ foot, top, bend, base }: FunnelFrame, r: number, z: number): Vec3 =>
  [foot[0] + axisAt(z, base, top[0], bend[0]) + r, foot[1] + axisAt(z, base, top[1], bend[1]), z];

const moderate = runOf('moderate', 0.014, 1);   // the funnel ends 50 m over the ground
const strong = runOf('strong', 0.016, 1);       // it reaches the ground
const dry = runOf('moderate', 0.012, 5);
const storms = { moderate, strong, dry };
const lives = { moderate: [...life(moderate)], strong: [...life(strong)], dry: [...life(dry)] };

const grown = lives.moderate.find(({ time }) => time > 1225);
if (!grown?.tornado) throw new Error('There is no tornado.');
const { tornado } = grown;
/** The storm at its strongest with another tornado. Without subvortices, unless it is wide. */
const withTornado = (change: Partial<typeof tornado>): FunnelFrame => {
  const frame = frameOf(moderate, { ...grown, tornado: { ...tornado, rm: 100, ...change } });
  if (!frame) throw new Error('There is no funnel.');
  return frame;
};

describe('funnel', () => {
  it('has the radius that follows from the pressure', () => {
    for (const vm of [40, 61, 90]) {
      const frame = withTornado({ vm });
      for (let z = 20; z < frame.base - 60; z += 40) {
        const radius = funnelRadius(z, frame.base, vm, frame.rm);
        // Farther out the lowering ends toward the edge of the wall cloud.
        if (radius === 0 || radius > 250) continue;
        expect(funnelDepthAt(frame, beside(frame, radius, z))).toBeCloseTo(0, 1);
        expect(funnelDepthAt(frame, beside(frame, radius * 0.9, z))).toBeGreaterThan(0);
        expect(funnelDepthAt(frame, beside(frame, radius * 1.1, z))).toBeLessThan(0);
      }
    }
  });

  it('is at the ground when vm > sqrt(g base / 1.702)', () => {
    for (const base of [400, 698, 1100]) {
      const speed = Math.sqrt(g * base / 1.702);
      expect(touchdownSpeed(base)).toBeCloseTo(speed, 1);
      for (const [vm, isDown] of [[speed * 0.99, false], [speed * 1.01, true]] as const) {
        const { wall } = withTornado({});
        const frame = { ...withTornado({ vm, base }), wall: { ...wall, bottom: base }, collar: { ...wall, bottom: base } };
        expect(funnelDepthAt(frame, beside(frame, 0, 0)) > 0).toBe(isDown);
      }
    }
  });

  it('goes over into the wall cloud without a step', () => {
    const frame = withTornado({ vm: 61, rm: 220 });
    const { wall } = frame;
    // The height of the surface along a line from the axis to beyond the edge of the wall cloud.
    const heights: number[] = [];
    for (let r = 0; r < wall.radius * 0.95; r += 5) heights.push(-funnelDepthAt(frame, [frame.foot[0] + r, frame.foot[1], 0]));
    const steps = heights.slice(1).map((height, i) => height - (heights[i] ?? NaN));
    expect(Math.min(...steps)).toBeGreaterThan(-0.5);
    expect(Math.max(...steps)).toBeLessThan(5 * 4); // nowhere steeper than 4 to 1, in steps of 5 m
    expect(heights.at(-1)).toBeGreaterThan(wall.bottom - 1);
  });

  it('follows the subvortices', () => {
    const state = { ...grown, tornado: { ...tornado, vm: 90, rm: 500 } };
    while (windFrame(moderate.wind, state).vortices.length < 4) state.cycle++;
    const frame = frameOf(moderate, state);
    if (!frame) throw new Error('There is no funnel.');
    expect(frame.extra).toBeGreaterThan(0);
    for (const [x, y] of frame.vortices.slice(1)) {
      const [cx, cy, z] = beside(frame, 0, 300);
      expect(funnelDepthAt(frame, [cx + x, cy + y, z])).toBeGreaterThan(funnelDepthAt(frame, [cx - x, cy - y, z]) - 1);
    }
  });
});

describe('life of the funnel and the dust', () => {
  it('has none without a tornado', () => {
    for (const [name, run] of Object.entries(storms) as [keyof typeof storms, Run][]) {
      for (const state of lives[name]) if (!state.tornado) expect(frameOf(run, state)).toBeNull();
    }
  });

  it('changes without a jump through all phases', () => {
    for (const [name, run] of Object.entries(storms) as [keyof typeof storms, Run][]) {
      let last: FunnelFrame | null = null;
      let phases = 0;
      let phase = '';
      for (const state of lives[name]) {
        const frame = frameOf(run, state);
        const where = `${name}, ${state.time.toFixed(1)} s, ${state.phase}`;
        if (frame && state.phase !== phase) { phase = state.phase; phases++; }
        const known = frame ?? last;
        if (known && !(frame && last)) {
          // It begins and ends when there is nothing to see.
          expect(known.depth, where).toBeLessThan(config.leastDepth[0] + 0.5);
          expect(known.dust.strength, where).toBeLessThan(0.02);
        }
        if (frame && last) {
          const change = (value: (from: FunnelFrame) => number) => Math.abs(value(frame) - value(last as FunnelFrame));
          expect(change(({ depth }) => depth), where).toBeLessThan(3);
          expect(change(({ dust }) => dust.strength), where).toBeLessThan(0.05);
          if (Math.min(frame.dust.strength, last.dust.strength) > 0.01) expect(change(({ dust }) => dust.radius), where).toBeLessThan(15);
          expect(change(({ top }) => Math.hypot(...top)), where).toBeLessThan(5);
          expect(change(({ bend }) => Math.hypot(...bend)), where).toBeLessThan(2);
          for (const [i, { start, weight }] of frame.swirl.entries()) {
            const before = last.swirl[i];
            expect(Math.abs(weight - (before?.weight ?? NaN)), where).toBeLessThan(0.03);
            // Another pattern begins only while it is not seen.
            if (start[0] !== before?.start[0]) expect(weight, where).toBeLessThan(0.03);
          }
        }
        last = frame;
      }
      expect(phases, name).toBe(2);
    }
  });

  it('is the same after a jump in time', () => {
    const phases = createPhases(moderate.indices, 1);
    for (let i = 0; i < 12_300; i++) phases.step(0.1);
    const state = phases.state();
    const played = lives.moderate.find(({ time }) => Math.abs(time - state.time) < 0.01);
    expect(played && frameOf(moderate, played)).toEqual(frameOf(moderate, state));
  });

  it('has dust before the funnel is down, and more with a stronger wind', () => {
    const states = lives.moderate.filter(({ phase }) => phase === 'tornado');
    const first = states.map((state) => frameOf(moderate, state)).find((frame) => frame && frame.dust.strength > 0.1);
    expect(first?.depth).toBeLessThan(0.3 * tornado.base);
    expect(withTornado({ vm: dustConfig.threshold * 0.8 }).dust.strength).toBe(0);
    let last = withTornado({ vm: 25 }).dust;
    for (const vm of [35, 45, 55]) {
      const { dust } = withTornado({ vm });
      expect(dust.strength).toBeGreaterThan(last.strength);
      expect(dust.radius).toBeGreaterThanOrEqual(last.radius);
      expect(dust.height).toBeGreaterThan(last.height);
      last = dust;
    }
    // The dust has its greatest width long before the wind is strongest.
    expect(last.radius).toBeGreaterThan(1.3 * withTornado({ vm: 25 }).dust.radius);
  });

  it('keeps the dust around the vortex', () => {
    const frame = withTornado({ vm: 61 });
    const { reach, top, core } = frame.dust;
    for (let z = 0; z < top * 1.2; z += 10) {
      expect(dustAt(frame, beside(frame, reach, z))).toBeLessThan(0.02);
      if (z >= top) expect(dustAt(frame, beside(frame, core, z))).toBe(0);
    }
    expect(dustAt(frame, beside(frame, core, 5))).toBeGreaterThan(0.8);
  });

  it('bends only a vortex that leans more than usual', () => {
    for (const state of lives.moderate) {
      const { bend } = windFrame(moderate.wind, state);
      if (state.phase === 'tornado') expect(Math.hypot(...bend)).toBeCloseTo(0, 6);
    }
    const last = lives.moderate.findLast((state) => state.tornado);
    if (!last) throw new Error('There is no rope.');
    expect(Math.hypot(...windFrame(moderate.wind, last).bend)).toBeGreaterThan(50);
  });
});
