import { waves as config } from '../../src/config/field';

// The waves over the wheat of src/render/field-waves.ts once more, for the CPU and with 64 bits: every packet near a place is added up.
// Places are scene axes x and z, m from the origin of the world.

type Pair = readonly [number, number];
export type Wind = (x: number, z: number) => Pair; // east and north, m/s

/** `cellRandom` of src/render/noise.ts: pcg3d. */
export function cellRandomValues(x: number, y: number, salt: number): [number, number, number] {
  let a = Math.imul(x, 1664525) + 1013904223 | 0;
  let b = Math.imul(y, 1664525) + 1013904223 | 0;
  let c = Math.imul(salt, 1664525) + 1013904223 | 0;
  const mixUp = () => {
    a = a + Math.imul(b, c) | 0;
    b = b + Math.imul(c, a) | 0;
    c = c + Math.imul(a, b) | 0;
  };
  mixUp();
  a ^= a >>> 16;
  b ^= b >>> 16;
  c ^= c >>> 16;
  mixUp();
  return [(a >>> 8) / 2 ** 24, (b >>> 8) / 2 ** 24, (c >>> 8) / 2 ** 24];
}

function smoothstep([from, to]: Pair, value: number): number {
  const t = Math.min(Math.max((value - from) / (to - from), 0), 1);
  return t * t * (3 - 2 * t);
}

/** Length, m, and strength of the waves where the wind map has this speed, m/s. */
export function waveIn(speed: number): { length: number; strength: number } {
  const crown = speed * config.crownShare;
  const [shortest, longest] = config.lengths;
  const { speeds, left } = config.pressed;
  return {
    length: Math.min(Math.max(crown * config.speedShare / config.frequency, shortest), longest),
    strength: smoothstep(config.appear, crown) * (1 + (left - 1) * smoothstep(speeds, crown)),
  };
}

const mix = (first: number, second: number, share: number) => first + (second - first) * share;

function burstAt([x, z]: Pair, seconds: number): number {
  const { size, life, from, least } = config.bursts;
  const [i, k, now] = [Math.floor(x / size), Math.floor(z / size), Math.floor(seconds / life)];
  const [a, b, c] = [x / size - i, z / size - k, seconds / life - now].map((share) => smoothstep([0, 1], share)) as [number, number, number];
  const noise = (time: number) => {
    const at = (right: number, down: number) => cellRandomValues(i + right, k + down, time + 2 ** 21)[0];
    return mix(mix(at(0, 0), at(1, 0), a), mix(at(0, 1), at(1, 1), a), b) * 2 - 1;
  };
  return mix(least, 1, smoothstep(from, mix(noise(now), noise(now + 1), c)));
}

/** The sum of the waves at a place, without the end of the map. */
export function waveAt([x, z]: Pair, seconds: number, wind: Wind): number {
  const { packets, frequency } = config;
  const { spacing, layers, life, drift } = packets;
  const cells = Math.ceil((spacing + config.lengths[1] * (1 + packets.lengths) * frequency * drift * life / 2 + packets.halfLength[1] + packets.halfWidth[1]) / spacing);
  const [column, row] = [Math.floor(x / spacing), Math.floor(z / spacing)];
  let sum = 0;
  for (let layer = 0; layer < layers; layer++) {
    for (let k = row - cells; k <= row + cells; k++) {
      for (let i = column - cells; i <= column + cells; i++) {
        const clock = seconds / life + cellRandomValues(i, k, layer)[0] + layer / layers;
        const birth = Math.floor(clock);
        const age = clock - birth;
        const salt = birth * layers + layer + layers;
        const [placeX, placeZ, start] = cellRandomValues(i, k, salt);
        const [loud, turn, stretch] = cellRandomValues(i, k, salt + 2 ** 20);
        const [long, wide] = cellRandomValues(i, k, salt + 2 ** 22);
        const halfLength = mix(...packets.halfLength, long);
        const halfWidth = mix(...packets.halfWidth, wide);
        const home = [(i + placeX) * spacing, (k + placeZ) * spacing] as const;
        const [east, north] = wind(...home);
        const speed = Math.hypot(east, north);
        const along = [east / speed, -north / speed] as const;
        const length = waveIn(speed).length * (1 + (stretch - 0.5) * 2 * packets.lengths);
        const way = length * frequency * drift * life * (age - 0.5);
        const middle = [home[0] + along[0] * way, home[1] + along[1] * way] as const;
        const [dx, dz] = [x - middle[0], z - middle[1]];
        const u = (dx * along[0] + dz * along[1]) / halfLength;
        const v = (dz * along[0] - dx * along[1]) / halfWidth;
        const window = Math.max(1 - u * u - v * v, 0) ** 2;
        if (window === 0) continue;
        const strength = waveIn(Math.hypot(...wind(...middle))).strength * 4 * age * (1 - age) * (packets.weakest + (1 - packets.weakest) * loud ** packets.rarity) * burstAt(middle, seconds);
        // One wave passes a fixed place in every period, counted from the birth.
        const fromHome = u * halfLength + way + v * halfWidth * (turn - 0.5) * 2 * packets.skew;
        const phase = fromHome / length + drift * life * frequency / 2 - age * life * frequency - start + v * v * packets.bow;
        sum += Math.cos(2 * Math.PI * phase) * window * strength;
      }
    }
  }
  return sum;
}
