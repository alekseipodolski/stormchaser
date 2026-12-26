import { DataTexture, DataUtils, HalfFloatType, LinearFilter, RGBAFormat } from 'three/webgpu';
import type { Node } from 'three/webgpu';
import { acos, float, int, texture, vec2, vec4 } from 'three/tsl';
import { rainbow as config } from '../config/rainbow';
import { rainbowTable } from './rainbow-model';

// The rainbow is a part of the way in which rain scatters sunlight: a phase function, which depends only on the angle to the point opposite to the
// sun. The rays of the cloud multiply it by the sunlight on the rain that they meet. So the bow is where the sun shines on rain, and what
// is before that rain hides it, with the same smooth edge.

type Vector3Node = Node<'vec3'>;

const degree = Math.PI / 180;

function tableTexture(): DataTexture {
  const { texels } = config;
  const table = rainbowTable();
  const data = new Uint16Array(texels * 4);
  for (let i = 0; i < texels; i++) {
    for (let channel = 0; channel < 3; channel++) data[i * 4 + channel] = DataUtils.toHalfFloat(table[i * 3 + channel] ?? 0);
    data[i * 4 + 3] = DataUtils.toHalfFloat(1);
  }
  const found = new DataTexture(data, texels, 1, RGBAFormat, HalfFloatType);
  found.minFilter = LinearFilter;
  found.magFilter = LinearFilter;
  found.needsUpdate = true;
  return found;
}

/** Returns a function: what the drops add to the phase function of the rain, 1/sr, for a view and the direction to the sun, both unit vectors. */
export function createRainbow(): (direction: Vector3Node, toSun: Vector3Node) => Vector3Node {
  const table = texture(tableTexture());
  return (direction, toSun) => {
    const at = acos(direction.dot(toSun).negate().clamp(-1, 1)).div(degree * config.reach); // from the point opposite to the sun
    return vec4(table.sample(vec2(at, 0.5)).level(int(0))).rgb.mul(float(1).step(at).mul(config.share * config.strength));
  };
}
