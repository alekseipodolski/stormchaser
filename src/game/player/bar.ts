import { element } from '../element';
import { setAttribute, setText } from './icons';
import { clamp, shareOf, stepAside, valueAt } from './scale';
import type { Label, PlacedTick, Range } from './scale';

export interface BarOptions {
  readonly kind: 'storm' | 'day';
  readonly name: string;
  /** What an arrow key moves, and with Shift. Page Up and Page Down move the large one. */
  readonly step: { readonly usual: number; readonly large: number };
  /** The value that the pointer chooses at this one. `unit` is what a pixel stands for. */
  readonly choose: (value: number, unit: number) => number;
  /** The words over the pointer. */
  readonly describe: (value: number) => string;
  readonly onInput: (value: number) => void;
}

export interface BarDrawing {
  readonly background: string;
  readonly spans: readonly { readonly className: string; readonly from: number; readonly to: number }[];
  /** Each in the middle of its stretch, which it does not leave. */
  readonly names: readonly { readonly from: number; readonly to: number; readonly content: readonly (Node | string)[] }[];
  readonly ticks: readonly (PlacedTick & { readonly className?: string })[];
}

/**
 * A wide bar to choose a time. A transparent slider of the browser lies over the drawing: it has the focus, the name and
 * the value for the keyboard and for screen readers. The pointer is followed here, because a drag has to stay with the range that it began on.
 */
export class Bar {
  readonly element: HTMLElement;
  readonly input = element('input', { type: 'range', min: '0', max: '1', step: '1' });
  readonly #options: BarOptions;
  readonly #rail = element('div', { className: 'rail' });
  readonly #marks = element('div', { className: 'marks' });
  readonly #thumb = element('div', { className: 'thumb' });
  readonly #bubble = element('div', { className: 'bubble' });
  #range: Range = [0, 1];
  /** The range at the beginning of a drag. It stays until the end of it. */
  #held: Range | null = null;
  #value = 0;
  #width = 0;
  #drawn = '';
  #labels: { readonly element: HTMLElement; readonly label: Label }[] = [];
  /** Half of the handle with a little room, px. Measured, so that it may have any shape. */
  #handle = 0;

  constructor(options: BarOptions, onResize: () => void) {
    this.#options = options;
    this.input.ariaLabel = options.name;
    this.element = element('div', { className: `bar ${options.kind}` }, this.input, this.#rail, this.#marks, this.#thumb, this.#bubble);
    new ResizeObserver(([entry]) => {
      this.#width = entry?.contentRect.width ?? 0;
      onResize();
    }).observe(this.element);

    this.element.addEventListener('mousedown', (event) => event.preventDefault()); // it would take the focus away again
    this.element.addEventListener('pointerdown', (event) => {
      if (event.button !== 0) return;
      this.#held = this.#range;
      this.element.setPointerCapture(event.pointerId);
      this.element.classList.add('held');
      this.input.focus({ preventScroll: true });
      this.#point(event);
    });
    this.element.addEventListener('pointermove', (event) => this.#point(event));
    for (const name of ['pointerup', 'pointercancel'] as const) {
      this.element.addEventListener(name, () => {
        this.#held = null;
        this.element.classList.remove('held');
      });
    }
    // From a screen reader. The keys below do not come here.
    this.input.addEventListener('input', () => options.onInput(this.input.valueAsNumber));
    this.input.addEventListener('keydown', (event) => this.#press(event));
  }

  /** What the bar shows now. */
  get range(): Range {
    return this.#held ?? this.#range;
  }
  get width(): number {
    return this.#width;
  }
  get isHeld(): boolean {
    return this.#held !== null;
  }

  /** Draws it anew if `key` is another one than the last time. */
  draw(key: string, range: Range, content: () => BarDrawing): void {
    if (this.#drawn === key || this.#held) return;
    this.#drawn = key;
    this.#range = range;
    this.input.min = String(range[0]);
    this.input.max = String(range[1]);
    const { background, spans, names, ticks } = content();
    const place = (value: number) => `${(shareOf(range, value) * 100).toFixed(3)}%`;
    this.#rail.style.background = background;
    this.#rail.replaceChildren(...spans.map(({ className, from, to }) => {
      const span = element('i', { className });
      span.style.left = place(from);
      span.style.right = `${(100 - shareOf(range, to) * 100).toFixed(3)}%`;
      return span;
    }));
    const width = this.#width;
    const written = [
      ...ticks.map(({ x, text, side, isKey, className = '' }) => {
        const tick = element('span', { className: `tick ${isKey ? 'key' : ''} ${side ?? ''} ${className}` }, text);
        tick.style.left = `${x.toFixed(1)}px`;
        return { element: tick, within: isKey ? [0, width] as const : null };
      }),
      ...names.map(({ from, to, content: parts }) => {
        const name = element('span', { className: 'name' }, ...parts);
        name.style.left = place((from + to) / 2);
        return { element: name, within: [shareOf(range, from) * width, shareOf(range, to) * width] as const };
      }),
    ];
    this.#marks.replaceChildren(...written.map(({ element: mark }) => mark));
    const { left } = this.element.getBoundingClientRect();
    this.#handle = this.#thumb.offsetWidth / 2 + 2;
    this.#labels = written.map(({ element: mark, within }) => {
      const box = mark.getBoundingClientRect();
      const sign = mark.querySelector('svg');
      return { element: mark, label: { left: box.left - left, width: box.width, within, ...sign && { short: box.width - sign.getBoundingClientRect().width - 3 } } };
    });
  }

  /** Nothing that is written lies under the handle. */
  #clear(x: number): void {
    const steps = stepAside(this.#labels.map(({ label }) => label), [x - this.#handle, x + this.#handle]);
    for (const [i, { element: { style, classList } }] of this.#labels.entries()) {
      const { shift, isShort } = steps[i] ?? { shift: 0, isShort: false };
      const [visibility, translate] = [shift === null ? 'hidden' : '', shift ? `${shift.toFixed(1)}px` : ''];
      if (style.visibility !== visibility) style.visibility = visibility;
      if (style.translate !== translate) style.translate = translate;
      if (classList.contains('short') !== isShort) classList.toggle('short', isShort);
    }
  }

  /** `spoken` is what a screen reader says for the value, null to leave it. */
  show(value: number, spoken: string | null, isBusy: boolean): void {
    this.#value = value;
    const x = shareOf(this.range, value) * this.#width;
    const place = `translateX(${x.toFixed(1)}px)`;
    if (this.#thumb.style.transform !== place) this.#thumb.style.transform = place;
    this.#clear(x);
    if (this.#thumb.classList.contains('busy') !== isBusy) this.#thumb.classList.toggle('busy', isBusy);
    if (spoken === null) return;
    // The slider refuses what is outside, so it is compared with what it would take.
    const inside = clamp(value, Number(this.input.min), Number(this.input.max));
    if (Math.abs(this.input.valueAsNumber - inside) >= 0.5) this.input.value = String(inside);
    setAttribute(this.input, 'aria-valuetext', spoken);
  }

  #point({ clientX, type }: PointerEvent): void {
    // Measured here: just after the player has opened, `#width` is still that of the hidden bar, 0.
    const { left, width } = this.element.getBoundingClientRect();
    const [from, to] = this.range;
    const value = this.#options.choose(valueAt(this.range, (clientX - left) / width), (to - from) / width);
    setText(this.#bubble, this.#options.describe(value));
    // Within the window also at the ends of the bar.
    const half = this.#bubble.offsetWidth / 2 + 8;
    this.#bubble.style.left = `${clamp(clientX, half, innerWidth - half) - left}px`;
    if (this.#held && (type === 'pointerdown' || type === 'pointermove')) this.#options.onInput(value);
  }

  #press(event: KeyboardEvent): void {
    if (event.metaKey || event.ctrlKey || event.altKey) return;
    const { usual, large } = this.#options.step;
    const arrow = event.shiftKey ? large : usual;
    const moves: Record<string, number> = {
      ArrowLeft: -arrow, ArrowDown: -arrow, ArrowRight: arrow, ArrowUp: arrow, PageDown: -large, PageUp: large,
      Home: -Infinity, End: Infinity,
    };
    const move = moves[event.key];
    if (move === undefined) return;
    event.preventDefault();
    event.stopPropagation(); // the arrows move the storm when no bar has the focus
    this.#options.onInput(clamp(this.#value + move, this.#range[0], this.#range[1]));
  }
}
