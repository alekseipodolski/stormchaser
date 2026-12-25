import { ease } from '../atmosphere/numeric';
import type { DayIndices, Vec2 } from '../atmosphere/types';
import { wallCloud } from '../config/cloud';
import { mesocyclone, phaseMinutes, tornadoChance, tornadoLife, tornadoStrength, weakStage, wideTornado } from '../config/storm';
import { createRandom, randomAt, streams } from './random';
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

/** The weak stage at the beginning of some tornadoes: `vm`, m/s, at equal distances in time, from 0 to the value from which the tornado grows. */
interface Birth { steps: number; speeds: readonly number[] }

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

/** The highest `rm` of a wide tornado, m, or null for a usual one. Has a stream of its own, so the usual ones do not depend on it. */
function planWidth(seed: number, cycle: number): number | null {
  const draw = (index: number) => randomAt(seed, streams.width, index, cycle, 0, 0);
  return draw(0) < wideTornado.chance ? between(wideTornado.radius, draw(1)) : null;
}

/** Has a stream of its own, so the storm is the same with and without it, only later. null for a tornado that grows at once. */
function planBirth(seed: number, cycle: number, peak: number): Birth | null {
  // The last number is chosen so that the first storm of the default seed grows at once, as in the pictures made before.
  const draw = (index: number) => randomAt(seed, streams.birth, index, cycle, 1, 0);
  if (draw(0) >= weakStage.chance) return null;
  const seconds = between(weakStage.minutes, draw(1)) * 60;
  const scale = Math.min(weakStage.mostOfPeak * peak / weakStage.high[1], 1);
  const speeds = [0];
  for (let i = 0; i < Math.round(seconds / weakStage.pulseSeconds); i++) {
    speeds.push(scale * between(weakStage.high, draw(2 * i + 2)), scale * between(weakStage.low, draw(2 * i + 3)));
  }
  return { steps: Math.round(seconds * stepsPerSecond), speeds };
}

/** `vm` at the share `x` of the weak stage, m/s. */
function birthSpeed({ speeds }: Birth, x: number): number {
  const place = x * (speeds.length - 1);
  const i = Math.min(Math.floor(place), speeds.length - 2);
  return blend(speeds[i] ?? 0, speeds[i + 1] ?? 0, place - i);
}

/** The highest `rm` of a tornado as it counts for its rope, m. */
const forRope = (rm: number): number => Math.min(rm, tornadoLife.ropeWidest);

/** Radius of the thin rope, m. `rm` is the highest value that counts. Always less than the one with which the phase begins. */
function ropeRadius(rm: number): number {
  return tornadoLife.ropeRadius * Math.sqrt(rm / tornadoStrength.medianRadius);
}

/** From -1 to 0 in the weak stage, if there is one, and then from 0 to 1. */
function sinceBirth(step: number, length: number, birth: Birth | null): number {
  const weak = birth?.steps ?? 0;
  return step < weak ? step / weak - 1 : Math.min((step - weak) / (length - weak), 1);
}

/** The tornado at the share `x` of the phase `tornado`; in the weak stage `x` goes from -1 to 0. */
function tornadoAt({ vm, rm, vmPeak, rmPeak, tilt }: TornadoPlan, birth: Birth | null, x: number, pos: Vec2, base: number): TornadoState {
  const { startRadius, ropeStartSpeed, ropeStartRadius } = tornadoLife;
  const offset = base * tornadoLife.tilt;
  return {
    pos,
    topOffset: [tilt[0] * offset, tilt[1] * offset],
    vm: birth && x < 0 ? birthSpeed(birth, 1 + x) : vm * riseAndFall((birth?.speeds.at(-1) ?? 0) / vm, vmPeak, ropeStartSpeed, x),
    rm: rm * riseAndFall(startRadius, rmPeak, ropeStartRadius * (forRope(rm) / rm), Math.max(x, 0)),
    base,
  };
}

/** How far the rope is thin, and what is left of its speed while it dies, at the share `x` of its phase. */
function ropeCourse(x: number): { thin: number; alive: number } {
  const { ropeThin, ropeFall } = tornadoLife;
  return { thin: ease(x / ropeThin), alive: 1 - ease((x - ropeFall) / (1 - ropeFall)) };
}

/**
 * The speeds that the drawing of a rope needs, m/s, from its `vm` at the share `x` of its phase: `held` is the one without its death, `before` the
 * one with which the phase began.
 */
export function ropeSpeeds(vm: number, x: number): { held: number; before: number } {
  const { ropeStartSpeed: start, ropeSpeed: { speed, of } } = tornadoLife;
  const { thin, alive } = ropeCourse(x);
  const held = vm / Math.max(alive, 1e-6);
  // `ropeAt` the other way round: held = (1 - thin) start peak + thin speed sqrt(peak / of), solved for the root of the peak.
  const [a, b] = [(1 - thin) * start, thin * speed / Math.sqrt(of)];
  const root = 2 * held / (b + Math.sqrt(b * b + 4 * a * held));
  return { held, before: start * root * root };
}

/**
 * The same in the phase `rope`: first the vortex gets thin and weaker, while it leans more and more, and then its wind dies.
 * `reach`: greatest offset of the top, m.
 */
function ropeAt({ vm, rm, tilt }: TornadoPlan, x: number, pos: Vec2, base: number, reach: number): TornadoState {
  const { ropeStartSpeed, ropeSpeed, ropeStartRadius, ropeLean } = tornadoLife;
  const widest = forRope(rm);
  const { thin, alive } = ropeCourse(x);
  const offset = blend(base * tornadoLife.tilt, reach, x / ropeLean);
  return {
    pos,
    topOffset: [tilt[0] * offset, tilt[1] * offset],
    vm: ((1 - thin) * ropeStartSpeed * vm + thin * ropeSpeed.speed * Math.sqrt(vm / ropeSpeed.of)) * alive,
    rm: (1 - thin) * widest * ropeStartRadius + thin * ropeRadius(widest),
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
  function planCycle(number: number) {
    const steps = (phase: Phase) => Math.round(between(phaseMinutes[phase], phaseRandom()) * 60 * stepsPerSecond);
    const lengths = {
      tower: steps('tower'), // only the first cycle has this phase
      organizing: steps('organizing'),
      rfd: steps('rfd'),
      tornado: steps('tornado'),
      rope: steps('rope'),
      decay: steps('decay'),
    };
    const plan = {
      steps: lengths,
      mesoV: between(mesocyclone.peakSpeed, phaseRandom()),
      tornadoDraw: phaseRandom(),
      newCycleDraw: phaseRandom(),
      newCycleDistance: between(mesocyclone.newCycleDistance, phaseRandom()),
      tornado: planTornado(indices, tornadoRandom),
    };
    plan.tornado.rm = planWidth(seed, number) ?? plan.tornado.rm;
    const birth = planBirth(seed, number, plan.tornado.vm);
    lengths.tornado += birth?.steps ?? 0;
    return { ...plan, birth };
  }

  const mesoR = between(mesocyclone.radius, phaseRandom());
  const base = tornadoStrength.baseShare * indices.lcl;
  const reach = Math.max(Math.min(tornadoLife.ropeTilt * base, tornadoLife.ropeReach * wallCloud.radius * mesoR), tornadoLife.tilt * base);
  // Without a level of free convection the tower does not grow into a storm, and nothing starts to rotate.
  const develops = indices.lfc !== null;

  let cycle = planCycle(0);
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
        cycleNumber++;
        cycle = planCycle(cycleNumber);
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
        tornado: phase === 'tornado' ? tornadoAt(cycle.tornado, cycle.birth, sinceBirth(steps - phaseStart, length, cycle.birth), pos, base)
          : phase === 'rope' ? ropeAt(cycle.tornado, x, pos, base, reach) : null,
      };
    },
  };
}
