import type { Camera, ColorSpace, Material, Node, Object3D, RenderTarget, ToneMapping, WebGPURenderer } from 'three/webgpu';

/** One call of `renderer.render` with everything that decides which shaders it needs. */
interface Drawing {
  readonly object: Object3D;
  readonly camera: Camera;
  readonly target: RenderTarget | null;
  readonly toneMapping: ToneMapping;
  readonly outputColorSpace: ColorSpace;
  /** A quad lends its material another one only while it is drawn. */
  readonly vertexNode: Node | null;
  /** Hidden parts of the scene that were shown for this call. */
  readonly shown: readonly Object3D[];
}

const materialOf = (object: Object3D) => (object as Object3D & { material?: Material & { vertexNode?: Node | null } }).material;

/** Calls `draw` and notes what it would draw. Nothing reaches the graphics card, but whatever `draw` remembers counts as drawn for it. */
export function recordDrawings(renderer: WebGPURenderer, draw: () => void): Drawing[] {
  const drawings: Drawing[] = [];
  renderer.render = (object, camera) => {
    const shown: Object3D[] = [];
    object.traverse((part) => { if (part.visible) shown.push(part); });
    drawings.push({
      object, camera, shown, target: renderer.getRenderTarget(), toneMapping: renderer.toneMapping,
      outputColorSpace: renderer.outputColorSpace as ColorSpace, vertexNode: materialOf(object)?.vertexNode ?? null,
    });
  };
  try {
    draw();
  } finally {
    Reflect.deleteProperty(renderer, 'render'); // the one of the class again
  }
  return drawings;
}

/**
 * Builds the shaders of these drawings in the background, many at the same time, while the page goes on. Without this the browser builds each
 * one when it is drawn for the first time, one after the other, and shows no picture of the page until all are there.
 */
export async function buildShaders(renderer: WebGPURenderer, drawings: readonly Drawing[], onBuilt?: (built: number, all: number) => void): Promise<void> {
  const waiting: Promise<void>[] = [];
  let built = 0;
  let rested = performance.now();
  for (const drawing of drawings) {
    waiting.push(build(renderer, drawing).then(() => onBuilt?.(++built, drawings.length)));
    if (performance.now() - rested < 8) continue;
    await nextFrame();
    rested = performance.now();
  }
  await Promise.all(waiting);
}

/** three.js reads the state of the renderer and of a quad before its first pause, so it can be put back at once. */
function build(renderer: WebGPURenderer, { object, camera, target, toneMapping, outputColorSpace, vertexNode, shown }: Drawing): Promise<void> {
  const { toneMapping: oldToneMapping, outputColorSpace: oldColorSpace, depth, stencil } = renderer;
  const before = { toneMapping: oldToneMapping, outputColorSpace: oldColorSpace, depth, stencil };
  const oldTarget = renderer.getRenderTarget();
  const material = materialOf(object);
  const oldVertexNode = material?.vertexNode;
  const visible = new Map<Object3D, boolean>();
  object.traverse((part) => { visible.set(part, part.visible); part.visible = false; });
  for (const part of shown) part.visible = true;
  renderer.setRenderTarget(target);
  // `compileAsync` of three.js 0.188 takes the depth buffer of the canvas also for a target, `render` takes that of the target.
  Object.assign(renderer, { toneMapping, outputColorSpace, depth: target?.depthBuffer ?? depth, stencil: target?.stencilBuffer ?? stencil });
  if (material && vertexNode) material.vertexNode = vertexNode;
  try {
    return renderer.compileAsync(object, camera);
  } finally {
    if (material && vertexNode) material.vertexNode = oldVertexNode ?? null;
    Object.assign(renderer, before);
    renderer.setRenderTarget(oldTarget);
    for (const [part, isVisible] of visible) part.visible = isVisible;
  }
}

const nextFrame = () => new Promise<void>((resolve) => {
  if (document.hidden) setTimeout(resolve);
  else requestAnimationFrame(() => setTimeout(resolve));
  setTimeout(resolve, 100); // no frames come once the page is hidden
});
