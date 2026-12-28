import { playback as config } from '../config/playback';
import { stateBetween } from '../storm/moment';
import type { MapPair, StormMoment, StormRun } from '../storm/moment';
import { stepsPerSecond } from '../storm/phases';
import { stepsPerPair } from '../storm/playback';
import type { RunStart, StormAnswer, StormRequest } from '../storm/playback';
import type { StormState } from '../storm/types';

/** What has arrived since a jump. Nothing in it is from before the jump. */
interface Stretch {
  jump: number;
  run: StormRun | null;
  clock: number;                // the present time, steps, with a fraction
  first: number;                // step of the first state
  states: StormState[];
  maps: MapPair[];              // of the present minute and the ones after it
}

/**
 * The storm for the page. It runs in a worker, and the page never waits for it: while a jump is being calculated, `update`
 * goes on giving the moment before the jump. A jump that was replaced by another one never appears.
 */
export class StormClient {
  /** Seconds of the storm per second. If the worker cannot keep up, the storm plays more slowly. */
  speed = 1;
  playing = false;
  readonly #worker: Worker;
  #run: StormRun | null = null; // of the last `start`
  #startedAt = 0;               // the jump that began it
  #jump = 0;
  #until = 0;                   // the last step that the worker was asked for
  #newest: Stretch | null = null;
  #shown: Stretch | null = null;
  #failed = false;
  #waited = 0;                  // s without an answer, while something is being calculated
  readonly #onError: (message: string) => void;

  /** `onError` is called if the storm cannot be calculated, for example on a sounding that ends too low. */
  constructor(onError: (message: string) => void) {
    this.#onError = onError;
    this.#worker = new Worker(new URL('./storm-worker.ts', import.meta.url), { type: 'module' });
    this.#worker.addEventListener('message', ({ data }: MessageEvent<StormAnswer>) => this.#receive(data));
    this.#worker.addEventListener('error', ({ message }) => this.#fail(message || 'its thread did not start'));
  }

  /** Begins a new run at `time`, s. `RunSettings` can be passed as they are. */
  start({ seed, day }: RunStart, time = 0): void {
    this.#run = null;
    this.#startedAt = this.#jump + 1;
    this.#jumpTo(time, { seed, day });
  }

  /** Goes to `time`, s from the start of the run, forward or back. */
  seek(time: number): void {
    if (!this.#newest) throw new Error('There is no run yet.');
    this.#jumpTo(time);
  }

  /** The chosen time, s. After a jump it is the new one at once, before the picture has it. */
  get time(): number {
    return (this.#newest?.clock ?? 0) / stepsPerSecond;
  }

  /** The chosen time is still being calculated. */
  get seeking(): boolean {
    return this.#newest !== this.#shown;
  }

  /** The chosen time could not be calculated. The moment before it stays. Another jump or another run tries again. */
  get failed(): boolean {
    return this.#failed && this.seeking;
  }

  /** The number of the last jump. Every `start` and `seek` is one. */
  get jump(): number {
    return this.#jump;
  }
  /** The jump that the moment of `update` belongs to. */
  get shownJump(): number {
    return this.#shown?.jump ?? 0;
  }

  /** Moves the time on by `dt`, s, if the storm plays, and gives the moment to draw. null until the first run has arrived. */
  update(dt: number): StormMoment | null {
    if (this.seeking && !this.#failed && (this.#waited += dt) > config.patience) this.#fail('it takes too long');
    const stretch = this.#shown;
    if (!stretch?.run) return null;
    const { states } = stretch;
    if (this.playing && !this.seeking) {
      const last = stretch.first + states.length - 1;
      stretch.clock = Math.max(stretch.clock, Math.min(stretch.clock + dt * this.speed * stepsPerSecond, last));
      const lead = this.#lead();
      if (this.#until - stretch.clock < lead / 2) this.#ask(stretch.clock, lead);
    }
    const step = Math.floor(stretch.clock);
    const minute = Math.floor(step / stepsPerPair);
    states.splice(0, step - stretch.first);
    stretch.first = step;
    while (stretch.maps[0] && stretch.maps[0].minute < minute) stretch.maps.shift();

    const [state, next] = states;
    const [maps] = stretch.maps;
    if (!state || !maps) throw new Error('The storm has no state for this moment.');
    return {
      run: stretch.run,
      state: next ? stateBetween(state, next, stretch.clock - step) : state,
      maps,
      mapShare: stretch.clock / stepsPerPair - minute,
    };
  }

  dispose(): void {
    this.#worker.terminate();
  }

  #fail(message: string): void {
    this.#failed = true;
    this.#onError(message);
  }

  #lead(): number {
    return Math.max(Math.ceil(config.lead * this.speed * stepsPerSecond), config.leastLead);
  }

  #jumpTo(time: number, start?: RunStart): void {
    const clock = Math.max(time, 0) * stepsPerSecond;
    this.#jump++;
    this.#failed = false;
    this.#waited = 0;
    this.#newest = { jump: this.#jump, run: this.#run, clock, first: Math.floor(clock), states: [], maps: [] };
    this.#ask(clock, this.#lead(), start);
  }

  #ask(clock: number, lead: number, start?: RunStart): void {
    this.#until = Math.ceil(clock) + lead;
    const request: StormRequest = { jump: this.#jump, from: Math.floor(clock), until: this.#until, ...start && { start } };
    this.#worker.postMessage(request, []);
  }

  #receive(answer: StormAnswer): void {
    this.#waited = 0;
    // A run belongs also to the jumps after its start.
    if ('run' in answer) {
      if (answer.jump < this.#startedAt || !this.#newest) return;
      this.#run = answer.run;
      this.#newest.run = answer.run;
      return;
    }
    if (answer.jump !== this.#jump || !this.#newest) return;
    if ('maps' in answer) this.#newest.maps.push(answer.maps);
    else {
      const { first, states, clock } = this.#newest;
      states.push(...answer.states);
      // A time between two steps needs both of them, and the second one may come later.
      if (first + states.length - 1 >= clock) this.#shown = this.#newest;
    }
  }
}
