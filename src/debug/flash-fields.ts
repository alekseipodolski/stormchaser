import type { LightningLight } from '../render/lightning';
import { element } from './element';
import { radios } from './radios';

/** `?flashstrands=1`: dense strands of the rain get less of the light of a flash behind them than the gaps, a trial until the author has decided. */
export function parseFlashStrands(search: string): boolean {
  return new URLSearchParams(search).get('flashstrands') === '1';
}

/** The part of the debug panel for the light of the flashes: a switch that works at once, which it also keeps in the address. */
export function flashFields(lightning: Pick<LightningLight, 'hasStrands'>): HTMLElement[] {
  return [
    element('h2', {}, 'Flashes'),
    radios('flashstrands', 'Strands of the rain', [{ value: 0, text: 'as the light falls' }, { value: 1, text: 'told apart' }],
      lightning.hasStrands ? 1 : 0, (value) => { lightning.hasStrands = value === 1; }),
  ];
}
