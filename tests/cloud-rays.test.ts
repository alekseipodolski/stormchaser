import { describe, expect, it } from 'vitest';
import { raySquare, squareOrder } from '../src/render/cloud';

describe('the rays of the cloud', () => {
  it('are one for 4 pixels on a usual screen and one for 16 on a dense one, so both have about as many', () => {
    expect([1, 1.25].map(raySquare)).toEqual([2, 2]);
    expect([1.5, 2].map(raySquare)).toEqual([4, 4]);
  });

  it('come to every pixel of the square once before one gets the second', () => {
    for (const scale of [1, 2, 4]) {
      const order = squareOrder(scale);
      expect(order).toHaveLength(scale ** 2);
      expect(new Set(order.map(([x, y]) => y * scale + x)).size).toBe(scale ** 2);
      for (const [x, y] of order) for (const at of [x, y]) expect([0, 1, 2, 3].slice(0, scale)).toContain(at);
    }
  });

  it('go to another quarter of the square in every frame', () => {
    const order = squareOrder(4);
    for (const [i, [x, y]] of order.entries()) {
      const [nextX, nextY] = order[(i + 1) % order.length] ?? [NaN, NaN];
      expect([Math.floor(nextX / 2), Math.floor(nextY / 2)]).not.toEqual([Math.floor(x / 2), Math.floor(y / 2)]);
    }
  });
});
