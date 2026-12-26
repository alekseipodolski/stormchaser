import type { WebGPURenderer } from 'three/webgpu';
import { describe, expect, it, mock } from 'bun:test';
import { FrameTimer } from '../src/render/timing';
import type { FrameTiming } from '../src/render/timing';

/** Stands in for the parts of the renderer that GPUTimer uses. The GPU time of the n-th pass is `results[n]`. */
function fakeRenderer(results: (number | null)[], { webgpu = true, supported = true } = {}) {
  let pass = 0;
  const backend = {
    ...(webgpu ? { isWebGPUBackend: true } : {}),
    beginTimer: mock(() => results[pass++]),
    endTimer: async (delta: number | null) => delta === null ? null : { start: null, end: null, delta },
  };
  return { backend, renderer: { backend, hasFeature: () => supported } as unknown as WebGPURenderer };
}

/** Draws a frame with the given passes and waits for its timing. */
async function measure(timer: FrameTimer, passes: string[]): Promise<FrameTiming> {
  const { promise, resolve } = Promise.withResolvers<FrameTiming>();
  const stop = timer.listen(resolve);
  timer.frame(1000, 16, () => passes.forEach((name) => timer.pass(name, () => {})));
  const timing = await promise;
  stop();
  return timing;
}

describe('frame timer', () => {
  it('reports the passes by name in drawing order', async () => {
    const timing = await measure(new FrameTimer(fakeRenderer([5, 2]).renderer), ['cloud', 'tornado']);
    expect(timing).toMatchObject({ frame: 0, time: 1000, interval: 16 });
    expect(timing.passes).toMatchObject([{ name: 'cloud', gpu: 5 }, { name: 'tornado', gpu: 2 }]);
  });

  it('names the method', () => {
    expect(new FrameTimer(fakeRenderer([]).renderer).gpuMethod).toBe('timestamp-query');
    expect(new FrameTimer(fakeRenderer([], { webgpu: false }).renderer).gpuMethod)
      .toBe('EXT_disjoint_timer_query_webgl2');
    expect(new FrameTimer(fakeRenderer([], { supported: false }).renderer).gpuMethod).toBeNull();
  });

  it('has no GPU time when the browser gives none or a senseless one', async () => {
    const { passes } = await measure(new FrameTimer(fakeRenderer([null, -3, 0]).renderer), ['a', 'b', 'c']);
    expect(passes.map(({ gpu }) => gpu)).toEqual([null, null, 0]);
    expect(passes.every(({ cpu }) => cpu >= 0)).toBe(true);
  });

  it('does not measure while nobody listens, but still draws', () => {
    const { renderer, backend } = fakeRenderer([1]);
    const timer = new FrameTimer(renderer);
    const draw = mock();
    timer.frame(0, null, () => timer.pass('scene', draw));
    expect(draw).toHaveBeenCalledOnce();
    expect(backend.beginTimer).not.toHaveBeenCalled();
  });

  it('measures the next frame after a pass has failed', async () => {
    const timer = new FrameTimer(fakeRenderer([1, 2]).renderer);
    const stop = timer.listen(() => {});
    expect(() => timer.frame(0, null, () => timer.pass('scene', () => { throw new Error('failed'); }))).toThrow('failed');
    stop();
    expect((await measure(timer, ['scene'])).passes).toMatchObject([{ gpu: 2 }]);
  });
});
