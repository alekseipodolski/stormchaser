import { Vector2, Vector3 } from 'three/webgpu';
import type { Node } from 'three/webgpu';
import { uniform } from 'three/tsl';

// The world is tens of kilometers wide, and a 32-bit float has steps of 2 to 4 mm there: grass in front of the eyes would
// tremble. So shaders use only the offset from the camera, and get the place in the world from the CPU, which has 64 bits,
// already split into a whole number of cells and the rest.

/** Splits a coordinate into a whole number of steps and the rest as a share of a step, 0..1. */
export function splitCoordinate(value: number, step: number): [index: number, rest: number] {
  const index = Math.floor(value / step);
  return [index, value / step - index];
}

/** Where the camera is on a square grid of the scene axes x and z. */
export interface AnchorCell {
  /** Whole cells from the origin, ivec2. */
  readonly index: Node<'ivec2'>;
  /** The rest in cells, 0..1. */
  readonly rest: Node<'vec2'>;
}

/** The place of the camera in forms that lose nothing in 32 bits. Call `update` before every frame. */
export class Anchor {
  readonly #position = new Vector3();
  readonly #updates: ((x: number, z: number) => void)[] = [];
  readonly #cells = new Map<string, AnchorCell>();
  /** Position of the camera in the world, m. Exact only to millimeters far from the origin: for smooth fields. */
  readonly position = uniform(new Vector3());

  update(position: Vector3): void {
    this.#position.copy(position);
    this.position.value.copy(position);
    for (const update of this.#updates) update(position.x, position.z);
  }

  #onUpdate(update: (x: number, z: number) => void): void {
    this.#updates.push(update);
    update(this.#position.x, this.#position.z);
  }

  /** `origin` is a corner of a cell, x and z, m. */
  cell(size: number, origin: readonly [x: number, z: number] = [0, 0]): AnchorCell {
    const key = [size, ...origin].join();
    const known = this.#cells.get(key);
    if (known) return known;
    const index = uniform(new Vector2(), 'ivec2');
    const rest = uniform(new Vector2());
    this.#onUpdate((x, z) => {
      const [i, restX] = splitCoordinate(x - origin[0], size);
      const [k, restZ] = splitCoordinate(z - origin[1], size);
      index.value.set(i, k);
      rest.value.set(restX, restZ);
    });
    const cell = { index, rest };
    this.#cells.set(key, cell);
    return cell;
  }

  /** Texture coordinate of the camera in a repeating texture, 0..1. The texture is `size` m wide and turned by `turn` rad. */
  repeating(size: number, turn = 0): Node<'vec2'> {
    const rest = uniform(new Vector2());
    const cos = Math.cos(turn);
    const sin = Math.sin(turn);
    this.#onUpdate((x, z) => {
      rest.value.set(splitCoordinate(x * cos - z * sin, size)[1], splitCoordinate(x * sin + z * cos, size)[1]);
    });
    return rest;
  }
}
