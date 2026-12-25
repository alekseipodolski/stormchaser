import { CustomToneMapping } from 'three/webgpu';
import type { Node, WebGPURenderer } from 'three/webgpu';
import { agxToneMapping, Fn, interleavedGradientNoise, mix, screenCoordinate, smoothstep, vec3 } from 'three/tsl';
import { toneMapping as config } from '../config/sky';
import type { MoodNodes } from './mood';

/**
 * AgX by Troy Sobotka, https://github.com/sobotka/AgX, in the version of three.js: very bright colors become white
 * without changing their hue, and dark ones keep their differences. On its own it looks flat on purpose, so contrast and
 * color are added after it, like the "punchy" look of its author. Dithering hides the steps of 8-bit colors in the sky.
 */
const mapWith = (mood: MoodNodes) => (color: Node, exposure: Node) => Fn(() => {
  const { pivot, saturation, between } = config;
  // Everything after AgX works with the values that the screen gets, which are close to a power of 1 / 2.2.
  const base = vec3(agxToneMapping(color, (exposure as Node<'float'>).mul(config.gain)) as Node<'vec3'>).clamp(1e-4, 0.9999).pow(1 / 2.2).toVar();
  // An S: 0 and 1 stay, `pivot` stays, and around it differences grow by the contrast of the mood.
  const curved = base.oneMinus().div(base).mul(pivot / (1 - pivot)).pow(mood.contrast).mul((1 - pivot) / pivot).add(1).reciprocal().toVar();
  const gray = curved.dot(vec3(0.2126, 0.7152, 0.0722)).toVar();
  // Gray gets more color than what has it already: the sky, the grass and the sunset would look synthetic.
  const chroma = curved.x.max(curved.y).max(curved.z).sub(curved.x.min(curved.y).min(curved.z)).div(gray.max(0.05)).toVar();
  const colored = smoothstep(...saturation.from, chroma).toVar();
  const colorful = mix(vec3(gray), curved, mix(mood.pale, saturation.strong, colored));
  const tint = mix(mood.shadows, mood.lights, smoothstep(...between, gray));
  const graded = colorful.mul(mix(tint, 1, colored));
  const noise = interleavedGradientNoise(screenCoordinate.xy).sub(0.5).div(255);
  return graded.add(noise).saturate().pow(2.2);
})();

/** Sets the one tone mapping of the picture. The exposure is `renderer.toneMappingExposure`. */
export function setToneMapping(renderer: WebGPURenderer, mood: MoodNodes): void {
  renderer.library.addToneMapping(mapWith(mood) as unknown as Parameters<typeof renderer.library.addToneMapping>[0], CustomToneMapping);
  renderer.toneMapping = CustomToneMapping;
}
