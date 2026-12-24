import { ease } from '../atmosphere/numeric';
import type { DayIndices, Vec2 } from '../atmosphere/types';
import { mesocyclone, phaseMinutes, tornadoChance, tornadoLife, tornadoStrength } from '../config/storm';
import { createRandom, streams } from './random';
import type { Phase, StormSim, StormState, TornadoState } from './types';

// The life of the storm, docs/SPEC.md section 5. Everything random is drawn when a cycle begins. Between the changes of
// phase the state is a smooth function of the number of steps, so nothing accumulates and `state` has no side effects.

type Random = () => number;
type Range = readonly [lowest: number, highest: number];

/** The storm takes steps of 0.1 s. */
export const stepsPerSecond = 10;

/** What a phase changes gradually. A phase begins with the values that the one before it ended with. */
interface Levels {
  mesoV: number;                // m/s
  rfd: number;                  // 0..1
  shift: number;                // m, how far east new cycles have moved the storm from its straight path
}

interface TornadoPlan {
  vm: number; rm: number;       // highest values, m/s and m
  vmPeak: number; rmPeak: number;   // when they are reached, share of the phase `tornado`
  tilt: Vec2;                   // unit vector
}

function blend(from: number, to: number, x: number): number {
  return from + (to - from) * ease(x);
}

/** From `start` to 1 at `peak`, then to `end`. */
function riseAndFall(start: number, peak: number, end: number, x: number): number {
  return x < peak ? blend(start, 1, x / peak) : blend(1, end, (x - peak) / (1 - peak));
}

function between([lowest, highest]: Range, share: number): number {
  return lowest + (highest - lowest) * share;
}

function clamp(value: number, [lowest, highest]: Range): number {
  return Math.min(Math.max(value, lowest), highest);
}

/** Chance that the phase `rfd` ends with a tornado. */
export function tornadoProbability(stp: number, mesoV: number): number {
  if (mesoV < tornadoChance.minMesoSpeed) return 0;
  return Math.min(tornadoChance.max, tornadoChance.base + tornadoChance.perStp * stp);
}

/** Two independent numbers with the standard normal distribution: Box and Muller (1958), https://doi.org/10.1214/aoms/1177706645. */
function normalPair(random: Random): [number, number] {
  const radius = Math.sqrt(-2 * Math.log(1 - random()));
  const angle = 2 * Math.PI * random();
  return [radius * Math.cos(angle), radius * Math.sin(angle)];
}

function planTornado({ stp, motion }: DayIndices, random: Random): TornadoPlan {
  const { speed, medianSpeed, medianSpeedPerStp, speedSpread, radius, medianRadius, radiusSpread, correlation } = tornadoStrength;
  const [forSpeed, other] = normalPair(random);
  const forRadius = correlation * forSpeed + Math.sqrt(1 - correlation ** 2) * other;
  const direction = Math.atan2(motion[1], motion[0]) + between(tornadoLife.tiltAngle, random()) * Math.PI / 180;
  return {
    vm: clamp((medianSpeed + medianSpeedPerStp * stp) * Math.exp(speedSpread * forSpeed), speed),
    rm: clamp(medianRadius * Math.exp(radiusSpread * forRadius), radius),
    vmPeak: between(tornadoLife.peakTime, random()),
    rmPeak: between(tornadoLife.peakTime, random()),
    tilt: [Math.cos(direction), Math.sin(direction)],
  };
}

/** The tornado at the share `x` of the phase, which is `tornado` or `rope`. */
function tornadoAt({ vm, rm, vmPeak, rmPeak, tilt }: TornadoPlan, rope: boolean, x: number, pos: Vec2, base: number): TornadoState {
  const { startRadius, ropeStartSpeed, ropeStartRadius, ropeEndRadius, ropeTilt } = tornadoLife;
  const offset = base * (rope ? blend(tornadoLife.tilt, ropeTilt, x) : tornadoLife.tilt);
  return {
    pos,
    topOffset: [tilt[0] * offset, tilt[1] * offset],
    vm: vm * (rope ? blend(ropeStartSpeed, 0, x) : riseAndFall(0, vmPeak, ropeStartSpeed, x)),
    rm: rm * (rope ? blend(ropeStartRadius, ropeEndRadius, x) : riseAndFall(startRadius, rmPeak, ropeStartRadius, x)),
    base,
  };
}

/**
 * The part of the storm that changes with time. It starts at [0, 0] with an empty sky. `step` accepts only 0.1 s.
 * `state` returns a new object each time, so callers may keep it; code that needs it often should call it once per step.
 */
export function createPhases(indices: DayIndices, seed: number): Pick<StormSim, 'indices' | 'step' | 'state'> {
  const phaseRandom = createRandom(seed, streams.phases);
  const tornadoRandom = createRandom(seed, streams.tornado);

  /** Always draws the same number of values, so the outcome of one cycle does not change the next one. */
  function planCycle() {
    const steps = (phase: Phase) => Math.round(between(phaseMinutes[phase], phaseRandom()) * 60 * stepsPerSecond);
    return {
      steps: {
        tower: steps('tower'), // only the first cycle has this phase
        organizing: steps('organizing'),
        rfd: steps('rfd'),
        tornado: steps('tornado'),
        rope: steps('rope'),
        decay: steps('decay'),
      },
      mesoV: between(mesocyclone.peakSpeed, phaseRandom()),
      tornadoDraw: phaseRandom(),
      newCycleDraw: phaseRandom(),
      newCycleDistance: between(mesocyclone.newCycleDistance, phaseRandom()),
      tornado: planTornado(indices, tornadoRandom),
    };
  }

  const mesoR = between(mesocyclone.radius, phaseRandom());
  const base = tornadoStrength.baseShare * indices.lcl;
  // Without a level of free convection the tower does not grow into a storm, and nothing starts to rotate.
  const develops = indices.lfc !== null;

  let cycle = planCycle();
  let cycleNumber = 0;
  let steps = 0;
  let phase: Phase = 'tower';
  let phaseStart = 0;
  let phaseEnd = cycle.steps.tower;
  let from: Levels = { mesoV: 0, rfd: 0, shift: 0 };
  let to: Levels = { ...from, mesoV: develops ? mesocyclone.startSpeed : 0 };

  function enter(next: Phase, change: Partial<Levels>): void {
    phase = next;
    phaseStart = steps;
    phaseEnd = steps + cycle.steps[next];
    from = to;
    to = { ...to, ...change };
  }

  function decay(): void {
    const repeats = develops && cycle.newCycleDraw < mesocyclone.newCycleChance;
    enter('decay', repeats
      ? { mesoV: mesocyclone.startSpeed, rfd: 0, shift: to.shift + cycle.newCycleDistance }
      : { mesoV: 0, rfd: 0 });
  }

  function endPhase(): void {
    switch (phase) {
      case 'tower':
        if (develops) enter('organizing', { mesoV: cycle.mesoV });
        else decay();
        break;
      case 'organizing':
        enter('rfd', { rfd: 1 });
        break;
      case 'rfd':
        if (cycle.tornadoDraw < tornadoProbability(indices.stp, to.mesoV)) enter('tornado', {});
        else decay();
        break;
      case 'tornado':
        enter('rope', {});
        break;
      case 'rope':
        decay();
        break;
      case 'decay':
        if (to.mesoV === 0) break; // the end: the storm stays as it is and only moves on
        cycle = planCycle();
        cycleNumber++;
        enter('organizing', { mesoV: cycle.mesoV });
        break;
    }
  }

  return {
    indices,

    step(dt) {
      if (dt !== 1 / stepsPerSecond) throw new RangeError(`The step of the storm is ${1 / stepsPerSecond} s, not ${dt}.`);
      steps++;
      if (steps === phaseEnd) endPhase();
    },

    state(): StormState {
      const time = steps / stepsPerSecond;
      const length = phaseEnd - phaseStart;
      const x = Math.min((steps - phaseStart) / length, 1);
      const shiftSpeed = (to.shift - from.shift) * 6 * x * (1 - x) * stepsPerSecond / length; // derivative of `blend`
      const [u, v] = indices.motion;
      const pos: Vec2 = [u * time + blend(from.shift, to.shift, x), v * time];
      const rope = phase === 'rope';
      return {
        time,
        phase,
        phaseProgress: x,
        cycle: cycleNumber,
        pos,
        motion: [u + shiftSpeed, v],
        mesoV: blend(from.mesoV, to.mesoV, x),
        mesoR,
        rfd: blend(from.rfd, to.rfd, x),
        tornado: rope || phase === 'tornado' ? tornadoAt(cycle.tornado, rope, x, pos, base) : null,
      };
    },
  };
}
