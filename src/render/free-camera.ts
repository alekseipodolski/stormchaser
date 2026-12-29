import { Euler, Vector3 } from 'three/webgpu';
import type { Camera, Quaternion } from 'three/webgpu';
import { flight } from '../config/view';

const { exp, max, min } = Math;
const clamp = (value: number, low: number, high: number) => max(low, min(high, value));

const up = new Vector3(0, 1, 0);

/** Direction of flight for the held keys (KeyboardEvent.code): zero or a unit vector in scene axes. The pitch has no part in it. */
export function flightDirection(keys: ReadonlySet<string>, orientation: Quaternion): Vector3 {
  const axis = (positive: string, negative: string) => Number(keys.has(positive)) - Number(keys.has(negative));
  const { y: yaw } = new Euler().setFromQuaternion(orientation, 'YXZ');
  return new Vector3(axis('KeyD', 'KeyA'), axis('KeyE', 'KeyQ'), axis('KeyS', 'KeyW')).applyAxisAngle(up, yaw).normalize();
}

/** W/S and A/D keep the height and follow the heading, E/Q go up and down, Shift is faster, the wheel sets the speed, dragging looks around. */
export class FreeCamera {
  /** m/s */
  speed: number = flight.startSpeed;
  /** Held keys, KeyboardEvent.code. */
  readonly keys = new Set<string>();
  readonly #camera: Camera;

  constructor(camera: Camera) {
    this.#camera = camera;
  }

  /** Starts listening to the keyboard and to the pointer over the canvas. */
  connect(canvas: HTMLElement): void {
    addEventListener('keydown', (event) => {
      // macOS sends no keyup for a key released while Cmd is held, so shortcuts must not leave keys pressed.
      if (event.metaKey || event.ctrlKey || event.altKey) this.keys.clear();
      // A slider uses only the arrows, so the camera still flies right after one was moved.
      else if (!(event.target instanceof Element && event.target.matches('input:not([type=range]), select, textarea'))) {
        this.keys.add(event.code);
      }
    });
    addEventListener('keyup', (event) => this.keys.delete(event.code));
    addEventListener('blur', () => this.keys.clear());

    canvas.style.touchAction = 'none';
    canvas.addEventListener('pointerdown', (event) => canvas.setPointerCapture(event.pointerId));
    canvas.addEventListener('pointermove', (event) => {
      if (canvas.hasPointerCapture(event.pointerId)) this.look(event.movementX, event.movementY);
    });
    canvas.addEventListener('wheel', (event) => {
      event.preventDefault();
      this.speed = clamp(this.speed * exp(-event.deltaY * flight.wheelRate), flight.minSpeed, flight.maxSpeed);
    }, { passive: false });
  }

  /** Turns by a pointer movement in pixels. */
  look(right: number, down: number): void {
    const { quaternion } = this.#camera;
    const angles = new Euler().setFromQuaternion(quaternion, 'YXZ');
    angles.x = clamp(angles.x - down * flight.lookRate, -flight.maxPitch, flight.maxPitch);
    angles.y -= right * flight.lookRate;
    quaternion.setFromEuler(angles);
  }

  /** Moves the camera by the real time since the previous frame, s. */
  update(dt: number): void {
    const boost = this.keys.has('ShiftLeft') || this.keys.has('ShiftRight') ? flight.boost : 1;
    const { position, quaternion } = this.#camera;
    const distance = this.speed * boost * min(dt, flight.maxStep);
    position.addScaledVector(flightDirection(this.keys, quaternion), distance);
    position.y = max(position.y, flight.minHeight);
  }
}
