import {
  CROUCH_EYE,
  CROUCH_HEIGHT,
  GRAVITY,
  JUMP_VELOCITY,
  MAX_HEALTH,
  PLAYER_RADIUS,
  SPAWN_PROTECT,
  STAND_EYE,
  STAND_HEIGHT,
  START_CASH,
} from './constants.ts';
import { applyDamage as applyCombatDamage } from './combat.ts';
import { canAfford, weaponPrice } from './economy.ts';
import { clampToArena, depenetrate, moveActor, offPlayableMap, probeGround } from './collision.ts';
import { damp, hypot2, yawForward, yawRight } from './math.ts';
import { airMove, groundMove, wishSpeedFor } from './movement.ts';
import type { Brush, Vec3, WeaponId, WeaponState } from './types.ts';
import { WEAPON_IDS } from './types.ts';
import { createWeaponState, WEAPONS } from './weapons.ts';

export class Player {
  pos: Vec3 = { x: 0, y: 0, z: 0 };
  vel: Vec3 = { x: 0, y: 0, z: 0 };
  prevPos: Vec3 = { x: 0, y: 0, z: 0 };
  yaw = 0;
  pitch = 0;
  punchP = 0;
  punchY = 0;
  health = MAX_HEALTH;
  maxHealth = MAX_HEALTH;
  armor = 0;
  damageGrace = 0;
  alive = true;
  isDead = false;
  onGround = true;
  crouching = false;
  height = STAND_HEIGHT;
  eye = STAND_EYE;
  eyeTarget = STAND_EYE;
  weapon: WeaponId = 'pistol';
  weapons: Record<WeaponId, WeaponState> = {
    smg: createWeaponState('smg'),
    rifle: createWeaponState('rifle'),
    m4: createWeaponState('m4'),
    pistol: createWeaponState('pistol'),
    deagle: createWeaponState('deagle'),
    rail: createWeaponState('rail'),
    g18: createWeaponState('g18'),
    mpx: createWeaponState('mpx'),
    vulcan: createWeaponState('vulcan'),
    needle: createWeaponState('needle'),
    scatter: createWeaponState('scatter'),
    burst: createWeaponState('burst'),
    arc: createWeaponState('arc'),
    swan: createWeaponState('swan'),
    knife: createWeaponState('knife'),
  };
  owned: Record<WeaponId, boolean> = {
    smg: false,
    rifle: false,
    m4: false,
    pistol: true,
    deagle: false,
    rail: false,
    g18: false,
    mpx: false,
    vulcan: false,
    needle: false,
    scatter: false,
    burst: false,
    arc: false,
    swan: false,
    knife: true,
  };
  reloadScale = 1;
  damageScale = 1;
  primary: WeaponId | null = null;
  secondary: WeaponId = 'pistol';
  helmet = false;
  kills = 0;
  deaths = 0;
  headshots = 0;
  damageDealt = 0;
  accent = 0x00e676;
  respawn = 0;
  spawnProtect = 0;
  stepDistance = 0;
  lastHurt = 0;
  hurtDir = 0;
  hurtFlash = 0;
  switchTimer = 0;
  reloadQueued = false;
  ads = 0;
  killerId = -1;
  deathTime = 0;
  cash = START_CASH;
  diedThisRound = false;
  droppedWeapon: WeaponId | null = null;
  stride = 0;
  footLeft = true;

  spawn(x: number, y: number, z: number, brushes: readonly Brush[]): void {
    this.pos.x = x;
    this.pos.y = y;
    this.pos.z = z;
    this.prevPos.x = x;
    this.prevPos.y = y;
    this.prevPos.z = z;
    this.vel.x = 0;
    this.vel.y = 0;
    this.vel.z = 0;
    this.health = MAX_HEALTH;
    this.alive = true;
    this.isDead = false;
    this.diedThisRound = false;
    this.droppedWeapon = null;
    this.crouching = false;
    this.height = STAND_HEIGHT;
    this.eye = STAND_EYE;
    this.eyeTarget = STAND_EYE;
    this.punchP = 0;
    this.punchY = 0;
    this.refillOwned();
    this.weapon = this.primary ?? this.secondary;
    this.respawn = 0;
    this.spawnProtect = SPAWN_PROTECT;
    this.armor = 0;
    this.switchTimer = 0;
    this.lastHurt = 0;
    this.hurtDir = 0;
    this.hurtFlash = 0;
    this.reloadQueued = false;
    this.ads = 0;
    this.killerId = -1;
    this.deathTime = 0;
    this.stride = 0;
    this.footLeft = true;
    depenetrate(this.pos, this.height, PLAYER_RADIUS, brushes);
    this.onGround = probeGround(this.pos, this.height, PLAYER_RADIUS, brushes);
  }

  contain(brushes: readonly Brush[]): void {
    clampToArena(this.pos, PLAYER_RADIUS);
    depenetrate(this.pos, this.height, PLAYER_RADIUS, brushes);
    clampToArena(this.pos, PLAYER_RADIUS);
    if (offPlayableMap(this.pos) || this.pos.y < -2) {
      this.pos.y = 0;
      this.vel.y = 0;
      depenetrate(this.pos, this.height, PLAYER_RADIUS, brushes);
      clampToArena(this.pos, PLAYER_RADIUS);
    }
    this.onGround = probeGround(this.pos, this.height, PLAYER_RADIUS, brushes);
    if (this.onGround && this.vel.y < 0) this.vel.y = 0;
  }

  get speed(): number {
    return hypot2(this.vel.x, this.vel.z);
  }

  get def() {
    return WEAPONS[this.weapon];
  }

  get state(): WeaponState {
    return this.weapons[this.weapon];
  }

  tickMove(
    dt: number,
    wishX: number,
    wishZ: number,
    walking: boolean,
    wantCrouch: boolean,
    jump: boolean,
    brushes: readonly Brush[],
    forward: Vec3,
    right: Vec3,
    instant = false,
    speedScale = 1,
  ): boolean {
    this.prevPos.x = this.pos.x;
    this.prevPos.y = this.pos.y;
    this.prevPos.z = this.pos.z;

    if (!this.alive) return false;

    this.crouching = wantCrouch;
    const targetH = this.crouching ? CROUCH_HEIGHT : STAND_HEIGHT;
    this.height = damp(this.height, targetH, 18, dt);
    this.eyeTarget = this.crouching ? CROUCH_EYE : STAND_EYE;
    this.eye = damp(this.eye, this.eyeTarget, 16, dt);

    yawForward(this.yaw, forward);
    yawRight(this.yaw, right);

    let wx = right.x * wishX + forward.x * wishZ;
    let wz = right.z * wishX + forward.z * wishZ;
    const wlen = hypot2(wx, wz);
    if (wlen > 1e-5) {
      wx /= wlen;
      wz /= wlen;
    } else {
      wx = 0;
      wz = 0;
    }

    const wishspeed = wishSpeedFor(this.def.maxSpeed, walking, this.crouching) * Math.max(0, Math.min(1, speedScale));
    if (instant && this.onGround) {
      this.vel.x = wx * wishspeed;
      this.vel.z = wz * wishspeed;
    } else if (this.onGround) groundMove(this.vel, wx, wz, wishspeed, dt);
    else airMove(this.vel, wx, wz, wishspeed, dt);

    let jumped = false;
    if (jump && this.onGround && !this.crouching) {
      this.vel.y = JUMP_VELOCITY;
      this.onGround = false;
      jumped = true;
    }

    if (!this.onGround) this.vel.y -= GRAVITY * dt;

    const result = moveActor(
      this.pos,
      this.vel,
      dt,
      this.height,
      PLAYER_RADIUS,
      brushes,
      this.onGround,
    );
    this.onGround = result.onGround;
    this.contain(brushes);

    const dist = hypot2(this.pos.x - this.prevPos.x, this.pos.z - this.prevPos.z);
    this.stepDistance += dist;
    return jumped;
  }

  tickWeapons(dt: number, now: number): void {
    for (const id of WEAPON_IDS) {
      const st = this.weapons[id];
      if (st.cooldown > 0) st.cooldown -= dt;
      if (st.reload > 0) {
        const def = WEAPONS[id];
        st.reload -= dt / Math.max(0.5, this.reloadScale);
        const elapsed = def.reloadTime - Math.max(0, st.reload);
        if (!st.refilled && elapsed >= def.reloadTime * 0.65) {
          st.mag = def.magSize;
          st.refilled = true;
          st.sprayIndex = 0;
        }
        if (st.reload <= 0) {
          st.reload = 0;
          st.refilled = false;
        }
      }
      if (now - st.lastFire > 0.35) st.sprayIndex = 0;
    }
    if (this.switchTimer > 0) this.switchTimer -= dt;
    if (this.spawnProtect > 0) this.spawnProtect -= dt;
    if (this.damageGrace > 0) this.damageGrace = Math.max(0, this.damageGrace - dt);

    const rec = this.def.recoilRecovery;
    this.punchP = damp(this.punchP, 0, rec, dt);
    this.punchY = damp(this.punchY, 0, rec, dt);
  }

  tryReload(): boolean {
    const st = this.state;
    const def = this.def;
    if (def.id === 'knife') return false;
    if (st.reload > 0) return false;
    if (st.mag >= def.magSize) return false;
    st.reload = def.reloadTime;
    st.refilled = false;
    this.reloadQueued = false;
    return true;
  }

  switchTo(id: WeaponId): boolean {
    if (id === this.weapon) return false;
    if (!this.owned[id]) return false;
    this.weapon = id;
    this.switchTimer = 0.35;
    this.state.sprayIndex = 0;
    return true;
  }

  giveWeapon(id: WeaponId): void {
    this.owned[id] = true;
    this.weapons[id] = createWeaponState(id);
    if (WEAPONS[id].slot === 1) this.primary = id;
    if (WEAPONS[id].slot === 2) this.secondary = id;
    this.weapon = id;
  }

  resetLoadout(): void {
    this.applyLoadout(this.primary ?? 'pistol', this.secondary, this.accent);
  }

  applyLoadout(primary: WeaponId, secondary: WeaponId, accent = this.accent): void {
    for (const id of WEAPON_IDS) this.owned[id] = id === 'knife';
    this.primary = null;
    this.secondary = 'pistol';
    this.helmet = true;
    this.armor = 0;
    this.accent = accent;
    this.giveWeapon(secondary);
    if (primary !== secondary) this.giveWeapon(primary);
    this.refillOwned();
    this.weapon = this.primary ?? this.secondary;
  }

  pistolStart(accent = this.accent): void {
    this.cash = START_CASH;
    this.applyLoadout('pistol', 'pistol', accent);
    this.weapon = 'pistol';
  }

  gauntletStart(accent = this.accent, health = 100): void {
    this.cash = START_CASH;
    this.applyLoadout('pistol', 'pistol', accent);
    this.primary = null;
    this.weapon = 'pistol';
    this.health = health;
    this.maxHealth = health;
    this.armor = 0;
    this.damageGrace = 0;
    this.reloadScale = 1;
    this.damageScale = 1;
  }

  giveAllGuns(accent = this.accent): void {
    this.accent = accent;
    this.helmet = true;
    this.armor = 0;
    for (const id of WEAPON_IDS) this.giveWeapon(id);
    this.primary = 'rifle';
    this.secondary = 'pistol';
    this.weapon = 'rifle';
    this.refillOwned();
  }

  resetForRound(died: boolean): void {
    this.diedThisRound = died;
    if (died) {
      const accent = this.accent;
      const cash = this.cash;
      this.applyLoadout('pistol', 'pistol', accent);
      this.cash = cash;
      this.weapon = 'pistol';
    } else {
      this.refillOwned();
      this.weapon = this.primary ?? this.secondary;
    }
    this.health = MAX_HEALTH;
    this.armor = 0;
    this.alive = true;
    this.isDead = false;
    this.droppedWeapon = null;
  }

  buyWeapon(id: WeaponId): boolean {
    if (!canAfford(this.cash, id)) return false;
    const def = WEAPONS[id];
    if (!def || def.slot === 3) return false;
    this.cash -= weaponPrice(id);
    this.giveWeapon(id);
    return true;
  }

  refillOwned(): void {
    for (const id of WEAPON_IDS) {
      if (this.owned[id]) this.weapons[id] = createWeaponState(id);
    }
  }

  slotWeapon(slot: 1 | 2 | 3): WeaponId | null {
    if (slot === 1) return this.primary;
    if (slot === 2) return this.secondary;
    return 'knife';
  }

  cycleOwned(dir: number): WeaponId | null {
    const guns = WEAPON_IDS.filter((id) => id !== 'knife' && this.owned[id]);
    if (guns.length <= 1) return null;
    const idx = Math.max(0, guns.indexOf(this.weapon === 'knife' ? guns[0]! : this.weapon));
    const next = guns[(idx + (dir >= 0 ? 1 : guns.length - 1)) % guns.length]!;
    return this.switchTo(next) ? next : null;
  }

  heal(amount: number): void {
    if (!this.alive) return;
    this.health = Math.min(this.maxHealth, this.health + amount);
  }

  applyDamage(amount: number, fromX = 0, fromZ = 0): boolean {
    if (this.isDead || !this.alive || this.spawnProtect > 0) return false;
    if (this.damageGrace > 0) return false;
    const result = applyCombatDamage(this, amount);
    this.damageGrace = 0.12;
    if (result.applied <= 0 && !result.killed) return false;
    this.lastHurt = 0.55;
    this.hurtFlash = 1;
    const dx = fromX - this.pos.x;
    const dz = fromZ - this.pos.z;
    this.hurtDir = Math.atan2(dx, dz) - this.yaw;
    if (result.killed) {
      this.diedThisRound = true;
      this.droppedWeapon = this.weapon;
      this.respawn = 0;
      this.punchP = 0;
      this.punchY = 0;
      this.vel.x = 0;
      this.vel.y = 0;
      this.vel.z = 0;
      this.prevPos.x = this.pos.x;
      this.prevPos.y = this.pos.y;
      this.prevPos.z = this.pos.z;
      this.deathTime = 0;
      this.ads = 0;
      return true;
    }
    return false;
  }
}
