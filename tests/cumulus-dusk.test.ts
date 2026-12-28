import { describe, expect, it } from 'bun:test';
import { cumulusAtDusk } from '../src/config/cumulus';
import { cumulusDusk } from '../src/render/cumulus-nodes';

describe('the light of small clouds at dusk', () => {
  it('is as it was as long as their tops are pink', () => {
    for (const degrees of [cumulusAtDusk.sun[0], 2, 7.2, 18.4, 70]) expect(cumulusDusk(degrees)).toBe(0);
  });

  it('has changed when the sun has left them, without a jump', () => {
    for (const degrees of [cumulusAtDusk.sun[1], -3, -10]) expect(cumulusDusk(degrees)).toBe(1);
    for (let degrees = 3; degrees > -3; degrees -= 0.05) expect(cumulusDusk(degrees - 0.05) - cumulusDusk(degrees)).toBeLessThan(0.05); // a quarter of a minute
  });
});
