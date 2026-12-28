import { loading as config } from '../../config/loading';
import type { BootState } from '../boot-signals';
import { setAttribute } from '../player/icons';
import { blocksOf, courseEnd, coverAt, halvesOf, jumpBefore, rows } from './course';
import { draw, pointSize, rowLength, rowSign } from './signs';

/** How many rectangles of the row are lit. Only what is really done counts. */
export function litBy({ hasScene, hasStorm, shaders, hasPicture }: BootState): number {
  const { code, scene, storm, shaders: all, picture } = config.row;
  // A page with fewer shaders than usual has all of them when it draws.
  const built = hasPicture ? all : Math.min(Math.floor(shaders.built / config.shaders * all), all);
  return code + (hasScene ? scene : 0) + (hasStorm ? storm : 0) + built + (hasPicture ? picture : 0);
}

/** The first picture in three sizes: for pieces that lie wrong, for squares and for coarse squares. */
interface Kept {
  readonly whole: OffscreenCanvas;
  readonly squares: OffscreenCanvas;
  readonly coarse: OffscreenCanvas;
}

/** The camera that begins to play, over the page while it loads. early.ts has made its elements; without them it does nothing. */
export class LoadingScreen {
  readonly #root = document.querySelector<HTMLElement>('#loading');
  readonly #isSmall = this.#root?.classList.contains('small') ?? false;
  readonly #blocks = blocksOf(this.#isSmall);
  #lit = 0;
  #kept: Kept | null = null;

  /** Takes the elements away at once: something has gone wrong, and its message has to be seen. */
  remove(): void {
    this.#root?.remove();
  }

  show(state: BootState): void {
    const lit = Math.max(litBy(state), this.#lit);
    const row = this.#root?.querySelector<HTMLCanvasElement>('.row');
    if (!row?.parentElement || lit === this.#lit) return;
    this.#lit = lit;
    draw(row, rowSign(lit), pointSize(this.#isSmall));
    setAttribute(row.parentElement, 'aria-valuenow', String(Math.round(lit / rowLength * 100)));
  }

  /** Whether `keep` still has something to do. */
  get needsPicture(): boolean {
    return this.#root?.isConnected === true && this.#kept === null && !this.#isCalm;
  }

  /** Copies the picture. Call it in the frame that has drawn it, later the canvas may be empty. */
  keep(film: HTMLCanvasElement): void {
    const share = Math.min(1, config.lines / Math.min(film.clientWidth, film.clientHeight));
    const whole = scaled(film, Math.round(film.clientWidth * share), Math.round(film.clientHeight * share));
    const halves = halvesOf(this.#isSmall);
    const squares = shrunk(whole, halves, rows);
    this.#kept = { whole, squares, coarse: shrunk(squares, halves / 3, rows / 3) };
  }

  /** The picture runs: the ground breaks up over it. Fulfilled when nothing of the screen is left. */
  async play(): Promise<void> {
    const root = this.#root;
    if (!root?.isConnected) return;
    root.classList.add('open');
    const began = performance.now();
    const isClean = root.classList.contains('clean');
    const end = isClean ? config.fade : config.end;
    // A key or a click ends the effect, and the game gets it too.
    const skip = new AbortController();
    const { signal } = skip;
    for (const type of ['pointerdown', 'keydown'] as const) addEventListener(type, () => skip.abort(), { signal });
    const layer = this.#kept && !this.#isCalm ? this.#layer(root, this.#kept) : null;
    for (let time = 0; time < end && !signal.aborted && root.isConnected; time = performance.now() - began) {
      layer?.(time);
      root.classList.toggle('played', time >= config.signs);
      await new Promise(requestAnimationFrame);
    }
    skip.abort();
    root.remove();
  }

  /** No blocks fly about: the ground only fades. */
  get #isCalm(): boolean {
    return this.#root?.classList.contains('clean') === true || matchMedia('(prefers-reduced-motion: reduce)').matches;
  }

  /** Puts the canvas of the blocks over the picture. The function draws a moment of the course if it is another one than before. */
  #layer(root: HTMLElement, { whole, squares, coarse }: Kept): (time: number) => void {
    const canvas = document.createElement('canvas');
    const { width, height } = Object.assign(canvas, { className: 'blocks', width: whole.width, height: whole.height });
    const pen = canvas.getContext('2d');
    root.prepend(canvas);
    const halves = halvesOf(this.#isSmall);
    const toX = (x: number) => Math.round(x * width / halves);
    const toY = (row: number) => Math.round(row * height / rows);
    let last = -1;
    return (time) => {
      const jump = jumpBefore(time);
      if (!pen || jump === last) return;
      last = jump;
      pen.clearRect(0, 0, width, height);
      if (jump >= courseEnd) return;
      pen.imageSmoothingEnabled = false;
      pen.fillStyle = config.ground.blue;
      for (const block of this.#blocks) {
        const cover = coverAt(block, jump);
        if (cover === 'nothing') continue;
        const { x, row } = block;
        const [left, top] = [toX(x), toY(row)];
        const [w, h] = [toX(x + block.width) - left, toY(row + 1) - top];
        if (cover === 'ground') pen.fillRect(left, top, w, h);
        else if (cover === 'squares') pen.drawImage(squares, x, row, block.width, 1, left, top, w, h);
        else if (cover === 'coarse') pen.drawImage(coarse, Math.floor(x / 3), Math.floor(row / 3), 1, 1, left, top, w, h);
        else pen.drawImage(whole, Math.max(Math.min(left + toX(cover), width - w), 0), top, w, h, left, top, w, h);
      }
    };
  }
}

function scaled(from: CanvasImageSource, width: number, height: number): OffscreenCanvas {
  const canvas = new OffscreenCanvas(width, height);
  canvas.getContext('2d')?.drawImage(from, 0, 0, width, height);
  return canvas;
}

/** By halves, because a browser reads only a few pixels for each new one. */
function shrunk(from: OffscreenCanvas, width: number, height: number): OffscreenCanvas {
  let last = from;
  while (last.width > width * 2 && last.height > height * 2) last = scaled(last, Math.ceil(last.width / 2), Math.ceil(last.height / 2));
  return scaled(last, width, height);
}
