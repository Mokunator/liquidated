import type { Input } from './input.ts';

const STICK_RADIUS = 36;
const DEADZONE = 0.1;
const SPRINT_AT = 0.2;
const LEFT_ZONE = 0.45;
const SPRINT_LOCK_PULL = 55;

export class TouchControls {
  private root: HTMLElement;
  private stick: HTMLElement;
  private knob: HTMLElement;
  private sprintLockEl: HTMLElement | null;
  private lookId: number | null = null;
  private stickId: number | null = null;
  private fireIds = new Set<number>();
  private stickOx = 0;
  private stickOy = 0;
  private lookX = 0;
  private lookY = 0;
  private firePos = new Map<number, { x: number; y: number }>();
  visible = false;
  sprintLocked = false;

  private input: Input;
  private onFirstTouch: () => void;

  constructor(input: Input, onFirstTouch: () => void) {
    this.input = input;
    this.onFirstTouch = onFirstTouch;
    this.root = document.getElementById('touch')!;
    this.stick = document.getElementById('stick')!;
    this.knob = document.getElementById('stick-knob')!;
    this.sprintLockEl = document.getElementById('sprint-lock');
    this.root.addEventListener('touchstart', this.onTouchStart, { passive: false });
    window.addEventListener('touchmove', this.onTouchMove, { passive: false });
    window.addEventListener('touchend', this.onTouchEnd, { passive: false });
    window.addEventListener('touchcancel', this.onTouchEnd, { passive: false });
    this.bindFire('btn-fire');
    this.bindFire('btn-fire-left');
    this.bindTap('btn-ads', () => {
      this.input.adsDown = !this.input.adsDown;
      document.getElementById('btn-ads')?.classList.toggle('on', this.input.adsDown);
    });
    this.bindHold('btn-jump', (held) => {
      this.input.touchJump = held;
      if (held) this.input.jumpPressed = true;
    });
    this.bindTap('btn-crouch', () => {
      this.input.touchCrouch = !this.input.touchCrouch;
      document.getElementById('btn-crouch')?.classList.toggle('on', this.input.touchCrouch);
    });
    this.bindTap('btn-reload', () => {
      this.input.reloadPressed = true;
    });
    this.bindTap('sprint-lock', () => {
      if (this.sprintLocked) this.clearSprintLock(true);
    });
    for (const slot of [1, 2, 3] as const) {
      this.bindTap(`slot-${slot}`, () => {
        this.input.weaponSlot = slot;
      });
    }
  }

  setVisible(v: boolean): void {
    this.visible = v;
    this.root.classList.toggle('hidden', !v);
    if (!v) this.reset();
    document.getElementById('stick-rest')?.classList.toggle('hidden', !v);
  }

  private bindTap(id: string, fn: () => void): void {
    const el = document.getElementById(id);
    el?.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      e.stopPropagation();
      this.onFirstTouch();
      fn();
    });
  }

  private bindHold(id: string, fn: (held: boolean) => void): void {
    const el = document.getElementById(id);
    if (!el) return;
    const down = (e: PointerEvent) => {
      e.preventDefault();
      e.stopPropagation();
      this.onFirstTouch();
      fn(true);
    };
    const up = (e: PointerEvent) => {
      e.preventDefault();
      fn(false);
    };
    el.addEventListener('pointerdown', down);
    el.addEventListener('pointerup', up);
    el.addEventListener('pointercancel', up);
    el.addEventListener('pointerleave', up);
  }

  private bindFire(id: string): void {
    const el = document.getElementById(id);
    if (!el) return;
    el.addEventListener('pointerdown', this.onFireDown);
    el.addEventListener('pointerup', this.onFireUp);
    el.addEventListener('pointercancel', this.onFireUp);
    el.addEventListener('pointermove', this.onFireMove);
  }

  private onFireDown = (e: PointerEvent): void => {
    e.preventDefault();
    e.stopPropagation();
    this.onFirstTouch();
    this.fireIds.add(e.pointerId);
    this.firePos.set(e.pointerId, { x: e.clientX, y: e.clientY });
    this.input.manualFire = true;
    this.input.fireDown = true;
    this.input.firePressed = true;
    try {
      (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    } catch {
      /* Synthetic test events may not own an active pointer. */
    }
  };

  private onFireUp = (e: PointerEvent): void => {
    if (!this.fireIds.has(e.pointerId)) return;
    this.fireIds.delete(e.pointerId);
    this.firePos.delete(e.pointerId);
    if (this.fireIds.size === 0) {
      this.input.manualFire = false;
      this.input.fireDown = false;
    }
  };

  private onFireMove = (e: PointerEvent): void => {
    const prev = this.firePos.get(e.pointerId);
    if (!prev) return;
    this.input.addLook(e.clientX - prev.x, e.clientY - prev.y);
    prev.x = e.clientX;
    prev.y = e.clientY;
  };

  private onTouchStart = (e: TouchEvent): void => {
    if (!this.visible) return;
    if ((e.target as HTMLElement).closest('button')) return;
    e.preventDefault();
    this.onFirstTouch();
    const leftMax = (window.visualViewport?.width ?? window.innerWidth) * LEFT_ZONE;
    for (const touch of Array.from(e.changedTouches)) {
      if (touch.clientX < leftMax && this.stickId === null) {
        this.stickId = touch.identifier;
        this.stickOx = touch.clientX;
        this.stickOy = touch.clientY;
        this.placeStick();
        this.stick.classList.add('show');
        document.getElementById('stick-rest')?.classList.add('hidden');
        this.knob.style.transform = 'translate(-50%, -50%)';
        if (!this.sprintLocked) {
          this.input.setTouchMove(0, 0, false);
          this.input.touchBrake = true;
        }
      } else if (touch.clientX >= leftMax && this.lookId === null) {
        this.lookId = touch.identifier;
        this.lookX = touch.clientX;
        this.lookY = touch.clientY;
      }
    }
  };

  private onTouchMove = (e: TouchEvent): void => {
    if (!this.visible) return;
    let used = false;
    for (const touch of Array.from(e.changedTouches)) {
      if (this.stickId === touch.identifier) {
        used = true;
        this.updateStick(touch.clientX, touch.clientY);
      }
      if (this.lookId === touch.identifier) {
        used = true;
        this.input.addLook(touch.clientX - this.lookX, touch.clientY - this.lookY);
        this.lookX = touch.clientX;
        this.lookY = touch.clientY;
      }
    }
    if (used) e.preventDefault();
  };

  private onTouchEnd = (e: TouchEvent): void => {
    for (const touch of Array.from(e.changedTouches)) {
      if (this.stickId === touch.identifier) {
        this.stickId = null;
        this.stick.classList.remove('show');
        document.getElementById('stick-rest')?.classList.remove('hidden');
        if (this.sprintLocked) {
          this.input.setTouchMove(0, 1, false);
          this.input.touchSprintLock = true;
        } else {
          this.input.setTouchMove(0, 0, false);
          this.input.touchBrake = true;
        }
      }
      if (this.lookId === touch.identifier) this.lookId = null;
    }
  };

  private updateStick(x: number, y: number): void {
    const dx = x - this.stickOx;
    const dy = y - this.stickOy;
    const len = Math.hypot(dx, dy);
    const visual = Math.min(len, STICK_RADIUS);
    const vx = len > 0 ? (dx / len) * visual : 0;
    const vy = len > 0 ? (dy / len) * visual : 0;
    this.knob.style.transform = `translate(calc(-50% + ${vx}px), calc(-50% + ${vy}px))`;

    if (-dy >= SPRINT_LOCK_PULL) this.setSprintLock(true);
    if (this.sprintLocked && dy > 18) {
      this.clearSprintLock(false);
    }

    const mag = Math.min(1, len / STICK_RADIUS);
    if ((mag < DEADZONE || len < 0.001) && !this.sprintLocked) {
      this.input.setTouchMove(0, 0, false);
      this.input.touchBrake = true;
      return;
    }

    const dirX = len > 0.001 ? dx / len : 0;
    const dirZ = len > 0.001 ? -dy / len : 1;
    if (this.sprintLocked) {
      const strafe = mag >= DEADZONE ? dirX : 0;
      this.input.setTouchMove(strafe, 1, false);
      this.input.touchSprintLock = true;
      return;
    }

    const sprint = mag >= SPRINT_AT;
    const scale = sprint ? 1 : mag / SPRINT_AT;
    this.input.setTouchMove(dirX * scale, dirZ * scale, !sprint);
  }

  private setSprintLock(on: boolean): void {
    this.sprintLocked = on;
    this.input.touchSprintLock = on;
    this.sprintLockEl?.classList.toggle('hidden', !on);
    this.sprintLockEl?.classList.toggle('on', on);
  }

  private clearSprintLock(stop: boolean): void {
    this.setSprintLock(false);
    if (stop) {
      this.input.setTouchMove(0, 0, false);
      this.input.touchBrake = true;
    }
  }

  private placeStick(): void {
    this.stick.style.left = `${this.stickOx}px`;
    this.stick.style.top = `${this.stickOy}px`;
  }

  private reset(): void {
    this.stickId = null;
    this.lookId = null;
    this.fireIds.clear();
    this.firePos.clear();
    this.setSprintLock(false);
    this.stick.classList.remove('show');
    document.getElementById('stick-rest')?.classList.remove('hidden');
    document.getElementById('btn-crouch')?.classList.remove('on');
    this.input.setTouchMove(0, 0, false);
    this.input.touchBrake = true;
    this.input.touchJump = false;
    this.input.touchCrouch = false;
    this.input.manualFire = false;
    this.input.fireDown = false;
  }
}
