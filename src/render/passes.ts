import { HalfFloatType, RenderPipeline, RenderTarget, Vector2 } from 'three/webgpu';
import type { Object3D, PerspectiveCamera, Scene, WebGPURenderer } from 'three/webgpu';
import { texture } from 'three/tsl';
import { Footage } from './footage';
import type { Sky } from './sky';
import type { FrameTimer } from './timing';

/** A part of the scene that is timed on its own while somebody measures. */
export interface ScenePass {
  /** The name in the frame budget, src/config/benchmark.ts. */
  readonly name: string;
  /** Has to be in the scene. */
  readonly object: Object3D;
  /** Draws what the object needs into textures. */
  readonly prepare?: (renderer: WebGPURenderer) => void;
}

/**
 * Draws the scene. GPUs can only be timed between render passes, and every additional pass makes them store and load the
 * whole picture with all its samples. So the parts are drawn in passes of their own only while the timer has listeners.
 * Otherwise everything goes into one pass, and the picture is the same.
 */
export class SceneDrawer {
  readonly #renderer: WebGPURenderer;
  readonly #scene: Scene;
  readonly #passes: readonly ScenePass[];
  readonly #target: RenderTarget;
  readonly #output: RenderPipeline;
  /** Films the finished picture while it is on. */
  readonly footage: Footage;
  readonly #size = new Vector2();

  /** The passes are drawn in this order after the rest of the scene. What covers the most comes first. */
  constructor(renderer: WebGPURenderer, scene: Scene, sky: Sky, passes: readonly ScenePass[]) {
    this.#renderer = renderer;
    this.#scene = scene;
    this.#passes = passes;
    for (const [i, { object }] of passes.entries()) object.traverse((part) => { part.renderOrder = i - passes.length; });
    // The same as the target that three.js uses by itself when it draws to the canvas.
    this.#target = new RenderTarget(1, 1, { type: HalfFloatType, samples: renderer.samples });
    this.#output = new RenderPipeline(renderer, texture(this.#target.texture));
    this.footage = new Footage(renderer, sky, this.#target.texture);
  }

  draw(camera: PerspectiveCamera, timer: FrameTimer): void {
    if (timer.active) this.#drawSeparately(camera, timer);
    else {
      for (const { prepare } of this.#passes) prepare?.(this.#renderer);
      if (this.footage.isOn) {
        this.#intoTarget(() => this.#renderer.render(this.#scene, camera));
        this.footage.render(camera);
      } else timer.pass('scene', () => this.#renderer.render(this.#scene, camera));
    }
  }

  /** Draws the whole scene once without showing it, so that the shaders are there. */
  drawUnseen(camera: PerspectiveCamera): void {
    if (this.footage.isOn) this.#intoTarget(() => this.#renderer.render(this.#scene, camera));
    else this.#renderer.render(this.#scene, camera);
  }

  #intoTarget(draw: () => void): void {
    const { x, y } = this.#renderer.getDrawingBufferSize(this.#size);
    this.#target.setSize(x, y);
    this.#renderer.setRenderTarget(this.#target);
    try {
      draw();
    } finally {
      this.#renderer.setRenderTarget(null);
    }
  }

  #drawSeparately(camera: PerspectiveCamera, timer: FrameTimer): void {
    const renderer = this.#renderer;
    const visible = this.#passes.map(({ object }) => object.visible);
    this.#intoTarget(() => {
      try {
        for (const { object } of this.#passes) object.visible = false;
        timer.pass('scene', () => renderer.render(this.#scene, camera)); // also clears the picture
        renderer.autoClear = false;
        for (const [i, { name, object, prepare }] of this.#passes.entries()) {
          object.visible = visible[i] ?? true;
          timer.pass(name, () => {
            prepare?.(renderer);
            renderer.render(object, camera);
          });
        }
      } finally {
        for (const [i, { object }] of this.#passes.entries()) object.visible = visible[i] ?? true;
        renderer.autoClear = true;
      }
    });
    timer.pass('post-processing', () => { if (this.footage.isOn) this.footage.render(camera); else this.#output.render(); });
  }
}
