import type { Node } from 'three/webgpu';
import { Fn, ivec2, mix, uint, uvec3, vec3 } from 'three/tsl';

const fold = (word: Node<'uint'>) => word.bitXor(word.shiftRight(uint(16)));

/**
 * Three random numbers in 0..1 for a cell of a lattice. The whole numbers have no rounding errors, so a cell has the same
 * numbers however far from the origin it is. Method: pcg3d from M. Jarzynski, M. Olano, "Hash Functions for GPU Rendering",
 * JCGT 9(3), 2020, https://jcgt.org/published/0009/03/02/.
 */
export const cellRandom = Fn(([cell, salt]: [Node<'ivec2'>, Node<'uint'>]) => {
  const v = uvec3(uint(cell.x), uint(cell.y), salt).toVar();
  const mixUp = () => {
    v.x.addAssign(v.y.mul(v.z));
    v.y.addAssign(v.z.mul(v.x));
    v.z.addAssign(v.x.mul(v.y));
  };
  v.assign(v.mul(uint(1664525)).add(uint(1013904223)));
  mixUp();
  v.assign(uvec3(fold(v.x), fold(v.y), fold(v.z)));
  mixUp();
  // The highest 24 bits, because a float has no more and a larger number could be rounded up to 1.
  return vec3(uvec3(v.x.shiftRight(uint(8)), v.y.shiftRight(uint(8)), v.z.shiftRight(uint(8)))).div(2 ** 24);
}, { cell: 'ivec2', salt: 'uint', return: 'vec3' });

/** Three independent smooth noises, -1..1, with random values at whole coordinates. `cell` is the whole part, `rest` 0..1. */
export const smoothNoise = Fn(([cell, rest, salt]: [Node<'ivec2'>, Node<'vec2'>, Node<'uint'>]) => {
  const t = rest.mul(rest).mul(rest.mul(-2).add(3)).toVar();
  const at = (x: number, y: number) => cellRandom(cell.add(ivec2(x, y)), salt);
  return mix(mix(at(0, 0), at(1, 0), t.x), mix(at(0, 1), at(1, 1), t.x), t.y).mul(2).sub(1);
}, { cell: 'ivec2', rest: 'vec2', salt: 'uint', return: 'vec3' });
