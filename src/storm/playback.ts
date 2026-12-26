import { generateSounding } from '../atmosphere/hodograph';
import { meltingLevel } from '../atmosphere/profile';
import type { DayIndices, GeneratedDay, Sounding } from '../atmosphere/types';
import { precipitationMap } from '../config/precipitation';
import { createCirrusField } from './cirrus';
import { createCloudField } from './cloud';
import { createCumulusField } from './cumulus';
import type { MapPair, StormRun } from './moment';
import { stepsPerSecond } from './phases';
import { createPrecipitationField, packMaps } from './precipitation';
import { Replay } from './replay';
import { createStorm } from './storm';
import type { StormState } from './types';
import { createWindField } from './wind';

// The part of the storm's own thread that needs no browser, docs/SPEC.md section 10, task 2.1. Times are counted in steps.

export const stepsPerPair = precipitationMap.interval * stepsPerSecond;

export interface RunStart {
  readonly seed: number;
  readonly day: GeneratedDay | Sounding;
  /** For a `Sounding`; a generated day says it itself. */
  readonly wrapped?: boolean;
}

/** What the page wants. A request replaces the one before it. */
export interface StormRequest {
  /** Grows with every jump and every new run. The answers carry it, so late ones can be told apart. */
  readonly jump: number;
  /** The first and the last step to send. `from` counts only in the first request of a jump. */
  readonly from: number;
  readonly until: number;
  /** Begins a new run. */
  readonly start?: RunStart;
}

/** They come in order: the run before its first pair of maps, and a pair before the states of its minute. */
export type StormAnswer = { readonly jump: number } & (
  | { readonly run: StormRun }
  | { readonly maps: MapPair }
  | { readonly first: number; readonly states: readonly StormState[] }  // step after step, beginning with `first`
);

/** `transfer` lists the buffers that the sender does not need any more. */
export type SendAnswer = (answer: StormAnswer, transfer: ArrayBufferLike[]) => void;

/** What the page has to know about a run. It takes about 0.3 s, nearly all of them for the cloud. */
export function createStormRun(sounding: Sounding, indices: DayIndices, seed: number, wrapped = false): StormRun {
  const wind = createWindField(sounding, seed);
  const cloud = createCloudField(sounding, indices, createPrecipitationField(sounding, indices, wind, seed, wrapped), seed);
  return { seed, indices, wrapped, melting: meltingLevel(sounding), wind, cloud, cumulus: createCumulusField(sounding, indices, seed), cirrus: createCirrusField(sounding, seed) };
}

/** Plays the storm as the page asks for it. */
export class Playback {
  readonly #send: SendAnswer;
  #start: RunStart | null = null;
  #replay: Replay | null = null;
  #jump = 0;
  #next = 0;                    // step to send
  #until = -1;
  #minute = -1;                 // whose maps the page has

  constructor(send: SendAnswer) {
    this.#send = send;
  }

  ask({ jump, from, until, start }: StormRequest): void {
    if (start) {
      this.#start = start;
      this.#replay = null;
    }
    if (jump !== this.#jump) {
      this.#jump = jump;
      this.#next = from;
      this.#minute = -1;
    }
    this.#until = until;
  }

  /** Works on the last request until `isLate`. Returns whether it is done. A step or the maps of a minute are not divided. */
  run(isLate: () => boolean): boolean {
    if (!this.#start) return true;
    const jump = this.#jump;
    const replay = this.#replay ??= this.#begin(this.#start);
    let states: StormState[] = [];
    const flush = () => {
      if (states.length > 0) this.#send({ jump, first: this.#next - states.length, states }, []);
      states = [];
    };
    do {
      if (this.#next > this.#until) break;
      replay.target = this.#next;
      if (!replay.run(isLate)) break;
      const minute = Math.floor(this.#next / stepsPerPair);
      if (minute !== this.#minute) {
        flush();
        const { before, after } = replay.storm.precipitation();
        const data = packMaps(before, after);
        this.#send({ jump, maps: { minute, data } }, [data.buffer]);
        this.#minute = minute;
      }
      states.push(replay.storm.state());
      this.#next++;
    } while (!isLate());
    flush();
    return this.#next > this.#until;
  }

  #begin({ seed, day, wrapped: chosen = false }: RunStart): Replay {
    const [sounding, wrapped] = 'hodograph' in day ? [generateSounding(day), day.wrapped ?? false] : [day, chosen];
    const replay = new Replay(createStorm, sounding, seed, wrapped);
    const run = createStormRun(sounding, replay.storm.indices, seed, wrapped);
    const { wind, cloud, cumulus, cirrus } = run;
    const buffers = [
      wind.backgroundU, wind.backgroundV, wind.gusts.east, wind.gusts.north, cloud.noise.data, cumulus.shapes, cumulus.places, cirrus.map,
    ].map(({ buffer }) => buffer);
    this.#send({ jump: this.#jump, run }, buffers);
    return replay;
  }
}
