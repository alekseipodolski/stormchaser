// Threefry-4x32 with 20 rounds: J. K. Salmon, M. A. Moraes, R. O. Dror, D. E. Shaw, "Parallel random numbers:
// as easy as 1, 2, 3", SC11, https://doi.org/10.1145/2063384.2063405. The constants and the numbering of the words
// follow the authors' library, https://github.com/DEShawResearch/random123, include/Random123/threefry.h.
//
// It is a cipher that turns a counter into four random words under a key. The seed is a part of the key, so
// neighbouring seeds need no extra mixing, and any value can be computed without the ones before it.

/** Rotation distances of rounds 1-4, which are also rounds 9-12 and 17-20. */
const oddGroup = [10, 26, 11, 21, 13, 27, 23, 5] as const;
/** Rotation distances of rounds 5-8 and 13-16. */
const evenGroup = [6, 20, 17, 11, 25, 10, 18, 20] as const;
const parity = 0x1bd11bda;

function rotate(x: number, bits: number): number {
  return (x << bits) | (x >>> (32 - bits));
}

/** Exported only to be tested against published values. Writes four unsigned words to `out`. */
export function threefry4x32(
  c0: number, c1: number, c2: number, c3: number,
  k0: number, k1: number, k2: number, k3: number,
  out: Uint32Array,
): void {
  let k4 = parity ^ k0 ^ k1 ^ k2 ^ k3;
  let x0 = (c0 + k0) | 0;
  let x1 = (c1 + k1) | 0;
  let x2 = (c2 + k2) | 0;
  let x3 = (c3 + k3) | 0;

  for (let group = 1; group <= 5; group++) {
    const [r0, r1, r2, r3, r4, r5, r6, r7] = group % 2 === 1 ? oddGroup : evenGroup;
    x0 = (x0 + x1) | 0; x1 = rotate(x1, r0) ^ x0;
    x2 = (x2 + x3) | 0; x3 = rotate(x3, r1) ^ x2;
    x0 = (x0 + x3) | 0; x3 = rotate(x3, r2) ^ x0;
    x2 = (x2 + x1) | 0; x1 = rotate(x1, r3) ^ x2;
    x0 = (x0 + x1) | 0; x1 = rotate(x1, r4) ^ x0;
    x2 = (x2 + x3) | 0; x3 = rotate(x3, r5) ^ x2;
    x0 = (x0 + x3) | 0; x3 = rotate(x3, r6) ^ x0;
    x2 = (x2 + x1) | 0; x1 = rotate(x1, r7) ^ x2;

    // Every group of four rounds ends with adding the key, moved by one word each time.
    const first = k0;
    k0 = k1; k1 = k2; k2 = k3; k3 = k4; k4 = first;
    x0 = (x0 + k0) | 0;
    x1 = (x1 + k1) | 0;
    x2 = (x2 + k2) | 0;
    x3 = (x3 + k3 + group) | 0;
  }

  out[0] = x0;
  out[1] = x1;
  out[2] = x2;
  out[3] = x3;
}

/**
 * Independent sources of randomness within one seed: drawing more from one does not change the others.
 * A new number changes every storm of that source, so add new ones at the end and do not renumber.
 */
export const streams = {
  phases: 0, tornado: 1, precipitation: 2, gusts: 3, wind: 4, land: 5, cloud: 6, lightning: 7, birth: 8, cumulus: 9, cirrus: 10,
  width: 11, subvortices: 12, day: 13,
} as const;
export type Stream = (typeof streams)[keyof typeof streams];

// The third key word keeps the sequences and the lattice apart even if they use the same stream.
const sequenceKey = 0;
const latticeKey = 1;

/** Turns a 32-bit word into a number in [0, 1). Division by a power of two is exact. */
function toUnit(words: Uint32Array, index: number): number {
  return (words[index] ?? 0) / 2 ** 32;
}

/** Uniform numbers in [0, 1), a new one with each call. The seed is an unsigned 32-bit integer. */
export function createRandom(seed: number, stream: Stream): () => number {
  const words = new Uint32Array(4);
  let drawn = 0;
  return () => {
    const index = drawn % 4;
    if (index === 0) threefry4x32(drawn / 4, 0, 0, 0, seed, stream, sequenceKey, 0, words);
    drawn++;
    return toUnit(words, index);
  };
}

const latticeWords = new Uint32Array(4);

/** A uniform number in [0, 1) that depends only on the arguments. The coordinates are signed 32-bit integers. */
export function randomAt(seed: number, stream: Stream, x: number, y: number, z: number, t: number): number {
  threefry4x32(x, y, z, t, seed, stream, latticeKey, 0, latticeWords);
  return toUnit(latticeWords, 0);
}
