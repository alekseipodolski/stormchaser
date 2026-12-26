import type { Sounding } from '../atmosphere/types';
import { stepsPerSecond } from './phases';
import type { CreateStorm, StormSim } from './types';

const stepsBetweenChecks = 200;

/** A storm that can go to any moment. The storm itself only steps forward, so going back plays it again from the start. */
export class Replay {
  storm: StormSim;
  step = 0;
  target = 0;
  readonly #create: () => StormSim;

  constructor(createStorm: CreateStorm, sounding: Sounding, seed: number, wrapped = false) {
    this.#create = () => createStorm(sounding, seed, wrapped);
    this.storm = this.#create();
  }

  /** Steps toward the target until `isLate`. Returns whether it is there. */
  run(isLate: () => boolean): boolean {
    if (this.target < this.step) {
      this.storm = this.#create();
      this.step = 0;
    }
    while (this.step < this.target) {
      const until = Math.min(this.step + stepsBetweenChecks, this.target);
      for (; this.step < until; this.step++) this.storm.step(1 / stepsPerSecond);
      if (isLate()) break;
    }
    return this.step === this.target;
  }
}
