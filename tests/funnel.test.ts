import { describe, expect, it } from 'vitest';
import { g } from '../src/atmosphere/constants';
import { generateSounding } from '../src/atmosphere/hodograph';
import { dayIndices } from '../src/atmosphere/indices';
import type { Vec3 } from '../src/atmosphere/types';
import { hodographs } from '../src/config/day';
import { dust as dustConfig, funnel as funnelConfig } from '../src/config/funnel';
import { tornadoLife } from '../src/config/storm';
import { cloudFrame } from '../src/storm/cloud';
import { drawnRadius, dustAt, funnelDepthAt, funnelFrame, rimReach, stretchFor, swirlAt, widthAt } from '../src/storm/funnel';
import type { FunnelFrame } from '../src/storm/funnel';
import { createPhases } from '../src/storm/phases';
import { createStormRun } from '../src/storm/playback';
import type { StormState } from '../src/storm/types';
import { deficitShare, funnelRadius, touchdownSpeed } from '../src/storm/vortex';
import { axisAt, bendReach, windFrame } from '../src/storm/wind';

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

const moderate = runOf('moderate', 0.014, 1);   // by the pressure alone the funnel would end 50 m over the ground
const strong = runOf('strong', 0.016, 1);       // it reaches the ground
const dry = runOf('moderate', 0.012, 5);
const storms = { moderate, strong, dry };
const lives = { moderate: [...life(moderate)], strong: [...life(strong)], dry: [...life(dry)] };

const grown = lives.moderate.find(({ time }) => time > 1225);
if (!grown?.tornado) throw new Error('There is no tornado.');
const { tornado } = grown;
/** The storm at its strongest with another tornado. */
const withTornado = (change: Partial<typeof tornado>): FunnelFrame => {
  const frame = frameOf(moderate, { ...grown, tornado: { ...tornado, rm: 100, ...change } });
  if (!frame) throw new Error('There is no funnel.');
  return frame;
};

/** Way of a level ray to the axis through the dust that climbs, m, times the density of that. */
const inTheWay = (rm: number): number => {
  const { dust } = withTornado({ vm: 60, rm });
  return dust.climbs * dust.core;
};

describe('funnel', () => {
  // Since the decision of Aleksei of 2026-12-25 the column is drawn down to the ground: without this stretch, and with it.
  it.each([false, true])('has the radius that follows from the pressure, stretched: %s', (isStretched) => {
    for (const vm of [40, 61, 90]) {
      const drawn = withTornado({ vm });
      const frame = isStretched ? drawn : { ...drawn, stretch: 0 };
      for (let z = 20; z < frame.base - 60; z += 40) {
        const radius = isStretched ? drawnRadius(z, frame) : funnelRadius(z, frame.base, vm, frame.rm) * widthAt(z, frame);
        // Farther out the lowering ends toward the edge of the wall cloud.
        if (radius === 0 || radius > 250) continue;
        expect(funnelDepthAt(frame, beside(frame, radius, z))).toBeCloseTo(0, 1);
        expect(funnelDepthAt(frame, beside(frame, radius * 0.9, z))).toBeGreaterThan(0);
        expect(funnelDepthAt(frame, beside(frame, radius * 1.1, z))).toBeLessThan(0);
      }
    }
  });

  it('is lowered too little to be drawn farther out than its reach', () => {
    const { rim: [none], ropeRim, tornRim } = funnelConfig;
    for (const rm of [30, 60, 100, 200, 400, 750]) {
      for (const vm of [35, 60, 95]) {
        const frame = withTornado({ vm, rm });
        const { base, stretch, reach } = frame;
        const from = rimReach(frame);
        expect(from).toBeGreaterThan(0);
        expect(from).toBeLessThanOrEqual(reach);
        const least = none * (rm <= 60 ? ropeRim : 1) / (1 + tornRim);
        for (let z = 0; z < base; z += 50) {
          for (const r of [1.001, 1.2, 2, 4].map((times) => times * from).filter((distance) => distance < reach)) {
            const lowered = vm * vm * deficitShare(r / rm / widthAt(z, frame)) / g;
            expect(lowered / (1 - stretch * lowered)).toBeLessThan(rm <= 60 || rm >= 200 ? least * 1.001 : none);
          }
        }
      }
    }
  });

  it('is drawn a little slimmer when it is thin, and wider only near the cloud when it is wide', () => {
    const { slim, flares } = funnelConfig;
    for (const rm of [30, 60, 100, 200, 300]) {
      const frame = withTornado({ vm: 75, rm });
      const { base } = frame;
      const low = widthAt(0.3 * base, frame);
      expect(low).toBeGreaterThanOrEqual(slim.share);
      if (rm >= slim.radii[1]) expect(low).toBe(1);
      expect(widthAt(0, frame)).toBe(low);
      expect(widthAt(flares.from * base, frame)).toBe(low);
      if (rm <= flares.radii[0]) expect(widthAt(base, frame)).toBe(low);
      if (rm >= flares.radii[1]) expect(widthAt(base, frame)).toBeGreaterThan(1.09);
      expect(widthAt(base, frame)).toBeLessThanOrEqual(1 + flares.share[1]);
    }
  });

  it('is at the ground when vm > sqrt(g base / 1.702), without the stretch', () => {
    for (const base of [400, 698, 1100]) {
      const speed = Math.sqrt(g * base / 1.702);
      expect(touchdownSpeed(base)).toBeCloseTo(speed, 1);
      for (const [vm, isDown] of [[speed * 0.99, false], [speed * 1.01, true]] as const) {
        const { wall } = withTornado({});
        const frame = { ...withTornado({ vm, base }), wall: { ...wall, bottom: base }, collar: { ...wall, bottom: base }, stretch: 0 };
        expect(funnelDepthAt(frame, beside(frame, 0, 0)) > 0).toBe(isDown);
      }
    }
  });

  // Limits set on 2026-12-25 before the first run.
  it('stands on the ground with a narrow foot when it is strong enough, and hangs in the air when it is weak', () => {
    for (const base of [500, 700, 900]) {
      for (const vm of [44, 50, 61, 75, 95]) {
        const shape = { base, vm, rm: 100, stretch: stretchFor(base, vm) };
        const radius = drawnRadius(0, shape);
        expect(radius).toBeGreaterThan(24);
        // What reaches the ground by its pressure keeps its shape.
        if (g * base < vm * vm * deficitShare(0.25)) expect(radius).toBe(funnelRadius(0, base, vm, 100));
        else expect(radius).toBeLessThan(26);
        // It widens upward everywhere, and near the cloud it is the calculated one.
        for (let z = 20; z < base - 40; z += 20) expect(drawnRadius(z, shape)).toBeGreaterThan(drawnRadius(z - 20, shape));
        expect(drawnRadius(base - 40, shape) / funnelRadius(base - 40, base, vm, 100)).toBeLessThan(1.15);
      }
      for (const vm of [20, 30, 35]) expect(drawnRadius(0.3 * base, { base, vm, rm: 100, stretch: stretchFor(base, vm) })).toBe(0);
      expect(stretchFor(base, 30)).toBe(0);
    }
  });

  it.each([[61, 220], [61, 500], [45, 750], [68, 750], [100, 750]])('goes over into the wall cloud without a step with vm %s and rm %s', (vm, rm) => {
    const frame = withTornado({ vm, rm });
    const { wall } = frame;
    // The height of the surface along a line from the axis to the edge of the wall cloud.
    const heights: number[] = [];
    // The side of a wedge is upright at the ground, so there only the upper half is looked at.
    const lowest = rm > 300 ? frame.base / 2 : -Infinity;
    for (let r = 0; r < wall.radius; r += 5) {
      const height = -funnelDepthAt(frame, [frame.foot[0] + r, frame.foot[1], 0]);
      if (height > lowest) heights.push(height);
    }
    expect(heights.length).toBeGreaterThan(20);
    const steps = heights.slice(1).map((height, i) => height - (heights[i] ?? NaN));
    expect(Math.min(...steps)).toBeGreaterThan(-0.5);
    expect(Math.max(...steps)).toBeLessThan(5 * 4); // nowhere steeper than 4 to 1, in steps of 5 m
    expect(heights.at(-1)).toBeGreaterThan(wall.bottom - 1);
  });

  it('is a wedge, nearly as wide at the ground as at the cloud, when it is wide, inside a wall cloud that reaches farther out', () => {
    const narrow = withTornado({ rm: 200 });
    for (const rm of [600, 750]) {
      const frame = withTornado({ vm: 75, rm });
      // Photos of wedges show no flare and about two thirds to four fifths of the width at the ground.
      for (const share of [0, 0.5, 1]) expect(widthAt(share * frame.base, frame)).toBeLessThanOrEqual(1);
      const ground = drawnRadius(0, frame);
      expect(ground).toBeGreaterThan(0.99 * rm);
      expect(ground).toBeLessThan(1.25 * rm);
      expect(ground / drawnRadius(0.5 * frame.base, frame)).toBeGreaterThan(2 / 3);
      // It widens upward everywhere.
      for (let z = 20; z < frame.base; z += 20) expect(drawnRadius(z, frame)).toBeGreaterThan(drawnRadius(z - 20, frame));
      expect(frame.wall.radius).toBeGreaterThan(2 * rm);
      expect(frame.wall.radius).toBeGreaterThanOrEqual(narrow.wall.radius);
      expect(frame.reach).toBeGreaterThan(1.5 * rm);
      // The bottom of the wall cloud is level, so the funnel need not go up into it.
      expect(frame.ceiling).toBeCloseTo(frame.wall.bottom, 9);
      // The base is lower than the funnel is wide in the middle of its height.
      expect(2 * drawnRadius(frame.base / 2, frame)).toBeGreaterThan(frame.base);
    }
  });

  it('is not hidden by the dust that climbs around it when it is wide', () => {
    expect(inTheWay(200)).toBeLessThan(inTheWay(250));
    expect(inTheWay(750)).toBeLessThan(inTheWay(250));
  });

  it('does not follow the small vortices of the wind', () => {
    for (const rm of [300, 600]) {
      const [depths, vortices] = [new Set<number>(), new Set<number>()];
      for (let time = grown.time; time < grown.time + 30; time += 0.5) {
        const state = { ...grown, time, tornado: { ...tornado, vm: 90, rm } };
        for (const { number } of windFrame(moderate.wind, state).subvortices) vortices.add(number);
        const frame = frameOf(moderate, state);
        if (!frame) throw new Error('There is no funnel.');
        depths.add(funnelDepthAt(frame, beside(frame, rm, 200)));
      }
      expect(vortices.size).toBeGreaterThan(6);
      expect(depths.size).toBe(1);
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
      // A rope dies in the last part of its phase. The square of an eased speed changes at most 1.98 times as fast as evenly.
      const rope = lives[name].filter((state) => state.phase === 'rope');
      const dying = 2 * (rope[0] && frameOf(run, rope[0])?.depth || 0) / ((1 - tornadoLife.ropeFall) * rope.length);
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
          expect(known.depth, where).toBeLessThan(funnelConfig.leastDepth[0] + 0.5);
          expect(known.dust.strength, where).toBeLessThan(0.02);
        }
        if (frame && last) {
          const change = (value: (from: FunnelFrame) => number) => Math.abs(value(frame) - value(last as FunnelFrame));
          expect(change(({ depth }) => depth), where).toBeLessThan(state.phase === 'rope' ? dying : 3);
          expect(change(({ dust }) => dust.strength), where).toBeLessThan(0.05);
          if (Math.min(frame.dust.strength, last.dust.strength) > 0.01) expect(change(({ dust }) => dust.radius), where).toBeLessThan(15);
          expect(change(({ top }) => Math.hypot(...top)), where).toBeLessThan(5);
          expect(change(({ bend }) => bendReach(bend)), where).toBeLessThan(2);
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

  // Limits set on 2026-12-25 before the first run.
  it('comes down to the ground within some tens of seconds, stands there, and lets go only in the last part of the rope', () => {
    for (const name of ['moderate', 'strong'] as const) {
      const tips = lives[name].flatMap((state) => {
        const frame = frameOf(storms[name], state);
        return frame ? [{ state, base: frame.base, tip: Math.max(frame.base - frame.length, 0) }] : [];
      });
      const down = tips.findIndex(({ tip }) => tip === 0);
      const third = tips.findIndex(({ tip, base }) => tip < base * 2 / 3);
      expect(down - third, name).toBeGreaterThan(80);
      expect(down - third, name).toBeLessThan(600);
      for (const [i, { state, tip }] of tips.entries()) {
        const where = `${name}, ${state.time.toFixed(1)} s`;
        const moved = tip - (tips[i - 1]?.tip ?? tip);
        if (i <= down) expect(moved, where).toBeLessThanOrEqual(0);
        else if (state.phase === 'tornado' || state.phaseProgress < tornadoLife.ropeFall) expect(tip, where).toBe(0);
        else expect(moved, where).toBeGreaterThanOrEqual(0);
        expect(Math.abs(moved), where).toBeLessThan(state.phase === 'rope' ? 15 : 5);
      }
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
      if (state.phase === 'tornado') expect(bendReach(bend)).toBeCloseTo(0, 6);
    }
    const last = lives.moderate.findLast((state) => state.tornado);
    if (!last) throw new Error('There is no rope.');
    expect(bendReach(windFrame(moderate.wind, last).bend)).toBeGreaterThan(50);
  });
});

/** The height of the lowest point of the axis inside the funnel, m, and whether all of it from there up to the base is. */
const hanging = (frame: FunnelFrame) => {
  const { base } = frame;
  let tip = base;
  let whole = true;
  for (let z = base - 1; z >= 0; z -= 5) {
    if (funnelDepthAt(frame, beside(frame, 0, z)) > 0) {
      if (z < tip - 6) whole = false;
      tip = z;
    }
  }
  return { tip, whole };
};

// The limits were set on 2026-12-25 before the first run.
describe('a rope', () => {
  const ropes = (['moderate', 'strong', 'extreme'] as const).flatMap((day) => Array.from({ length: 25 }, (_, seed) => {
    const run = runOf(day, 0.014, seed);
    const phases = createPhases(run.indices, seed);
    const states: StormState[] = [];
    let last = phases.state();
    while (last.phase !== 'rope' && last.time < 7200) {
      phases.step(0.1);
      last = phases.state();
    }
    for (let step = 0; last.phase === 'rope'; step++) {
      if (step % 10 === 0) states.push(last);
      phases.step(0.1);
      last = phases.state();
    }
    return { name: `${day}, seed ${seed}`, run, states };
  })).filter(({ states }) => states.length > 0);

  it('stays on the ground while it gets thin if it was there, in one piece, and dissolves from the ground up', () => {
    expect(ropes.length).toBeGreaterThan(20);
    let grounded = 0;
    for (const { name, run, states } of ropes) {
      let [first, before] = [0, 0];
      let wasDown = false;
      for (const state of states) {
        const frame = frameOf(run, state);
        const where = `${name}, ${(state.phaseProgress * 100).toFixed(0)}%`;
        if (!frame) {
          expect(state.phaseProgress, where).toBeGreaterThan(0.7);
          continue;
        }
        const { tip, whole } = hanging(frame);
        const length = frame.base - tip;
        if (!first) {
          first = length;
          wasDown = tip < 5; // the step of `hanging`
          if (wasDown) grounded++;
        }
        expect(whole, where).toBe(true);
        expect(tip, where).toBeGreaterThanOrEqual(before - 5);
        before = tip;
        // One that never reached the ground gets shorter with its wind.
        if (state.phaseProgress < 0.7) expect(length, where).toBeGreaterThan((wasDown ? 0.9 : 0.5) * first - 5);
        if (state.phaseProgress > 0.5 && state.phaseProgress < 0.7) {
          const width = 2 * drawnRadius(frame.base - length / 2, frame);
          expect(width, where).toBeLessThan(100);
          if (length > 300) expect(width, where).toBeLessThan(length / 5);
        }
      }
    }
    expect(grounded).toBeGreaterThan(20);
  });

  it('has its top in the collar, and its foot where the wind at the ground turns', () => {
    for (const { name, run, states } of ropes) {
      for (const state of states) {
        const frame = frameOf(run, state);
        if (!frame) continue;
        const { collar, foot, base, top, bend } = frame;
        const end = [foot[0] + axisAt(base, base, top[0], bend[0]) - collar.x, foot[1] + axisAt(base, base, top[1], bend[1]) - collar.y];
        expect(Math.hypot(...end), name).toBeLessThan(0.1 * collar.radius);
        expect(axisAt(0, base, top[0], bend[0])).toBe(0);
        expect(foot).toEqual([0, 0]);
      }
    }
  });
});

/** Places on the smooth surface, evenly around it and from the lower column to the base. `aside`: m along the surface or out. */
const around = (frame: FunnelFrame, aside: Vec3): Vec3[] => Array.from({ length: 1500 }, (_, i) => {
  const angle = i * 2.4;
  const z = frame.base * (0.25 + 0.6 * i / 1500);
  const r = drawnRadius(z, frame);
  const [x, y] = beside(frame, 0, z);
  const [out, along, up] = aside;
  const [cosine, sine] = [Math.cos(angle), Math.sin(angle)];
  return [x + (r + out) * cosine - along * sine, y + (r + out) * sine + along * cosine, z + up];
});

describe('detail of the funnel', () => {
  const { noise } = moderate.cloud;
  const at = (time: number) => {
    const state = lives.moderate.find((one) => one.time >= time);
    const frame = state && frameOf(moderate, state);
    if (!frame) throw new Error('There is no funnel.');
    return frame;
  };
  /** Mean change of the detail between places on the surface and those beside them. */
  const change = (frame: FunnelFrame, aside: Vec3, later = frame): number => {
    const there = around(later, aside);
    return around(frame, [0, 0, 0]).reduce((sum, place, i) =>
      sum + Math.abs(swirlAt(later, noise, there[i] ?? [0, 0, 0]) - swirlAt(frame, noise, place)), 0) / there.length;
  };

  it('has several sizes, and is longer along the wind', () => {
    const frame = at(1230);
    // Of two places without any relation the values differ by this.
    const unrelated = change(frame, [0, 0, 230]);
    expect(unrelated).toBeGreaterThan(0.25);
    // Every step to a larger size adds something, so there is detail from a few meters to some tens of meters: the lumps are 5 to 32 m high.
    const steps = [2, 5, 12, 30].map((up) => change(frame, [0, 0, up]) / unrelated);
    expect(steps[0]).toBeGreaterThan(0.07); // 0.1 before the column became almost smooth
    for (const [i, step] of steps.slice(1).entries()) expect(step).toBeGreaterThan(1.15 * (steps[i] ?? NaN));
    // The wind blows around the axis and rises less than it turns.
    const slope = 0.35;
    const [along, across] = [change(frame, [0, 12, 12 * slope]), change(frame, [0, -12 * slope, 12])];
    expect(across).toBeGreaterThan(1.2 * along);
  });

  it('is not wound up by the air that turns faster inside', () => {
    // Winding up would make the detail finer from the axis outward, more with every minute. The same tornado for half an hour:
    const values = Array.from({ length: 30 }, (_, i) => frameOf(moderate, { ...grown, time: grown.time + 61.3 * i }))
      .map((frame) => (frame ? change(frame, [6, 0, 0]) : NaN));
    expect(Math.max(...values)).toBeLessThan(1.6 * Math.min(...values));
  });

  it('moves on without a jump', () => {
    // In 0.1 s the wind of 60 m/s carries it by 6 m, so at a place it changes about as much as over this distance.
    const states = lives.moderate.filter(({ time }) => time >= 1226 && time < 1236).map((state) => frameOf(moderate, state));
    for (const [i, frame] of states.entries()) {
      const before = states[i - 1];
      if (frame && before) expect(change(before, [0, 0, 0], frame)).toBeLessThan(change(frame, [0, 9, 0]) + 0.02);
      for (const [j, angle] of (frame?.waves ?? []).entries()) {
        const turn = Math.abs(angle - (before?.waves[j] ?? angle));
        expect(Math.min(turn, 2 * Math.PI - turn)).toBeLessThan(0.1);
      }
    }
  });
});
