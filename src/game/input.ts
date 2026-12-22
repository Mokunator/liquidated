export class Input {
  readonly keys = new Set<string>();
  mouseDX = 0;
  mouseDY = 0;
  fireDown = false;
  firePressed = false;
  adsDown = false;
  reloadPressed = false;
  jumpPressed = false;
  pausePressed = false;
  extractPressed = false;
  doublePressed = false;
  scoreboard = false;
  weaponSlot: 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 = 0;
  sensitivity = 1.15;
  lookSensitivity = 0.55;
  pointerLocked = false;
  debugToggle = false;
  mobile = false;
  touchMoveX = 0;
  touchMoveZ = 0;
  touchWalk = false;
  touchSprintLock = false;
  touchJump = false;
  touchCrouch = false;
  cycleWeapon = false;
  cycleDir = 1;
  manualFire = false;
  touchBrake = false;
  aimAssist = true;
  lookDX = 0;
  lookDY = 0;
  specPrev = false;
  specNext = false;
  specCamToggle = false;
  specSlot = 0;

  private canvas: HTMLCanvasElement;
  private onLockChange: () => void;

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    this.onLockChange = () => {
      this.pointerLocked = document.pointerLockElement === this.canvas;
    };

    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('keyup', this.onKeyUp);
    window.addEventListener('mousedown', this.onMouseDown);
    window.addEventListener('mouseup', this.onMouseUp);
    window.addEventListener('mousemove', this.onMouseMove);
    window.addEventListener('wheel', this.onWheel, { passive: true });
    document.addEventListener('pointerlockchange', this.onLockChange);
    canvas.addEventListener('contextmenu', this.prevent);
  }

  requestLock(): void {
    const canvas = this.canvas as HTMLCanvasElement & {
      requestPointerLock: (opts?: { unadjustedMovement?: boolean }) => Promise<void> | void;
    };
    try {
      const result = canvas.requestPointerLock({ unadjustedMovement: true });
      if (result && typeof result.catch === 'function') {
        void result.catch(() => {
          void canvas.requestPointerLock();
        });
      }
    } catch {
      void canvas.requestPointerLock();
    }
  }

  consumeMouse(): void {
    this.mouseDX = 0;
    this.mouseDY = 0;
    this.lookDX = 0;
    this.lookDY = 0;
  }

  consumeLook(): { dx: number; dy: number } {
    const dx = this.mouseDX + this.lookDX;
    const dy = this.mouseDY + this.lookDY;
    this.mouseDX = 0;
    this.mouseDY = 0;
    this.lookDX = 0;
    this.lookDY = 0;
    return { dx, dy };
  }

  endFrame(consumed = true): void {
    if (!consumed) return;
    this.firePressed = false;
    this.reloadPressed = false;
    this.jumpPressed = false;
    this.pausePressed = false;
    this.extractPressed = false;
    this.doublePressed = false;
    this.weaponSlot = 0;
    this.debugToggle = false;
    this.cycleWeapon = false;
    this.cycleDir = 1;
    this.specPrev = false;
    this.specNext = false;
    this.specCamToggle = false;
    this.specSlot = 0;
  }

  setTouchMove(x: number, z: number, walk: boolean): void {
    this.touchMoveX = x;
    this.touchMoveZ = z;
    this.touchWalk = walk;
  }

  get lookActive(): boolean {
    return this.pointerLocked || this.mobile;
  }

  axis(): { x: number; z: number } {
    let x = this.touchMoveX;
    let z = this.touchMoveZ;
    if (this.keys.has('KeyW')) z += 1;
    if (this.keys.has('KeyS')) z -= 1;
    if (this.keys.has('KeyD')) x += 1;
    if (this.keys.has('KeyA')) x -= 1;
    return { x, z };
  }

  get walking(): boolean {
    return this.keys.has('ShiftLeft') || this.keys.has('ShiftRight') || this.touchWalk;
  }

  get crouching(): boolean {
    return (
      this.keys.has('ControlLeft') ||
      this.keys.has('ControlRight') ||
      this.keys.has('KeyC') ||
      this.touchCrouch
    );
  }

  get jumpHeld(): boolean {
    return this.keys.has('Space') || this.touchJump;
  }

  dispose(): void {
    window.removeEventListener('keydown', this.onKeyDown);
    window.removeEventListener('keyup', this.onKeyUp);
    window.removeEventListener('mousedown', this.onMouseDown);
    window.removeEventListener('mouseup', this.onMouseUp);
    window.removeEventListener('mousemove', this.onMouseMove);
    window.removeEventListener('wheel', this.onWheel);
    document.removeEventListener('pointerlockchange', this.onLockChange);
    this.canvas.removeEventListener('contextmenu', this.prevent);
  }

  private prevent = (e: Event): void => {
    e.preventDefault();
  };

  private onKeyDown = (e: KeyboardEvent): void => {
    if (e.repeat) {
      if (e.code === 'Tab') e.preventDefault();
      return;
    }
    this.keys.add(e.code);
    if (e.code === 'Tab') {
      e.preventDefault();
      this.scoreboard = true;
    }
    if (e.code === 'KeyR') this.reloadPressed = true;
    if (e.code === 'KeyQ') {
      this.cycleWeapon = true;
      this.cycleDir = 1;
    }
    if (e.code === 'Escape') this.pausePressed = true;
    if (e.code === 'KeyE') this.extractPressed = true;
    if (e.code === 'Space') {
      e.preventDefault();
      this.jumpPressed = true;
      this.doublePressed = true;
    }
    if (e.code === 'Digit1') this.weaponSlot = 1;
    if (e.code === 'Digit2') this.weaponSlot = 2;
    if (e.code === 'Digit3') this.weaponSlot = 3;
    if (e.code === 'Digit4') {
      this.weaponSlot = 4;
      this.specSlot = 4;
    }
    if (e.code === 'Digit5') {
      this.weaponSlot = 5;
      this.specSlot = 5;
    }
    if (e.code === 'Digit6') {
      this.weaponSlot = 6;
      this.specSlot = 6;
    }
    if (e.code === 'Digit7') this.weaponSlot = 7;
    if (e.code === 'Digit8') this.weaponSlot = 8;
    if (e.code === 'Digit9') this.weaponSlot = 9;
    if (e.code === 'ArrowLeft') this.specPrev = true;
    if (e.code === 'ArrowRight') this.specNext = true;
    if (e.code === 'KeyV') this.specCamToggle = true;
    if (e.code === 'F3') {
      e.preventDefault();
      this.debugToggle = true;
    }
  };

  private onKeyUp = (e: KeyboardEvent): void => {
    this.keys.delete(e.code);
    if (e.code === 'Tab') this.scoreboard = false;
  };

  private onMouseDown = (e: MouseEvent): void => {
    if (!this.pointerLocked) return;
    if (e.button === 0) {
      this.fireDown = true;
      this.firePressed = true;
    }
    if (e.button === 2) this.adsDown = true;
  };

  private onMouseUp = (e: MouseEvent): void => {
    if (e.button === 0) this.fireDown = false;
    if (e.button === 2) this.adsDown = false;
  };

  private onMouseMove = (e: MouseEvent): void => {
    if (!this.pointerLocked) return;
    this.mouseDX += e.movementX;
    this.mouseDY += e.movementY;
  };

  private onWheel = (e: WheelEvent): void => {
    if (!this.pointerLocked && !this.mobile) return;
    if (e.deltaY === 0) return;
    this.cycleWeapon = true;
    this.cycleDir = e.deltaY > 0 ? 1 : -1;
  };

  addLook(dx: number, dy: number): void {
    this.lookDX += dx;
    this.lookDY += dy;
  }
}
