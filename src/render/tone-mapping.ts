import { CustomToneMapping } from 'three/webgpu';
import type { Node, WebGPURenderer } from 'three/webgpu';
import { agxToneMapping, Fn, interleavedGradientNoise, mix, screenCoordinate, vec3 } from 'three/tsl';
import { toneMapping as config } from '../config/sky';

/**
 * AgX by Troy Sobotka, https://github.com/sobotka/AgX, in the version of three.js: very bright colors become white
 * without changing their hue, and dark ones keep their differences. On its own it looks flat on purpose, so contrast and
 * color are added after it, like the "punchy" look of its author. Dithering hides the steps of 8-bit colors in the sky.
 */
const map = (color: Node, exposure: Node) => Fn(() => {
  const base = vec3(agxToneMapping(color, exposure) as Node<'vec3'>).toVar();
  const contrasty = base.max(0).pow(config.contrast);
  const gray = contrasty.dot(vec3(0.2126, 0.7152, 0.0722));
  const colorful = mix(vec3(gray), contrasty, config.saturation).saturate();
  // The noise goes to the values that the screen gets, which are close to a power of 1 / 2.2.
  const noise = interleavedGradientNoise(screenCoordinate.xy).sub(0.5).div(255);
  return colorful.pow(1 / 2.2).add(noise).saturate().pow(2.2);
})();

/** Sets the one tone mapping of the picture. The exposure is `renderer.toneMappingExposure`. */
export function setToneMapping(renderer: WebGPURenderer): void {
  renderer.library.addToneMapping(map as unknown as Parameters<typeof renderer.library.addToneMapping>[0], CustomToneMapping);
  renderer.toneMapping = CustomToneMapping;
}
