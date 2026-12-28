import { describe, expect, it } from 'bun:test';
import { createRandom, randomAt, streams, threefry4x32 } from '../src/storm/random';
import { lattice, seed, sequence } from './helpers/random-values';

const seeds = Array.from({ length: 10_000 }, (_, i) => i);

/** Chi-squared statistic of a split of [0, 1) into 100 equal bins. */
function chiSquared(values: number[]): number {
  const bins = Array.from({ length: 100 }, () => 0);
  for (const value of values) {
    const bin = Math.floor(value * 100);
    bins[bin] = (bins[bin] ?? NaN) + 1; // NaN for a value outside [0, 1)
  }
  const expected = values.length / 100;
  return bins.reduce((sum, count) => sum + (count - expected) ** 2 / expected, 0);
}

function mean(values: number[]): number {
  return values.reduce((sum, value) => sum + value, 0) / values.length;
}

function covariance(a: number[], b: number[]): number {
  const [meanA, meanB] = [mean(a), mean(b)];
  return mean(a.map((value, i) => (value - meanA) * ((b[i] ?? NaN) - meanB)));
}

function correlation(a: number[], b: number[]): number {
  return covariance(a, b) / Math.sqrt(covariance(a, a) * covariance(b, b));
}

// Limits that a true random source exceeds once in 1000 checks. The values are fixed by the seeds, so the tests are not flaky.
const chiSquaredLimit = 148.2; // 99 degrees of freedom
const correlationLimit = 3.29 / Math.sqrt(seeds.length);

describe('threefry4x32', () => {
  // The lines "threefry4x32 20" of tests/kat_vectors in https://github.com/DEShawResearch/random123.
  it.each([
    [[0, 0, 0, 0, 0, 0, 0, 0], [0x9c6ca96a, 0xe17eae66, 0xfc10ecd4, 0x5256a7d8]],
    [
      [0xffffffff, 0xffffffff, 0xffffffff, 0xffffffff, 0xffffffff, 0xffffffff, 0xffffffff, 0xffffffff],
      [0x2a881696, 0x57012287, 0xf6c7446e, 0xa16a6732],
    ],
    [
      [0x243f6a88, 0x85a308d3, 0x13198a2e, 0x03707344, 0xa4093822, 0x299f31d0, 0x082efa98, 0xec4e6c89],
      [0x59cd1dbb, 0xb8879579, 0x86b5d00c, 0xac8b6d84],
    ],
  ] as const)('gives the published values, case %#', ([c0, c1, c2, c3, k0, k1, k2, k3], words) => {
    const out = new Uint32Array(4);
    threefry4x32(c0, c1, c2, c3, k0, k1, k2, k3, out);
    expect([...out]).toEqual(words);
  });
});

describe('createRandom', () => {
  it('gives the 1000 values of the reference implementation', () => {
    const random = createRandom(seed, streams.tornado);
    expect(sequence).toHaveLength(1000);
    expect(sequence.map(() => random() * 2 ** 32)).toEqual(sequence);
  });

  it('keeps a stream unchanged while others are drawn from', () => {
    const alone = createRandom(1, streams.tornado);
    const expected = seeds.slice(0, 100).map(() => alone());

    const phases = createRandom(1, streams.phases);
    const tornado = createRandom(1, streams.tornado);
    const mixed = expected.map((_, i) => {
      for (let extra = 0; extra < i % 7; extra++) phases();
      return tornado();
    });
    expect(mixed).toEqual(expected);
  });

  it('gives uniform first values over neighbouring seeds', () => {
    for (const stream of Object.values(streams)) {
      expect(chiSquared(seeds.map((n) => createRandom(n, stream)()))).toBeLessThan(chiSquaredLimit);
    }
  });

  it('gives unrelated values for neighbouring seeds, streams and draws', () => {
    const first = seeds.map((n) => createRandom(n, streams.phases)());
    const nextSeed = seeds.map((n) => createRandom(n + 1, streams.phases)());
    const nextStream = seeds.map((n) => createRandom(n, streams.tornado)());
    const nextDraw = seeds.map((n) => {
      const random = createRandom(n, streams.phases);
      random();
      return random();
    });
    for (const other of [nextSeed, nextStream, nextDraw]) {
      expect(Math.abs(correlation(first, other))).toBeLessThan(correlationLimit);
    }
  });
});

describe('randomAt', () => {
  it.each(lattice)('gives the value of the reference implementation at $at', ({ at, word }) => {
    expect(randomAt(seed, streams.gusts, ...at) * 2 ** 32).toBe(word);
  });

  it('does not repeat the sequence of the same stream', () => {
    expect(randomAt(1, streams.gusts, 0, 0, 0, 0)).not.toBe(createRandom(1, streams.gusts)());
  });

  it('is uniform and unrelated between neighbouring points on every axis', () => {
    // A block of 10 x 10 x 10 x 10 points around zero.
    const points = seeds.map((n) => [n % 10, Math.floor(n / 10) % 10, Math.floor(n / 100) % 10, Math.floor(n / 1000)]
      .map((c) => c - 5) as [number, number, number, number]);
    const values = points.map((at) => randomAt(1, streams.gusts, ...at));
    expect(chiSquared(values)).toBeLessThan(chiSquaredLimit);

    for (const [dx, dy, dz, dt] of [[1, 0, 0, 0], [0, 1, 0, 0], [0, 0, 1, 0], [0, 0, 0, 1]] as const) {
      const moved = points.map(([x, y, z, t]) => randomAt(1, streams.gusts, x + dx, y + dy, z + dz, t + dt));
      expect(Math.abs(correlation(values, moved))).toBeLessThan(correlationLimit);
    }
  });
});
