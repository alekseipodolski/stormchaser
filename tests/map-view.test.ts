import { describe, expect, it } from 'bun:test';
import { multiples, roundStep, scaleFor, toGround, toScreen, zoomAt } from '../src/debug/map-view';

const view = { center: [1000, 2000], scale: 10, width: 800, height: 600 } as const;

describe('map view', () => {
  it('has north up and east to the right', () => {
    expect(toScreen(view, [1000, 2000])).toEqual([400, 300]);
    expect(toScreen(view, [2000, 2500])).toEqual([500, 250]);
  });

  it('goes back to the ground', () => {
    expect(toGround(view, ...toScreen(view, [-370, 4210]))).toEqual([-370, 4210]);
  });

  it('keeps the point under the pointer while zooming', () => {
    const zoomed = zoomAt(view, 2.5, 120, 500);
    expect(zoomed.scale).toBe(2.5);
    expect(toGround(zoomed, 120, 500)).toEqual(toGround(view, 120, 500));
  });

  it('fits a square into the shorter side', () => {
    expect(scaleFor(60_000, 800, 600)).toBe(100);
  });
});

describe('round steps', () => {
  it.each([[0.7, 1], [1, 1], [1.1, 2], [3, 5], [5.1, 10], [4600, 5000], [90_000, 100_000]])('%d gives %d', (least, step) => {
    expect(roundStep(least)).toBe(step);
  });

  it('lists the multiples in a range', () => {
    expect(multiples(5, -7, 10)).toEqual([-5, 0, 5, 10]);
    expect(multiples(5, 1, 4)).toEqual([]);
  });
});
