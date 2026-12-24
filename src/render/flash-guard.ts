import { lightningDrawing as config } from '../config/rain';

/** Lets a flash through only if fewer than `most` new ones were let through in the last second of real time. */
export class FlashGuard {
  readonly #most: number;
  #clock = 0;                   // s of real time
  #admitted: number[] = [];     // when, on this clock
  readonly #known = new Map<number, boolean>();

  constructor(most: number = config.most) {
    this.#most = most;
  }

  /**
   * The storm itself has no more than that, but a storm that is played faster or jumps can bring them closer together. Then
   * the flash is left out from its start to its end. `seconds` have passed since the last call.
   */
  admit<T extends { readonly slot: number }>(flashes: readonly T[], seconds: number): T[] {
    this.#clock += seconds;
    this.#admitted = this.#admitted.filter((time) => this.#clock - time <= 1);
    const present = new Set(flashes.map(({ slot }) => slot));
    for (const slot of this.#known.keys()) if (!present.has(slot)) this.#known.delete(slot);
    return flashes.filter(({ slot }) => {
      let isShown = this.#known.get(slot);
      if (isShown === undefined) {
        isShown = this.#admitted.length < this.#most;
        if (isShown) this.#admitted.push(this.#clock);
        this.#known.set(slot, isShown);
      }
      return isShown;
    });
  }
}
