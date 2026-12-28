import { expect, test } from '@playwright/test';
import { build } from 'vite';
import type * as Random from '../../src/storm/random';
import { lattice, seed, sequence } from '../helpers/random-values';

/** Builds the module alone into a script that puts its exports into the global `stormRandom`. */
async function bundleRandom(): Promise<string> {
  const result = await build({
    configFile: false,
    logLevel: 'warn',
    build: {
      write: false,
      lib: { entry: 'src/storm/random.ts', formats: ['iife'], name: 'stormRandom' },
    },
  });
  const output = [result].flat().flatMap((bundle) => ('output' in bundle ? bundle.output : []));
  const [chunk] = output;
  if (chunk?.type !== 'chunk' || output.length !== 1) throw new Error('Expected the bundle to be one script');
  return chunk.code;
}

// The built page does not give access to the generator, so it runs on an empty page.
test('gives the same random numbers as in the unit tests', async ({ page }) => {
  await page.addScriptTag({ content: await bundleRandom() });
  const values = await page.evaluate(({ count, points, runSeed }) => {
    const { createRandom, randomAt, streams } = (window as unknown as { stormRandom: typeof Random }).stormRandom;
    const random = createRandom(runSeed, streams.tornado);
    return {
      sequence: Array.from({ length: count }, () => random() * 2 ** 32),
      lattice: points.map((at) => randomAt(runSeed, streams.gusts, ...at) * 2 ** 32),
    };
  }, { count: sequence.length, points: lattice.map(({ at }) => at), runSeed: seed });

  expect(values.sequence).toEqual(sequence);
  expect(values.lattice).toEqual(lattice.map(({ word }) => word));
});
