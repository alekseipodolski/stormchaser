import { BufferGeometry, Float32BufferAttribute } from 'three/webgpu';

/** Two triangles from 0 to 1 across and down, for a `vertexNode` that puts them on a part of a picture. A `QuadMesh` always covers all of it. */
export function cornerGeometry(): BufferGeometry {
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new Float32BufferAttribute([0, 0, 0, 0, 1, 0, 1, 1, 0, 0, 0, 0, 1, 1, 0, 1, 0, 0], 3));
  return geometry;
}
