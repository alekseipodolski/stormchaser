import { rainbow as config } from '../config/rainbow';

// How much light a raindrop sends into each direction near the point opposite to the sun: the rays of R. Descartes with the laws of
// Snell and Fresnel, for a round drop. Without waves: there are no supernumerary bows. It runs without three.js, for the tests.

const degree = Math.PI / 180;

/**
 * Refractive index of water at 20 °C: IAPWS (1997), Release on the Refractive Index of Ordinary Water Substance,
 * http://www.iapws.org/relguide/rindex.pdf (cited from memory). It gives
 * 1.3333 at 589.3 nm, where handbooks have 1.3330; that moves the bow by 0.05°.
 */
export function waterIndex(nanometers: number): number {
  const [density, temperature, wave] = [0.9982, 293.15 / 273.15, nanometers / 589];
  const square = wave * wave;
  const sum = 0.244257733 + 0.00974634476 * density - 0.00373234996 * temperature + 0.000268678472 * square * temperature
    + 0.0015892057 / square + 0.00245934259 / (square - 0.229202 ** 2) + 0.90070492 / (square - 5.432937 ** 2)
    - 0.0166626219 * density * density;
  const share = sum * density;
  return Math.sqrt((1 + 2 * share) / (1 - share));
}

/**
 * The color matching functions of CIE 1931: C. Wyman, P.-P. Sloan, P. Shirley (2013), Simple Analytic Approximations to the CIE XYZ
 * Color Matching Functions, JCGT 2 (2), 1-11, https://jcgt.org/published/0002/02/01/ (cited from memory).
 */
function matching(nanometers: number): [number, number, number] {
  const lobe = (height: number, middle: number, below: number, above: number) =>
    height * Math.exp(-0.5 * ((nanometers - middle) / (nanometers < middle ? below : above)) ** 2);
  return [
    lobe(1.056, 599.8, 37.9, 31) + lobe(0.362, 442, 16, 26.7) + lobe(-0.065, 501.1, 20.4, 26.2),
    lobe(0.821, 568.8, 46.9, 40.5) + lobe(0.286, 530.9, 16.3, 31.1),
    lobe(1.217, 437, 11.8, 36) + lobe(0.681, 459, 26, 13.8),
  ];
}

/** Linear sRGB from XYZ, IEC 61966-2-1. */
const toRgb = [[3.2406, -1.5372, -0.4986], [-0.9689, 1.8758, 0.0415], [0.0557, -0.204, 1.057]] as const;

/** Light of one wavelength for every direction, 1/sr: the share of what falls on the drop. One value for each texel, `reflections` inside. */
export function dropLight(index: number, reflections: readonly number[]): Float64Array {
  const { reach, texels, rays } = config;
  const found = new Float64Array(texels);
  for (let ray = 0; ray < rays; ray++) {
    const offCenter = Math.sqrt((ray + 0.5) / rays); // each stands for the same area
    const outside = Math.asin(offCenter);
    const inside = Math.asin(offCenter / index);
    const across = ((Math.cos(outside) - index * Math.cos(inside)) / (Math.cos(outside) + index * Math.cos(inside))) ** 2;
    const along = ((index * Math.cos(outside) - Math.cos(inside)) / (index * Math.cos(outside) + Math.cos(inside))) ** 2;
    for (const count of reflections) {
      const turned = 2 * (outside - inside) + count * (Math.PI - 2 * inside);
      const angle = Math.acos(Math.min(Math.max(-Math.cos(turned), -1), 1)) / degree; // from the point opposite to the sun
      const texel = Math.floor(angle / reach * texels);
      if (texel >= texels) continue;
      const left = ((1 - across) ** 2 * across ** count + (1 - along) ** 2 * along ** count) / 2;
      found[texel] = (found[texel] ?? 0) + left / rays;
    }
  }
  const width = reach / texels * degree;
  return found.map((value, i) => value / (2 * Math.PI * Math.sin((i + 0.5) * width) * width));
}

/** Blurs the light by the disk of the sun and by `blur`. */
function blurred(values: Float64Array): Float64Array {
  const step = config.reach / config.texels;
  const radius = config.sun / 2;
  const reach = Math.ceil((radius + 3 * config.blur) / step);
  const weights = Array.from({ length: 2 * reach + 1 }, (_, i) => {
    let sum = 0;
    for (let part = 0; part < 9; part++) {
      const across = (part - 4) / 4.5; // of the sun
      sum += Math.sqrt(1 - across * across) * Math.exp(-0.5 * (((i - reach) * step - across * radius) / config.blur) ** 2);
    }
    return sum;
  });
  const total = weights.reduce((sum, weight) => sum + weight, 0);
  return values.map((_, i) => weights.reduce((sum, weight, j) => sum + weight * (values[Math.min(Math.abs(i + j - reach), values.length - 1)] ?? 0), 0) / total);
}

/**
 * The light of the primary and the secondary bow for white sunlight, 1/sr, in linear red, green and blue: texel `i` belongs to
 * (i + 0.5) / texels * reach degrees from the point opposite to the sun. A thing that scatters all colors alike would have three equal values.
 */
export function rainbowTable(): Float32Array {
  const { wavelengths: { from, to, step }, texels } = config;
  const table = new Float32Array(texels * 3);
  const white = [0, 0, 0];
  for (let wave = from; wave <= to; wave += step) {
    const light = blurred(dropLight(waterIndex(wave), [1, 2]));
    const xyz = matching(wave);
    for (const [channel, row] of toRgb.entries()) {
      const weight = row[0] * xyz[0] + row[1] * xyz[1] + row[2] * xyz[2];
      white[channel] = (white[channel] ?? 0) + weight;
      for (let i = 0; i < texels; i++) table[i * 3 + channel] = (table[i * 3 + channel] ?? 0) + weight * (light[i] ?? 0);
    }
  }
  return table.map((value, i) => Math.max(value / (white[i % 3] ?? 1), 0));
}
