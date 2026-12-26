import { describe, expect, it } from 'bun:test';
import { createCloudNoise, noiseChannels, noiseSize, readCloudNoise } from '../src/storm/cloud-noise';

const noise = createCloudNoise(1);

describe('the noise of the cloud', () => {
  it('is the same for the same seed and differs for another one', () => {
    expect(createCloudNoise(1).data).toEqual(noise.data);
    expect(createCloudNoise(2).data).not.toEqual(noise.data);
  });

  it.each(Object.entries(noiseChannels))('has `%s` that use the whole range and are rarely cut off', (_name, channel) => {
    const values = noise.data.filter((_, i) => i % 2 === channel);
    expect(values).toHaveLength(noiseSize ** 3);
    const mean = values.reduce((sum, value) => sum + value, 0) / values.length / 255;
    expect(mean).toBeGreaterThan(0.4);
    expect(mean).toBeLessThan(0.6);
    expect(values.filter((value) => value < 26).length).toBeGreaterThan(0);
    expect(values.filter((value) => value > 229).length).toBeGreaterThan(0);
    expect(values.filter((value) => value === 0 || value === 255).length / values.length).toBeLessThan(0.02);
  });

  it.each(Object.entries(noiseChannels))('repeats `%s` without a seam and stays between -1 and 1', (_name, channel) => {
    let [inside, seam] = [0, 0];
    for (let i = 0; i < 2000; i++) {
      const [y, z] = [i * 7.31 % noiseSize, i * 3.77 % noiseSize];
      const read = (x: number) => readCloudNoise(noise, channel, x, y, z);
      expect(Math.abs(read(i * 0.37))).toBeLessThanOrEqual(1);
      expect(read(-5.5)).toBeCloseTo(read(noiseSize - 5.5), 9);
      seam = Math.max(seam, Math.abs(read(noiseSize) - read(noiseSize - 1)));
      inside = Math.max(inside, Math.abs(read(20) - read(19)));
    }
    // One step across the seam is not larger than one in the middle.
    expect(seam).toBeLessThan(1.5 * inside);
  });
});
