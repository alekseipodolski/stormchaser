import { WebGPURenderer } from 'three/webgpu';

export type Backend = 'webgpu' | 'webgl';

/** Neither WebGPU nor WebGL 2 could be started. */
export class NoBackendError extends Error {}

/** `?renderer=webgl` forces WebGL 2. Otherwise three.js tries WebGPU and falls back to WebGL 2. */
export function isWebGLForced(search: string): boolean {
  return new URLSearchParams(search).get('renderer') === 'webgl';
}

/** Returns a started renderer and the backend it really runs on, which may differ from the requested one. */
export async function createRenderer(forceWebGL: boolean): Promise<{ renderer: WebGPURenderer; backend: Backend }> {
  const renderer = new WebGPURenderer({
    forceWebGL,
    antialias: true,
    // A regular depth buffer cannot tell surfaces apart kilometers away when `near` is 0.1 m.
    // In WebGL 2 this needs EXT_clip_control; without it three.js warns and uses the regular buffer.
    reversedDepthBuffer: true,
  });
  try {
    await renderer.init();
  } catch (cause) {
    throw new NoBackendError('Neither WebGPU nor WebGL 2 is available', { cause });
  }
  return { renderer, backend: 'isWebGPUBackend' in renderer.backend ? 'webgpu' : 'webgl' };
}
