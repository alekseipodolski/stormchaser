import { footage as config } from '../config/footage';
import { sceneLines } from '../config/view';
import type { View } from '../render/view';
import { element } from './element';
import { radios, withValue } from './radios';

const looks = ['clean', 'footage'] as const;
type Look = typeof looks[number];
type Lines = 'full' | typeof sceneLines[number];
const allLines: readonly Lines[] = ['full', ...sceneLines];

/** The look of the picture as the address has it. */
export interface FootageChoice {
  readonly look: Look;
  /** Rows of the whole scene. null: as the look wants it. */
  readonly lines: Lines | null;
  /** Times the chosen strength and softness, 0 to `footage.most`. */
  readonly noise: number;
  readonly lens: number;
  readonly hasEvening: boolean;
  /** A trial until the author has decided. */
  readonly hasLighterRain: boolean;
}

/** `?look=clean`, or `?lines=480&noise=0.5&lens=1.2&evening=0&eveningrain=lighter`. What is missing or wrong is as in the config. */
export function parseFootage(search: string): FootageChoice {
  const parameters = new URLSearchParams(search);
  const times = (name: string) => {
    const text = parameters.get(name)?.trim() || 'none';
    return Number(text) >= 0 && Number(text) <= config.most ? Number(text) : 1;
  };
  const lines = parameters.get('lines');
  return {
    look: looks.find((look) => look === parameters.get('look')) ?? config.usual,
    lines: allLines.find((choice) => String(choice) === lines) ?? null,
    noise: times('noise'),
    lens: times('lens'),
    hasEvening: parameters.get('evening') !== '0',
    hasLighterRain: parameters.get('eveningrain') === 'lighter',
  };
}

/** Rows of the scene, null for as many as the screen allows. */
export function linesOf({ look, lines }: Pick<FootageChoice, 'look' | 'lines'>): number | null {
  if (lines !== null) return lines === 'full' ? null : lines;
  return look === 'footage' ? config.lines : null;
}

/** Sets the look, and gives the part of the debug panel for it: everything works at once and stays in the address. */
export function footageFields(view: Pick<View, 'footage' | 'limitLines'>, chosen: FootageChoice): HTMLElement[] {
  const { footage } = view;
  let now = chosen;
  const set = (change: Partial<FootageChoice>) => {
    now = { ...now, ...change };
    footage.isOn = now.look === 'footage';
    footage.noise = now.noise;
    footage.softness = now.lens;
    footage.hasEvening = now.hasEvening;
    footage.hasLighterRain = now.hasLighterRain;
    view.limitLines(linesOf(now));
    const rows = linesOf(now) ?? 'full';
    for (const input of rowChoice.querySelectorAll('input')) input.checked = input.value === String(rows);
    for (const input of ofFootage.flatMap((part) => [...part.querySelectorAll('input')])) input.disabled = !footage.isOn;
  };
  const slider = (name: 'noise' | 'lens', label: string) => {
    const output = element('output');
    const input = element('input', { type: 'range', min: '0', max: String(config.most), step: '0.1' });
    input.value = String(now[name]);
    const show = () => { output.textContent = `${input.valueAsNumber.toFixed(1)}x`; };
    input.addEventListener('input', () => {
      show();
      set({ [name]: input.valueAsNumber });
    });
    input.addEventListener('change', () => { history.replaceState(history.state, '', withValue(location.href, name, input.valueAsNumber)); });
    show();
    return element('label', {}, label, input, output);
  };
  const rowChoice = radios<Lines>('lines', 'Rows', allLines.map((value) => ({ value, text: String(value) })), 'full', (lines) => set({ lines }));
  const ofFootage = [
    slider('noise', 'Noise'),
    slider('lens', 'Soft lens'),
    radios('evening', 'Evening light', [{ value: 1, text: 'on' }, { value: 0, text: 'off' }], now.hasEvening ? 1 : 0, (value) => set({ hasEvening: value === 1 })),
    radios('eveningrain', 'Rain in the evening', [{ value: 'before', text: 'as before' }, { value: 'lighter', text: 'lighter' }],
      now.hasLighterRain ? 'lighter' : 'before', (value) => set({ hasLighterRain: value === 'lighter' })),
  ];
  const lookChoice = radios('look', 'Picture', looks.map((value) => ({ value, text: value })), now.look, (look) => set({ look }));
  set({});
  return [element('h2', {}, 'Look'), lookChoice, rowChoice, ...ofFootage];
}
