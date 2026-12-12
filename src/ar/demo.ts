/**
 * Desktop demo pose — drives the phone position/orientation with keyboard + drag.
 *
 * Used only on desktops/environments with no real sensors, so the AR world stays
 * explorable. It never fabricates device (BLE) data — it only moves the camera.
 */

export const DEG2RAD = Math.PI / 180;

export interface DemoPoseState {
  x: number;
  z: number;
  heading: number;   // compass degrees
  pitch: number;     // radians
  roll: number;      // radians
  moving: boolean;
}

export class DemoPose {
  private keys = new Set<string>();
  private dragging = false;
  private lastX = 0;
  private lastY = 0;
  private pitch = -0.22;
  private roll = 0;
  private heading = 0;
  x = 0;
  z = 0;
  moving = false;

  readonly speed = 2.8;          // m/s
  private readonly speedFast = 5.2;

  private readonly target: HTMLElement;

  constructor(target: HTMLElement) {
    this.target = target;

    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('keyup', this.onKeyUp);
    target.addEventListener('pointerdown', this.onPointerDown);
    window.addEventListener('pointermove', this.onPointerMove);
    window.addEventListener('pointerup', this.onPointerUp);
    window.addEventListener('pointercancel', this.onPointerUp);
  }

  private onKeyDown = (e: KeyboardEvent) => {
    if (e.target && ['INPUT', 'TEXTAREA', 'SELECT'].includes((e.target as HTMLElement).tagName.toUpperCase())) return;
    this.keys.add(e.code);
    if (['ArrowUp', 'ArrowDown', 'Space'].includes(e.code)) e.preventDefault();
  };

  private onKeyUp = (e: KeyboardEvent) => { this.keys.delete(e.code); };

  private onPointerDown = (e: PointerEvent) => {
    // only look-drag on the world canvas, not on UI elements
    const el = e.target as HTMLElement;
    if (el.closest('[data-ui]')) return;
    this.dragging = true;
    this.lastX = e.clientX;
    this.lastY = e.clientY;
    e.preventDefault();
  };

  private onPointerMove = (e: PointerEvent) => {
    if (!this.dragging) return;
    const dx = e.clientX - this.lastX;
    const dy = e.clientY - this.lastY;
    this.lastX = e.clientX;
    this.lastY = e.clientY;
    this.heading = (this.heading - dx * 0.35 + 360) % 360;
    this.pitch = clamp(this.pitch - dy * 0.0032, -1.25, 1.25);
  };

  private onPointerUp = () => { this.dragging = false; };

  getState(): DemoPoseState {
    return { x: this.x, z: this.z, heading: this.heading, pitch: this.pitch, roll: this.roll, moving: this.moving };
  }

  update(dtSec: number): void {
    const d = this.keys.has('ShiftLeft') || this.keys.has('ShiftRight') ? this.speedFast : this.speed;

    let fwd = 0;
    let strafe = 0;
    if (this.keys.has('KeyW') || this.keys.has('ArrowUp')) fwd += 1;
    if (this.keys.has('KeyS') || this.keys.has('ArrowDown')) fwd -= 1;
    if (this.keys.has('KeyA') || this.keys.has('ArrowLeft')) strafe -= 1;
    if (this.keys.has('KeyD') || this.keys.has('ArrowRight')) strafe += 1;
    if (this.keys.has('KeyQ')) this.heading = (this.heading - 95 * dtSec + 360) % 360;
    if (this.keys.has('KeyE')) this.heading = (this.heading + 95 * dtSec) % 360;
    if (this.keys.has('KeyX')) this.roll = clamp(this.roll + 1.2 * dtSec, -0.6, 0.6);
    if (this.keys.has('KeyC')) this.roll = clamp(this.roll - 1.2 * dtSec, -0.6, 0.6);

    this.moving = fwd !== 0 || strafe !== 0;

    const h = this.heading * DEG2RAD;
    const sin = Math.sin(h), cos = Math.cos(h);
    const fx = sin, fz = -cos;                  // forward in world (x, z)
    const rx = cos, rz = sin;                   // right vector (world)
    if (this.moving) {
      this.x += (fwd * fx + strafe * rx) * d * dtSec;
      this.z += (fwd * fz + strafe * rz) * d * dtSec;
    }
  }

  dispose(): void {
    window.removeEventListener('keydown', this.onKeyDown);
    window.removeEventListener('keyup', this.onKeyUp);
    this.target.removeEventListener('pointerdown', this.onPointerDown);
    window.removeEventListener('pointermove', this.onPointerMove);
    window.removeEventListener('pointerup', this.onPointerUp);
    window.removeEventListener('pointercancel', this.onPointerUp);
  }

  reset(): void {
    this.x = 0; this.z = 0;
    this.heading = 0;
    this.pitch = -0.22;
    this.roll = 0;
  }
}

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}
