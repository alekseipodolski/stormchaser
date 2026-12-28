import { boot as config } from '../config/boot';

/** How far the loading is. Only what is really done counts; no share of the time is guessed. */
export interface BootState {
  /** The scene is made in the memory of the page: tables of the sky, noise, objects. */
  readonly hasScene: boolean;
  /** The storm has calculated the first moment that is shown. */
  readonly hasStorm: boolean;
  /**
   * Passes of a frame whose shaders are built. They come in two lots, the field and then the storm, so `all` grows once.
   * It is final from `hasStorm` on. Each pass counts the same, but those of the cloud take the longest.
   */
  readonly shaders: { readonly built: number; readonly all: number };
  /** The picture is drawn for the first time. */
  readonly hasPicture: boolean;
  /** The picture really runs: the storm is there, and several frames in a row came in time. */
  readonly isRunning: boolean;
}

/** Tells a loading screen how far the page is and when the picture runs. It draws nothing and knows nothing about the screen. */
export class BootSignals {
  /** Fulfilled when `isRunning` becomes true. It never fails: a page that cannot draw shows its own message. */
  readonly running: Promise<void>;
  #state: BootState = { hasScene: false, hasStorm: false, shaders: { built: 0, all: 0 }, hasPicture: false, isRunning: false };
  readonly #listeners = new Set<(state: BootState) => void>();
  readonly #finish: () => void;
  #inTime = 0;
  #last: number | null = null;

  constructor() {
    const { promise, resolve } = Promise.withResolvers<void>();
    [this.running, this.#finish] = [promise, resolve];
  }

  get state(): BootState {
    return this.#state;
  }

  /** Calls the listener with the state now and after every change. Returns a function that ends this. */
  listen(listener: (state: BootState) => void): () => void {
    this.#listeners.add(listener);
    listener(this.#state);
    return () => void this.#listeners.delete(listener);
  }

  sceneMade(): void {
    if (!this.#state.hasScene) this.#set({ hasScene: true });
  }

  stormCalculated(): void {
    if (!this.#state.hasStorm) this.#set({ hasStorm: true });
  }

  shadersBuilt(built: number, all: number): void {
    this.#set({ shaders: { built, all } });
  }

  /** Call for every frame that is drawn, with its time on the clock of the page, ms. After a hidden page the count begins anew by itself. */
  frameDrawn(time: number): void {
    if (this.#state.isRunning) return;
    if (!this.#state.hasPicture) this.#set({ hasPicture: true });
    this.#inTime = this.#last !== null && time - this.#last <= config.longest ? this.#inTime + 1 : 0;
    this.#last = time;
    if (this.#inTime < config.frames || !this.#state.hasStorm) return;
    this.#set({ isRunning: true });
    this.#finish();
  }

  #set(change: Partial<BootState>): void {
    this.#state = { ...this.#state, ...change };
    for (const listener of this.#listeners) listener(this.#state);
  }
}

/** Fulfilled when the picture runs, or some time after the first one on a computer that draws every frame slowly. */
export function controlsMayCome(signals: BootSignals): Promise<void> {
  return new Promise((resolve) => {
    let isWaiting = false;
    const stop = signals.listen(({ hasPicture, hasStorm, isRunning }) => {
      if (isRunning) resolve();
      else if (hasPicture && hasStorm && !isWaiting) {
        isWaiting = true;
        setTimeout(resolve, config.slow);
      }
    });
    void signals.running.then(stop);
  });
}

/** Waits until the browser had the chance to show the page as it is now, so that a loading screen is there before the work begins. */
export function pageShown(): Promise<void> {
  return new Promise((resolve) => {
    // A hidden page gets no frames.
    if (document.hidden) resolve();
    else requestAnimationFrame(() => setTimeout(resolve));
  });
}
