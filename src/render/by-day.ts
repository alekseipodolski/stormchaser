// Leaves the formulas of an overcast day out of the shaders that are only used on clear days.
//
// The rays of the clouds on a clear day nearly fill the private memory that WGSL allows. A uniform that is 0 would keep the formulas in the shader,
// and a flag of ours would be wrong: three.js makes the nodes inside `If` and `Loop` later, while it builds the shader.

import { Node as BaseNode, type Node, type NodeBuilder } from 'three/webgpu';
import { nodeObject } from 'three/tsl';

class ByDayNode extends BaseNode {
  readonly #clear: Node;
  readonly #any: Node;

  static get type(): string {
    return 'ByDayNode';
  }

  constructor(clear: Node, any: Node) {
    super();
    this.#clear = clear;
    this.#any = any;
  }

  override getNodeType(builder: NodeBuilder): string {
    return this.#clear.getNodeType(builder) ?? 'void';
  }

  override setup(builder: NodeBuilder): Node {
    return (builder.context as { isClearDay?: boolean }).isClearDay ? this.#clear : this.#any;
  }
}

/** `clear` in the shaders made with `onClearDay`, `any` in the others. Neither may make variables, or they stay in both. */
export function byDay<T extends 'float' | 'vec3'>(clear: Node<T>, any: Node<T>): Node<T> {
  return nodeObject(new ByDayNode(clear, any)) as unknown as Node<T>;
}

/** The node of a shader that is only used on clear days. */
export function onClearDay(node: Node<'vec4'>): Node<'vec4'> {
  return node.context({ isClearDay: true }) as unknown as Node<'vec4'>;
}
