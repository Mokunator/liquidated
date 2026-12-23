import {
  ADS_FACTOR,
  CROUCH_EYE,
  CROUCH_HEIGHT,
  GRAVITY,
  HOP_CAP,
  JUMP_VELOCITY,
  MAX_HEALTH,
  PLAYER_RADIUS,
  SLIDE_BOOST,
  SLIDE_CAP,
  SLIDE_COOLDOWN,
  SLIDE_END,
  SLIDE_EYE,
  SLIDE_FRESH,
  SLIDE_FRICTION,
  SLIDE_START,
  SLIDE_TIME,
  SPAWN_PROTECT,
  STAND_EYE,
  STAND_HEIGHT,
  START_CASH,
} from '../constants.ts';
import { applyDamage as applyCombatDamage } from './combat.ts';
import { canAfford, weaponPrice } from '../weapons/economy.ts';
import { clampToArena, depenetrate, fits, moveActor, offPlayableMap, probeGround } from '../engine/collision.ts';
import { damp, hypot2, yawForward, yawRight } from '../engine/math.ts';
import { airMove, groundMove, wishSpeedFor } from '../engine/movement.ts';
import type { Brush, Vec3, WeaponId, WeaponState, World } from '../types.ts';
import { WEAPON_IDS } from '../types.ts';
import { createWeaponState, resetWeaponState, RELOAD, WEAPONS } from '../weapons/weapons.ts';
import { DAMAGE_GRACE } from '../weapons/ballistics.ts';

const PAD_REACH = 8;
export const SPEED_BOOST = 1.35;
export const DOUBLE_DAMAGE = 2;

export class Player {
  private readonly move = { onGround: true, stepped: false };
  private readonly damage = { applied: 0, killed: false };
  private choseLoadout = false;
  stepOffset = 0;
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
  accent = 0xefb50e;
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
  /** Seconds left in the current slide, until the next one, and of held crouch. */
  slide = 0;
  slideCool = 0;
  crouchHeld = 0;
  /** Seconds left on the two timed power-ups. */
  speedy = 0;
  double = 0;
  /** The primary to hand back once a borrowed gun runs dry. */
  stash: WeaponId | null = null;
  /** True only on the tick a pad throws this player. Presentation reads it. */
  launched = false;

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
    this.health = this.maxHealth;
    this.stepDistance = this.stepOffset = this.pitch = this.damageGrace = 0;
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
    this.slide = this.slideCool = this.crouchHeld = this.speedy = this.double = 0;
    this.launched = false;
    depenetrate(this.pos, this.height, PLAYER_RADIUS, brushes);
    this.onGround = probeGround(this.pos, this.height, PLAYER_RADIUS, brushes);
  }

  contain({ brushes, half }: World): void {
    clampToArena(this.pos, PLAYER_RADIUS, half);
    depenetrate(this.pos, this.height, PLAYER_RADIUS, brushes);
    clampToArena(this.pos, PLAYER_RADIUS, half);
    if (offPlayableMap(this.pos, half) || this.pos.y < -2) {
      this.pos.y = 0;
      this.vel.y = 0;
      depenetrate(this.pos, this.height, PLAYER_RADIUS, brushes);
      clampToArena(this.pos, PLAYER_RADIUS, half);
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
    world: World,
    forward: Vec3,
    right: Vec3,
    instant = false,
    speedScale = 1,
  ): boolean {
    const { brushes } = world;
    this.prevPos.x = this.pos.x;
    this.prevPos.y = this.pos.y;
    this.prevPos.z = this.pos.z;
    this.launched = false;

    if (!this.alive) return false;

    const top = this.def.maxSpeed * (this.speedy > 0 ? SPEED_BOOST : 1);
    this.stepSlide(dt, wantCrouch, walking, top);
    this.crouching = wantCrouch || (this.height < STAND_HEIGHT && !fits(this.pos, STAND_HEIGHT, PLAYER_RADIUS, brushes));
    const targetH = this.crouching ? CROUCH_HEIGHT : STAND_HEIGHT;
    this.height = damp(this.height, targetH, 18, dt);
    if (Math.abs(this.height - targetH) < 0.05) this.height = targetH;
    this.eyeTarget = this.slide > 0 ? SLIDE_EYE : this.crouching ? CROUCH_EYE : STAND_EYE;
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

    const wishspeed = wishSpeedFor(top, walking, this.crouching) * Math.max(0, Math.min(1, speedScale))
      * (1 - this.ads * (1 - ADS_FACTOR));
    if (this.slide > 0 && this.onGround) {
      // Glide on almost no friction. Steering works as it does in the air.
      const keep = 1 - SLIDE_FRICTION * dt;
      this.vel.x *= keep;
      this.vel.z *= keep;
      this.steer(wx, wz, top, dt, SLIDE_CAP);
    } else if (instant && this.onGround && this.speed <= top) {
      this.vel.x = wx * wishspeed;
      this.vel.z = wz * wishspeed;
    } else if (this.onGround) groundMove(this.vel, wx, wz, wishspeed, dt);
    else this.steer(wx, wz, wishspeed, dt, HOP_CAP);

    const grounded = this.onGround;
    let jumped = false;
    if (jump && this.onGround && (!this.crouching || this.slide > 0)) {
      this.vel.y = JUMP_VELOCITY;
      this.onGround = false;
      this.slide = 0;
      jumped = true;
    }

    if (!this.onGround) this.vel.y -= GRAVITY * world.gravity * dt;

    const result = moveActor(
      this.pos,
      this.vel,
      dt,
      this.height,
      PLAYER_RADIUS,
      brushes,
      this.onGround,
      this.move,
    );
    this.onGround = result.onGround;
    clampToArena(this.pos, PLAYER_RADIUS, world.half);
    if (offPlayableMap(this.pos, world.half)) this.contain(world);
    if (this.onGround) this.board(world);
    // Physics reaches the tread immediately, while the view climbs over ~90 ms.
    if (grounded && result.onGround) this.stepOffset += this.prevPos.y - this.pos.y;
    this.stepOffset = damp(Math.max(-18, Math.min(18, this.stepOffset)), 0, 23, dt);

    const dist = hypot2(this.pos.x - this.prevPos.x, this.pos.z - this.prevPos.z);
    this.stepDistance += dist;
    return jumped;
  }

  private stepSlide(dt: number, wantCrouch: boolean, walking: boolean, top: number): void {
    this.crouchHeld = wantCrouch ? Math.min(1, this.crouchHeld + dt) : 0;
    this.slideCool = Math.max(0, this.slideCool - dt);
    const speed = this.speed;
    if (this.slide > 0) {
      this.slide = wantCrouch && speed > top * SLIDE_END ? Math.max(0, this.slide - dt) : 0;
      return;
    }
    if (!wantCrouch || walking || !this.onGround || this.slideCool || speed < top * SLIDE_START) return;
    // Holding crouch the whole time keeps your momentum. Timing it adds to it.
    const fresh = this.crouchHeld <= SLIDE_FRESH;
    const target = fresh ? Math.max(speed, Math.min(top * SLIDE_CAP, speed * SLIDE_BOOST)) : speed;
    this.vel.x *= target / speed;
    this.vel.z *= target / speed;
    this.slide = SLIDE_TIME;
    this.slideCool = SLIDE_COOLDOWN;
  }

  /** Air control never adds speed beyond the cap, but never takes away speed
   * that a pad or an expired power-up already gave. */
  private steer(wx: number, wz: number, wishspeed: number, dt: number, cap: number): void {
    const before = this.speed;
    airMove(this.vel, wx, wz, wishspeed, dt);
    const limit = Math.max(before, wishspeed * cap), after = this.speed;
    if (after <= limit) return;
    this.vel.x *= limit / after;
    this.vel.z *= limit / after;
  }

  private board({ pads }: World): void {
    for (let i = 0; i < pads.length; i++) {
      const pad = pads[i]!;
      const dx = this.pos.x - pad.x, dz = this.pos.z - pad.z;
      if (dx * dx + dz * dz > pad.r * pad.r || Math.abs(this.pos.y - pad.y) > PAD_REACH) continue;
      this.vel.x = (pad.tx - this.pos.x) / pad.time;
      this.vel.y = pad.vy;
      this.vel.z = (pad.tz - this.pos.z) / pad.time;
      this.onGround = false;
      this.slide = 0;
      this.launched = true;
      return;
    }
  }

  tickWeapons(dt: number, now: number): void {
    for (let i = 0; i < WEAPON_IDS.length; i++) {
      const id = WEAPON_IDS[i]!;
      if (!this.owned[id]) continue;
      const st = this.weapons[id];
      if (st.cooldown > 0) st.cooldown -= dt;
      if (st.reload > 0) {
        const def = WEAPONS[id];
        st.reload -= dt / Math.max(0.5, this.reloadScale);
        const elapsed = def.reloadTime - Math.max(0, st.reload);
        if (!st.refilled && elapsed >= def.reloadTime * RELOAD.seat) {
          const transfer = Math.min(def.magSize - st.mag, st.reserve);
          st.mag += transfer;
          st.reserve -= transfer;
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
    this.speedy = Math.max(0, this.speedy - dt);
    this.double = Math.max(0, this.double - dt);
    if (this.stash) this.returnBorrowed();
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
    if (st.mag >= def.magSize || !st.reserve) return false;
    st.reload = def.reloadTime;
    st.refilled = false;
    this.reloadQueued = false;
    return true;
  }

  switchTo(id: WeaponId): boolean {
    if (id === this.weapon) return false;
    if (!this.owned[id]) return false;
    this.state.reload = 0;
    this.reloadQueued = false;
    this.weapon = id;
    if (WEAPONS[id].slot === 1) this.primary = id;
    if (WEAPONS[id].slot === 2) this.secondary = id;
    this.switchTimer = 0.2;
    this.state.sprayIndex = 0;
    return true;
  }

  giveWeapon(id: WeaponId): void {
    this.state.reload = 0;
    this.owned[id] = true;
    resetWeaponState(id, this.weapons[id]);
    if (WEAPONS[id].slot === 1) this.primary = id;
    if (WEAPONS[id].slot === 2) this.secondary = id;
    this.weapon = id;
  }

  /** A crate gun takes the primary slot with a handful of rounds and no reserve. */
  borrow(id: WeaponId, rounds: number): void {
    if (this.primary !== id) this.stash ??= this.primary;
    this.giveWeapon(id);
    this.state.mag = rounds;
    this.state.reserve = 0;
    this.switchTimer = 0.2;
  }

  private returnBorrowed(): void {
    const id = this.primary;
    if (!id || !this.stash) return;
    const gun = this.weapons[id];
    if (gun.mag > 0 || gun.cooldown > 0) return;
    const held = this.weapon === id;
    this.owned[id] = false;
    this.primary = this.stash;
    this.stash = null;
    if (!held) return;
    this.weapon = this.primary;
    this.switchTimer = 0.2;
    this.state.sprayIndex = 0;
  }

  /** Gun Game: exactly one gun and the blade. */
  carryOnly(id: WeaponId): void {
    for (const other of WEAPON_IDS) this.owned[other] = other === 'knife';
    this.primary = this.stash = null;
    this.giveWeapon(id);
    this.switchTimer = 0.2;
  }

  /** A free wave reward must never pull a gun the player bought out of their hands. */
  rewardWeapon(id: WeaponId): void {
    if (this.owned[id]) return;
    if (!this.choseLoadout) return this.giveWeapon(id);
    this.owned[id] = true;
    resetWeaponState(id, this.weapons[id]);
    if (WEAPONS[id].slot === 1 && !this.primary) this.primary = id;
  }

  resetLoadout(): void {
    this.applyLoadout(this.primary ?? 'pistol', this.secondary, this.accent);
  }

  applyLoadout(primary: WeaponId, secondary: WeaponId, accent = this.accent): void {
    for (const id of WEAPON_IDS) this.owned[id] = id === 'knife';
    this.primary = this.stash = null;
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
    this.choseLoadout = false;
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
    if (this.owned[id]) {
      if (!this.switchTo(id)) return false;
    } else {
      if (!canAfford(this.cash, id) || WEAPONS[id].slot === 3) return false;
      this.cash -= weaponPrice(id);
      this.giveWeapon(id);
    }
    this.choseLoadout = true;
    return true;
  }

  refillOwned(): void {
    for (const id of WEAPON_IDS) {
      if (this.owned[id]) resetWeaponState(id, this.weapons[id]);
    }
  }

  slotWeapon(slot: 1 | 2 | 3): WeaponId | null {
    if (slot === 1) return this.primary;
    if (slot === 2) return this.secondary;
    return 'knife';
  }

  cycleOwned(dir: number): WeaponId | null {
    const n = WEAPON_IDS.length;
    let idx = WEAPON_IDS.indexOf(this.weapon);
    for (let i = 1; i < n; i++) {
      idx = (idx + (dir >= 0 ? 1 : -1) + n) % n;
      const id = WEAPON_IDS[idx]!;
      if (this.switchTo(id)) return id;
    }
    return null;
  }

  heal(amount: number): void {
    if (!this.alive) return;
    this.health = Math.min(this.maxHealth, this.health + amount);
  }

  applyDamage(amount: number, fromX = 0, fromZ = 0): boolean {
    if (this.isDead || !this.alive || this.spawnProtect > 0) return false;
    if (this.damageGrace > 0) return false;
    const result = applyCombatDamage(this, amount, this.damage);
    this.damageGrace = DAMAGE_GRACE;
    if (result.applied <= 0 && !result.killed) return false;
    this.lastHurt = 0.55;
    this.hurtFlash = 1;
    const dx = fromX - this.pos.x;
    const dz = fromZ - this.pos.z;
    // CSS turns clockwise from up; camera yaw turns left from world -Z.
    this.hurtDir = Math.atan2(dx, -dz) + this.yaw;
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
