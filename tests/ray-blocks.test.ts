import { expect, it } from 'bun:test';
import { mixedOrder } from '../src/render/ray-blocks';

it('stores every block of rays in a place of its own and finds it again', () => {
  for (const count of [1, 2, 7, 620, 1410, 1419, 4293]) {
    const { factor, inverse } = mixedOrder(count);
    const places = Array.from({ length: count }, (_, i) => i * factor % count);
    expect(new Set(places).size).toBe(count);
    expect(places.every((place, i) => place * inverse % count === i)).toBe(true);
  }
});
