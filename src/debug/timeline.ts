import type { DayIndices, Vec2 } from '../atmosphere/types';
import { viewer as config } from '../config/viewer';
import { createPhases, stepsPerSecond } from '../storm/phases';
import type { Phase, StormState } from '../storm/types';

// What happens during a whole run, found by playing its phases once from the start. Times are counted in steps of the
// storm, because whole numbers do not drift.

export { stepsPerSecond };
export const stepLength = 1 / stepsPerSecond; // s
/** Phases last at least a minute, so looking once a second misses none. A phase is found up to a second after it began. */
const phaseCheck = stepsPerSecond;

export interface PhaseSpan {
  readonly phase: Phase;
  readonly start: number;
  readonly end: number;
}

export interface TornadoSpan {
  readonly start: number;       // begins with the phase `tornado`, when `vm` is 0
  readonly end: number;         // the end of `rope`
  readonly strongest: number;   // step with the highest `vm`
  readonly vm: number;          // its highest value, m/s
  readonly rm: number;          // the highest value, m
  readonly length: number;      // of the path, m
}

export interface TrackPoint {
  readonly step: number;
  readonly pos: Vec2;
  readonly tornado: boolean;
}

export interface Timeline {
  readonly end: number;         // when the last mesocyclone is gone
  readonly cutOff: boolean;     // the storm lives on, but the viewer stops here
  readonly cycles: number;      // mesocyclones
  readonly phases: readonly PhaseSpan[];
  readonly tornadoes: readonly TornadoSpan[];
  readonly track: readonly TrackPoint[];
}

export function buildTimeline(indices: DayIndices, seed: number): Timeline {
  const storm = createPhases(indices, seed);
  const phases: { phase: Phase; start: number; end: number }[] = [];
  const tornadoes: { -readonly [Key in keyof TornadoSpan]: TornadoSpan[Key] }[] = [];
  const track: TrackPoint[] = [];
  const longest = config.longestRun * 3600 * stepsPerSecond;
  let last: StormState | null = null;
  let step = 0;
  let state = storm.state();

  for (;;) {
    const { tornado } = state;
    const changed = state.phase !== last?.phase;
    const span = phases.at(-1);
    if (span) span.end = step;
    if (changed) phases.push({ phase: state.phase, start: step, end: step });

    if (tornado && !last?.tornado) tornadoes.push({ start: step, end: step, strongest: step, vm: 0, rm: 0, length: 0 });
    const current = tornadoes.at(-1);
    if (current && last?.tornado) {
      current.end = step;
      current.length += Math.hypot(state.pos[0] - last.pos[0], state.pos[1] - last.pos[1]);
    }
    if (current && tornado) {
      if (tornado.vm > current.vm) Object.assign(current, { vm: tornado.vm, strongest: step });
      current.rm = Math.max(current.rm, tornado.rm);
    }

    const over = state.phase === 'decay' && state.phaseProgress === 1;
    if (over || changed || step >= longest || step % (config.trackStep * stepsPerSecond) === 0) {
      track.push({ step, pos: state.pos, tornado: tornado !== null });
    }
    // Between two cycles `decay` also ends, but then the next state is already in the phase `organizing`.
    if (over || step >= longest) {
      const cycles = phases.filter(({ phase }) => phase === 'organizing').length;
      return { end: step, cutOff: !over, cycles, phases, tornadoes, track };
    }
    last = state;
    for (let i = 0; i < phaseCheck; i++) storm.step(stepLength);
    step += phaseCheck;
    state = storm.state();
  }
}

/** The first event after `step`, or null. */
export function nextStart(spans: readonly { readonly start: number }[], step: number): number | null {
  return spans.find(({ start }) => start > step)?.start ?? null;
}

/** The last event before `step`, or null. */
export function previousStart(spans: readonly { readonly start: number }[], step: number): number | null {
  return spans.findLast(({ start }) => start < step)?.start ?? null;
}

/** Where the viewer opens a storm: at the strongest moment of the first tornado, otherwise at the end of the first RFD phase. */
export function interestingStep({ tornadoes, phases, end }: Timeline): number {
  return tornadoes[0]?.strongest ?? phases.find(({ phase }) => phase === 'rfd')?.end ?? Math.floor(end / 2);
}

/** The next seed after `seed` whose storm has a tornado, or null if none of the next `seedsToSearch` has. `dayOf` gives the day of a seed. */
export function nextTornadoSeed(dayOf: (seed: number) => DayIndices, seed: number): number | null {
  for (let i = 1; i <= config.seedsToSearch; i++) {
    const candidate = (seed + i) % 2 ** 32;
    const indices = dayOf(candidate);
    if (indices.lfc !== null && hasTornado(indices, candidate)) return candidate;
  }
  return null;
}

/** A tornado lasts at least 4 minutes with its rope stage, so looking every 10 s is enough. */
function hasTornado(indices: DayIndices, seed: number): boolean {
  const storm = createPhases(indices, seed);
  const longest = config.longestRun * 3600 * stepsPerSecond;
  for (let step = 0; step < longest; step++) {
    storm.step(stepLength);
    if (step % (10 * stepsPerSecond) !== 0) continue;
    const { tornado, phase, phaseProgress } = storm.state();
    if (tornado) return true;
    if (phase === 'decay' && phaseProgress === 1) return false;
  }
  return false;
}

const pad = (value: number) => String(value).padStart(2, '0');

/** 1:02:03 */
export function formatTime(step: number): string {
  const seconds = Math.floor(step / stepsPerSecond);
  return `${Math.floor(seconds / 3600)}:${pad(Math.floor(seconds / 60) % 60)}:${pad(seconds % 60)}`;
}
