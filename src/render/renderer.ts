import { WebGPURenderer } from 'three/webgpu';

export type Backend = 'webgpu' | 'webgl';

/** Neither WebGPU nor WebGL 2 could be started. The message is for the player. */
export class NoBackendError extends Error {}

/**
 * What can go wrong on the GPU after the start: `lost` means that nothing more will be drawn, `error` that
 * one command failed and the picture may be incomplete. three.js reports `error` only on WebGPU.
 */
export type GpuProblem = 'lost' | 'error';

/** `?renderer=webgl` forces WebGL 2. Otherwise three.js tries WebGPU and falls back to WebGL 2. */
export function isWebGLForced(search: string): boolean {
  return new URLSearchParams(search).get('renderer') === 'webgl';
}

/** Returns a started renderer and the backend it really runs on, which may differ from the requested one. */
export async function createRenderer(
  forceWebGL: boolean,
  onProblem: (problem: GpuProblem) => void,
): Promise<{ renderer: WebGPURenderer; backend: Backend }> {
  const renderer = new WebGPURenderer({
    forceWebGL,
    antialias: true,
    // A regular depth buffer cannot tell surfaces apart kilometers away when `near` is 0.1 m.
    // In WebGL 2 this needs EXT_clip_control; without it three.js warns and uses the regular buffer.
    reversedDepthBuffer: true,
  });
  // The default handlers log the details, and the one for a lost device also stops the renderer.
  const { onDeviceLost, onError } = renderer;
  renderer.onDeviceLost = (info) => {
    onDeviceLost.call(renderer, info);
    onProblem('lost');
  };
  renderer.onError = (message) => {
    onError.call(renderer, message);
    onProblem('error');
  };
  try {
    await renderer.init();
  } catch (cause) {
    throw new NoBackendError('Stormchaser needs WebGPU or WebGL 2, and this browser could not start either. '
      + 'Update the browser or turn on hardware acceleration in its settings.', { cause });
  }
  return { renderer, backend: 'isWebGPUBackend' in renderer.backend ? 'webgpu' : 'webgl' };
}
