import type { Input } from './input.ts';
import { viewportSize } from './mobile.ts';

const RADIUS = 36;
const SPRINT = 0.82;
/** One tap at a run is a whole slide, however short the tap. */
const SLIDE_MS = 720;

class Contact {
  id = -1;
  x = 0;
  y = 0;
  gain = 1;

  start(e: PointerEvent, x: number, y: number, gain = 1): void {
    this.id = e.pointerId;
    this.x = x;
    this.y = y;
    this.gain = gain;
  }
}

/** Independent captures allow walking, camera drag and aimed fire together. */
export class TouchControls {
  private readonly root = document.getElementById('touch')!;
  private readonly stick = document.getElementById('stick')!;
  private readonly rest = document.getElementById('stick-rest')!;
  private readonly knob = document.getElementById('stick-knob')!;
  private readonly move = new Contact();
  private readonly look = new Contact();
  private readonly fire = new Contact();
  private readonly leftFire = new Contact();
  private jump = -1;
  private sliding = 0;
  private readonly input: Input;
  private visible = false;

  constructor(input: Input, signal: AbortSignal) {
    this.input = input;
    this.root.addEventListener('pointerdown', this.down, { signal });
    this.root.addEventListener('pointermove', this.drag, { signal });
    this.root.addEventListener('pointerup', this.up, { signal });
    this.root.addEventListener('pointercancel', this.up, { signal });
    this.root.addEventListener('lostpointercapture', this.up, { signal });

    // Safari can still start a page gesture between two independent controls.
    // Let pointer events run; cancel only the browser's pinch and double tap.
    const block = (event: Event) => {
      if (this.visible && event.cancelable) event.preventDefault();
    };
    const options = { signal, passive: false, capture: true };
    for (const type of ['gesturestart', 'gesturechange', 'gestureend']) {
      document.addEventListener(type, block, options);
    }
    const multi = (event: TouchEvent) => { if (event.touches.length > 1) block(event); };
    this.root.addEventListener('touchstart', multi, options);
    this.root.addEventListener('touchmove', multi, options);
    this.root.addEventListener('touchend', block, options);
  }

  setVisible(visible: boolean): void {
    if (this.visible === visible) return;
    this.visible = visible;
    this.root.classList.toggle('hidden', !visible);
    if (visible) return;
    this.move.id = this.look.id = this.fire.id = this.leftFire.id = this.jump = -1;
    this.stop();
    window.clearTimeout(this.sliding);
    this.input.reset();
    document.getElementById('btn-ads')?.classList.remove('on');
    document.getElementById('btn-crouch')?.classList.remove('on');
  }

  private down = (e: PointerEvent): void => {
    if (!this.visible) return;
    const button = (e.target as Element).closest('button');
    e.preventDefault();
    if (this.root.hasPointerCapture(e.pointerId) || e.isTrusted) this.root.setPointerCapture(e.pointerId);
    const input = this.input;
    const view = viewportSize();
    const x = (e.clientX - view.x) * view.scale, y = (e.clientY - view.y) * view.scale;
    switch (button?.id) {
      case 'btn-fire':
      case 'btn-fire-left':
        (button.id === 'btn-fire' ? this.fire : this.leftFire).start(e, x, y);
        input.manualFire = input.firePressed = input.fireDown = true;
        return;
      case 'btn-ads':
        button.classList.toggle('on', input.adsDown = !input.adsDown);
        return;
      case 'btn-jump':
        this.jump = e.pointerId;
        input.touchJump = input.jumpPressed = true;
        this.crouch(false); // out of a slide and straight into the hop
        return;
      case 'btn-reload': input.reloadPressed = true; return;
      case 'btn-crouch':
        window.clearTimeout(this.sliding);
        if (Math.hypot(input.touchMoveX, input.touchMoveZ) > 0.9) {
          this.crouch(false);
          this.crouch(true);
          this.sliding = window.setTimeout(() => this.crouch(false), SLIDE_MS);
        } else this.crouch(!input.touchCrouch);
        return;
      case 'slot-1': input.weaponSlot = 1; return;
      case 'slot-2': input.weaponSlot = 2; return;
      case 'slot-3': input.weaponSlot = 3; return;
    }
    if (button) return;
    if (x < view.w * 0.45) {
      if (this.move.id !== -1) return;
      this.move.start(e, x, y);
      this.stick.style.left = `${x}px`;
      this.stick.style.top = `${y}px`;
      this.knob.style.transform = 'translate(-50%, -50%)';
      this.stick.classList.add('show');
      this.rest.classList.add('hidden');
    } else if (this.look.id === -1) {
      // Upper field sweeps quickly; a low thumb gives a precision drag.
      this.look.start(e, x, y, y < view.h * 0.52 ? 1.25 : 0.85);
    }
  };

  private drag = (e: PointerEvent): void => {
    const id = e.pointerId, view = viewportSize();
    const x = (e.clientX - view.x) * view.scale, y = (e.clientY - view.y) * view.scale;
    if (id === this.move.id) {
      const dx = x - this.move.x, dy = y - this.move.y;
      const len = Math.hypot(dx, dy);
      const visual = Math.min(1, RADIUS / (len || 1));
      const sprint = len >= RADIUS * SPRINT;
      const speed = len < 2 ? 0 : sprint ? 1 : 0.16 + 0.57 * len / (RADIUS * SPRINT);
      const gain = speed / (len || 1);
      this.input.setTouchMove(dx * gain, -dy * gain, !sprint);
      this.knob.style.transform = `translate(calc(-50% + ${dx * visual}px),calc(-50% + ${dy * visual}px))`;
      this.stick.classList.toggle('sprint', sprint);
      return;
    }
    const finger = id === this.look.id ? this.look : id === this.fire.id ? this.fire :
      id === this.leftFire.id ? this.leftFire : null;
    if (!finger) return;
    const gain = finger.gain * (this.input.adsDown ? 0.62 : 1);
    this.input.addLook((x - finger.x) * gain, (y - finger.y) * gain);
    finger.x = x;
    finger.y = y;
  };

  private up = (e: PointerEvent): void => {
    const id = e.pointerId;
    if (id === this.move.id) this.stop();
    if (id === this.look.id) this.look.id = -1;
    if (id === this.jump) { this.jump = -1; this.input.touchJump = false; }
    if (id === this.fire.id || id === this.leftFire.id) {
      if (id === this.fire.id) this.fire.id = -1;
      if (id === this.leftFire.id) this.leftFire.id = -1;
      this.input.manualFire = this.input.fireDown = this.fire.id !== -1 || this.leftFire.id !== -1;
    }
  };

  private crouch(on: boolean): void {
    this.input.touchCrouch = on;
    document.getElementById('btn-crouch')!.classList.toggle('on', on);
  }

  private stop(): void {
    this.move.id = -1;
    this.stick.classList.remove('show', 'sprint');
    this.rest.classList.remove('hidden');
    this.input.setTouchMove(0, 0, false);
  }
}
