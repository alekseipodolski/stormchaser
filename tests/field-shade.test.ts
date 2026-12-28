import { describe, expect, it } from 'bun:test';
import { canopy, crops } from '../src/config/field';

describe('the ground between the stalks', () => {
  // Compares the config only. That the shader uses both shares in this way is seen in pictures, not tested here.
  it('is darker than their feet, but lets through more light than the law of Beer', () => {
    expect(canopy.floorShade).toBeLessThanOrEqual(canopy.rootShade);
    expect(canopy.floorShade).toBeGreaterThan(Math.exp(-0.5 * 3)); // leaf area index of 3
    // The ground gets all of this shade only under plants of at least 0.3 m, which are the dense crops.
    for (const { cover, height } of Object.values(crops)) if (cover > 0.9) expect(height).toBeGreaterThanOrEqual(0.3);
  });
});
