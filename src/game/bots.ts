import {
  GRAVITY,
  MAX_HEALTH,
  PLAYER_RADIUS,
  SPAWN_PROTECT,
  STAND_EYE,
  STAND_HEIGHT,
  START_CASH,
} from './constants.ts';
import { applyDamage as applyCombatDamage } from './combat.ts';
import { canAfford, weaponPrice } from './economy.ts';
import { clampToArena, depenetrate, losClear, moveActor, offPlayableMap, probeGround, separateCircles } from './collision.ts';
import { ENEMY_SPAWNS, findPath, nearestWaypoint, teamSpawns } from './map.ts';
import { angDelta, approachAngle, hypot2, rand, randRange } from './math.ts';
import type { Brush, EnemyKind, TeamId, Vec3, Waypoint, WeaponId } from './types.ts';
import { WEAPONS } from './weapons.ts';

export type BotState = 'patrol' | 'hunt' | 'engage' | 'hold' | 'peek' | 'dead';

export interface EnemyRef {
  id: number;
  kind: 'player' | 'bot';
  x: number;
  y: number;
  z: number;
  eye: number;
  height: number;
  alive: boolean;
}

const EMERALD_GOALS: number[][] = [
  [7, 8, 9, 10, 11],
  [12, 13, 14, 15, 16],
];

const CRIMSON_GOALS: number[][] = [
  [11, 10, 9, 8, 7],
  [16, 15, 14, 13, 12],
];

const DEMO_GOALS = [0, 1, 2, 3, 4, 5, 6, 7];

export class Bot {
  id: number;
  name: string;
  team: TeamId;
  active = true;
  pos: Vec3 = { x: 0, y: 0, z: 0 };
  vel: Vec3 = { x: 0, y: 0, z: 0 };
  prevPos: Vec3 = { x: 0, y: 0, z: 0 };
  yaw = Math.PI;
  pitch = 0;
  health = MAX_HEALTH;
  armor = 0;
  alive = true;
  isDead = false;
  onGround = true;
  height = STAND_HEIGHT;
  weapon: WeaponId = 'pistol';
  primary: WeaponId | null = null;
  secondary: WeaponId = 'pistol';
  cash = START_CASH;
  diedThisRound = false;
  droppedWeapon: WeaponId | null = null;
  frozen = false;
  mag = 30;
  cooldown = 0;
  reload = 0;
  burstLeft = 0;
  burstWait = 0;
  state: BotState = 'patrol';
  path: number[] = [];
  pathIndex = 0;
  think = 0;
  strafeDir = 1;
  strafeTimer = 0;
  lastKnownX = 0;
  lastKnownZ = 0;
  hasLastKnown = false;
  seeEnemy = false;
  react = 0;
  respawn = 0;
  kills = 0;
  deaths = 0;
  headshots = 0;
  damageDealt = 0;
  stepDistance = 0;
  spawnIndex = 0;
  skill = 0.55;
  stuckTime = 0;
  lastHit = 0;
  deathTime = 0;
  wasOnGround = true;
  landed = false;
  lane = 0;
  holdTimer = 0;
  peekTimer = 0;
  plantX = 0;
  plantZ = 0;
  spawnProtect = 0;
  targetId = -1;
  targetKind: 'player' | 'bot' = 'bot';
  demo = false;
  kind: EnemyKind = 'bruiser';
  maxHealth = MAX_HEALTH;
  telegraph = 0;
  aoe = 0;
  homeX = 0;
  homeY = 0;
  homeZ = 0;
  fallCount = 0;

  constructor(id: number) {
    this.id = id;
    this.team = id < 3 ? 'emerald' : 'crimson';
    this.name = this.team === 'emerald' ? `EM-${(id % 3) + 1}` : `CR-${(id % 3) + 1}`;
    this.spawnIndex = id % 3;
    this.skill = 0.38 + (id % 3) * 0.08;
    this.lane = id % 2;
  }

  setKind(kind: EnemyKind, wave = 1): void {
    this.kind = kind;
    this.team = 'crimson';
    this.demo = true;
    this.spawnIndex = this.id % ENEMY_SPAWNS.length;
    this.lane = this.id % 2;
    const hp = wave <= 1 ? 75 : wave === 2 ? 85 : 100;
    if (kind === 'scalper') {
      this.name = 'SCALPER';
      this.maxHealth = hp;
      this.height = 58;
      this.skill = 0.34;
      this.weapon = 'pistol';
    } else if (kind === 'bruiser') {
      this.name = 'BRUISER';
      this.maxHealth = hp + 15;
      this.height = 84;
      this.skill = 0.42;
      this.weapon = 'rifle';
    } else if (kind === 'sniper') {
      this.name = 'SHORTER';
      this.maxHealth = hp;
      this.height = 78;
      this.skill = 0.55;
      this.weapon = 'rail';
    } else {
      this.name = 'MARKET MAKER';
      this.maxHealth = 280;
      this.height = 110;
      this.skill = 0.48;
      this.weapon = 'm4';
    }
  }

  setDemo(on: boolean): void {
    this.demo = on;
    if (on) this.setKind(this.kind);
    else {
      this.team = this.id < 3 ? 'emerald' : 'crimson';
      this.name = this.team === 'emerald' ? `EM-${(this.id % 3) + 1}` : `CR-${(this.id % 3) + 1}`;
      this.spawnIndex = this.id % 3;
      this.lane = this.id % 2;
      this.skill = 0.38 + (this.id % 3) * 0.08;
    }
  }

  spawn(brushes: readonly Brush[]): void {
    const spots = this.demo ? ENEMY_SPAWNS : teamSpawns(this.team);
    const s = spots[this.spawnIndex]!;
    this.pos.x = s.x + randRange(-12, 12);
    this.pos.y = s.y;
    this.pos.z = s.z + randRange(-10, 10);
    this.prevPos.x = this.pos.x;
    this.prevPos.y = this.pos.y;
    this.prevPos.z = this.pos.z;
    this.vel.x = 0;
    this.vel.y = 0;
    this.vel.z = 0;
    this.health = this.maxHealth;
    this.armor = this.kind === 'bruiser' || this.kind === 'maker' ? 40 : 0;
    this.telegraph = 0;
    this.aoe = 0;
    this.alive = true;
    this.isDead = false;
    this.diedThisRound = false;
    this.droppedWeapon = null;
    this.state = 'patrol';
    this.yaw = this.team === 'emerald' ? Math.PI : 0;
    this.pitch = 0;
    this.mag = WEAPONS[this.weapon].magSize;
    this.cooldown = 0.35;
    this.reload = 0;
    this.burstLeft = 0;
    this.path.length = 0;
    this.respawn = 0;
    this.seeEnemy = false;
    this.react = 0.45;
    this.holdTimer = 0;
    this.peekTimer = 0;
    this.lastHit = 0;
    this.deathTime = 0;
    this.wasOnGround = true;
    this.landed = false;
    this.spawnProtect = SPAWN_PROTECT;
    this.targetId = -1;
    depenetrate(this.pos, this.height, PLAYER_RADIUS, brushes);
    this.onGround = probeGround(this.pos, this.height, PLAYER_RADIUS, brushes);
    this.homeX = this.pos.x;
    this.homeY = this.pos.y;
    this.homeZ = this.pos.z;
    this.fallCount = 0;
  }

  pistolStart(): void {
    this.cash = START_CASH;
    this.primary = null;
    this.secondary = 'pistol';
    this.weapon = 'pistol';
    this.diedThisRound = false;
    this.droppedWeapon = null;
  }

  resetForRound(died: boolean): void {
    this.diedThisRound = died;
    if (died && !this.demo) {
      this.primary = null;
      this.secondary = 'pistol';
      this.weapon = 'pistol';
    } else if (!this.demo) {
      this.weapon = this.primary ?? this.secondary;
    }
    this.health = this.maxHealth;
    this.armor = this.kind === 'bruiser' || this.kind === 'maker' ? 40 : 0;
    this.alive = true;
    this.isDead = false;
    this.droppedWeapon = null;
    this.mag = WEAPONS[this.weapon].magSize;
  }

  buyWeapon(id: WeaponId): boolean {
    if (!canAfford(this.cash, id)) return false;
    const def = WEAPONS[id];
    if (!def || def.slot === 3) return false;
    this.cash -= weaponPrice(id);
    if (def.slot === 1) this.primary = id;
    if (def.slot === 2) this.secondary = id;
    this.weapon = id;
    this.mag = def.magSize;
    return true;
  }

  autoBuy(): void {
    if (this.primary) return;
    const order: WeaponId[] = ['m4', 'rifle', 'smg', 'deagle'];
    for (const id of order) {
      if (id === 'deagle' && this.secondary === 'deagle') continue;
      if (this.buyWeapon(id)) return;
    }
  }

  applyDamage(amount: number, dirX = 0, dirZ = 0): boolean {
    if (this.isDead || !this.alive || this.spawnProtect > 0) return false;
    this.lastHit = 1.5;
    const result = applyCombatDamage(this, amount);
    if (result.killed) {
      this.state = 'dead';
      this.diedThisRound = true;
      this.droppedWeapon = this.weapon;
      this.respawn = 0;
      this.deathTime = 0;
      this.vel.x = dirX * 280;
      this.vel.z = dirZ * 280;
      this.vel.y = 96;
      return true;
    }
    if (result.applied > 0) {
      this.vel.x += dirX * 46;
      this.vel.z += dirZ * 46;
    }
    return false;
  }

  tick(
    dt: number,
    brushes: readonly Brush[],
    points: readonly Waypoint[],
    edges: readonly number[][],
    enemies: readonly EnemyRef[],
    allies: readonly Bot[],
  ): { fired: boolean; originX: number; originY: number; originZ: number; dirX: number; dirY: number; dirZ: number } | null {
    this.prevPos.x = this.pos.x;
    this.prevPos.y = this.pos.y;
    this.prevPos.z = this.pos.z;
    if (this.spawnProtect > 0) this.spawnProtect = Math.max(0, this.spawnProtect - dt);
    if (this.lastHit > 0) this.lastHit = Math.max(0, this.lastHit - dt);

    if (!this.active) {
      this.alive = false;
      return null;
    }

    if (!this.alive) {
      this.respawn -= dt;
      this.deathTime += dt;
      this.vel.x *= Math.max(0, 1 - 3.2 * dt);
      this.vel.z *= Math.max(0, 1 - 3.2 * dt);
      this.vel.y -= 800 * dt;
      this.pos.x += this.vel.x * dt;
      this.pos.z += this.vel.z * dt;
      this.pos.y = Math.max(0, this.pos.y + this.vel.y * dt);
      if (this.pos.y <= 0) this.vel.y = 0;
      clampToArena(this.pos, PLAYER_RADIUS);
      return null;
    }

    if (this.frozen) {
      this.vel.x = 0;
      this.vel.z = 0;
      this.recoverFall(brushes);
      return null;
    }

    if (this.cooldown > 0) this.cooldown -= dt;
    if (this.reload > 0) {
      this.reload -= dt;
      if (this.reload <= 0) {
        this.mag = WEAPONS[this.weapon].magSize;
        this.reload = 0;
      }
    }
    if (this.burstWait > 0) this.burstWait -= dt;
    this.think -= dt;
    this.strafeTimer -= dt;
    if (this.holdTimer > 0) this.holdTimer -= dt;
    if (this.peekTimer > 0) this.peekTimer -= dt;

    const eyeY = this.pos.y + STAND_EYE;
    const target = this.pickTarget(enemies, brushes, eyeY);
    this.seeEnemy = !!target && losClear(
      this.pos.x,
      eyeY,
      this.pos.z,
      target.x,
      target.y + target.eye,
      target.z,
      brushes,
    );

    if (this.seeEnemy && target) {
      this.state = 'engage';
      this.lastKnownX = target.x;
      this.lastKnownZ = target.z;
      this.hasLastKnown = true;
      this.react -= dt;
      this.holdTimer = 0;
      this.targetId = target.id;
      this.targetKind = target.kind;
    } else if (this.hasLastKnown) {
      this.react = 0.45;
      this.state = this.peekTimer > 0 ? 'peek' : 'hunt';
    } else if (this.holdTimer > 0) {
      this.state = 'hold';
    } else {
      this.state = 'patrol';
    }

    if (this.think <= 0) {
      this.think = 0.24 + rand() * 0.18;
      this.repath(points, edges);
    }

    let wishx = 0;
    let wishz = 0;
    const speed = this.kind === 'scalper' ? 260 : this.kind === 'maker' ? 120 : this.weapon === 'pistol' ? 200 : 182;
    const spdNow = hypot2(this.vel.x, this.vel.z);
    const aim = target ?? (this.hasLastKnown ? { x: this.lastKnownX, y: 0, z: this.lastKnownZ, eye: STAND_EYE } : null);

    if (this.state === 'engage' && aim) {
      const dx = aim.x - this.pos.x;
      const dz = aim.z - this.pos.z;
      const dist = hypot2(dx, dz) || 1;
      this.yaw = approachAngle(this.yaw, Math.atan2(-dx, -dz), 6.8 * dt);
      const dy = aim.y + aim.eye - eyeY;
      this.pitch = approachAngle(this.pitch, Math.atan2(dy, dist), 5.2 * dt);

      const readyToFire = this.seeEnemy && this.react <= 0 && this.reload <= 0 && this.burstWait <= 0;
      if (readyToFire && spdNow > 26) {
        this.vel.x *= Math.max(0, 1 - 14 * dt);
        this.vel.z *= Math.max(0, 1 - 14 * dt);
      } else {
        if (this.strafeTimer <= 0) {
          this.strafeDir = rand() > 0.5 ? 1 : -1;
          this.strafeTimer = 0.28 + rand() * 0.36;
        }
        const rx = Math.cos(this.yaw);
        const rz = -Math.sin(this.yaw);
        wishx = rx * this.strafeDir;
        wishz = rz * this.strafeDir;
        if (dist > 420) {
          wishx += dx / dist;
          wishz += dz / dist;
        } else if (dist < 150) {
          wishx -= dx / dist;
          wishz -= dz / dist;
        }
      }
    } else if (this.state === 'hold') {
      this.yaw = approachAngle(this.yaw, this.team === 'emerald' ? Math.PI : 0, 3.4 * dt);
      this.pitch = approachAngle(this.pitch, 0, 3 * dt);
    } else if (this.state === 'peek' && this.hasLastKnown) {
      const dx = this.lastKnownX - this.pos.x;
      const dz = this.lastKnownZ - this.pos.z;
      const dist = hypot2(dx, dz) || 1;
      this.yaw = approachAngle(this.yaw, Math.atan2(-dx, -dz), 5 * dt);
      if (this.peekTimer > 0.22) {
        wishx = dx / dist;
        wishz = dz / dist;
      }
    } else {
      this.followPath(points);
      if (this.pathIndex < this.path.length) {
        const wp = points[this.path[this.pathIndex]!]!;
        const dx = wp.x - this.pos.x;
        const dz = wp.z - this.pos.z;
        const dist = hypot2(dx, dz);
        if (dist > 8) {
          wishx = dx / dist;
          wishz = dz / dist;
          this.yaw = approachAngle(this.yaw, Math.atan2(-wishx, -wishz), 4.4 * dt);
        }
      }
      this.pitch = approachAngle(this.pitch, 0, 3 * dt);
    }

    this.applySeparation(allies);
    wishx += this.plantX;
    wishz += this.plantZ;
    const wlen = hypot2(wishx, wishz);
    if (wlen > 1e-4) {
      wishx /= wlen;
      wishz /= wlen;
    }

    const accel = this.onGround ? 8 : 3;
    this.vel.x += (wishx * speed - this.vel.x) * Math.min(1, accel * dt);
    this.vel.z += (wishz * speed - this.vel.z) * Math.min(1, accel * dt);
    if (!this.onGround) this.vel.y -= GRAVITY * dt;

    const moved = moveActor(this.pos, this.vel, dt, this.height, PLAYER_RADIUS, brushes, this.onGround);
    this.landed = !this.wasOnGround && moved.onGround;
    this.wasOnGround = moved.onGround;
    this.onGround = moved.onGround;
    this.contain(brushes);
    const traveled = hypot2(this.pos.x - this.prevPos.x, this.pos.z - this.prevPos.z);
    this.stepDistance += traveled;
    if ((this.state === 'patrol' || this.state === 'hunt' || this.state === 'peek') && traveled < 0.45) {
      this.stuckTime += dt;
      if (this.stuckTime > 0.38) {
        this.stuckTime = 0;
        this.think = 0;
        this.holdTimer = 0;
        this.strafeDir *= -1;
        this.vel.x += Math.cos(this.yaw) * this.strafeDir * 90;
        this.vel.z += -Math.sin(this.yaw) * this.strafeDir * 90;
      }
    } else {
      this.stuckTime = 0;
    }

    const fireSpeed = hypot2(this.vel.x, this.vel.z);
    if (this.state === 'engage' && this.seeEnemy && aim && this.reload <= 0 && this.react <= 0 && fireSpeed < 42) {
      return this.tryFire(aim.x, aim.y + aim.eye, aim.z);
    }
    return null;
  }

  resolveCrowd(
    allies: readonly Bot[],
    blockers: readonly EnemyRef[],
    brushes: readonly Brush[],
  ): void {
    if (!this.alive || !this.active) return;
    for (const other of allies) {
      if (other.id === this.id || !other.alive || !other.active) continue;
      separateCircles(this.pos, other.pos, PLAYER_RADIUS * 2 + 4, 0.5);
    }
    for (const enemy of blockers) {
      if (!enemy.alive) continue;
      const dummy = { x: enemy.x, z: enemy.z };
      separateCircles(this.pos, dummy, PLAYER_RADIUS * 2 + 8, 0.7);
    }
    this.contain(brushes);
  }

  contain(brushes: readonly Brush[]): void {
    clampToArena(this.pos, PLAYER_RADIUS);
    depenetrate(this.pos, this.height, PLAYER_RADIUS, brushes);
    clampToArena(this.pos, PLAYER_RADIUS);
    this.recoverFall(brushes);
    this.onGround = probeGround(this.pos, this.height, PLAYER_RADIUS, brushes);
    if (this.onGround && this.vel.y < 0) this.vel.y = 0;
  }

  recoverFall(brushes: readonly Brush[]): void {
    if (!this.alive || !this.active) return;
    if (this.pos.y >= -2 && !offPlayableMap(this.pos)) return;
    this.fallCount += 1;
    if (this.fallCount >= 2) {
      this.pos.x = this.homeX;
      this.pos.z = this.homeZ;
      this.pos.y = this.homeY + 28;
    } else {
      this.pos.y = 28;
    }
    this.vel.x = 0;
    this.vel.y = 0;
    this.vel.z = 0;
    clampToArena(this.pos, PLAYER_RADIUS);
    depenetrate(this.pos, this.height, PLAYER_RADIUS, brushes);
    clampToArena(this.pos, PLAYER_RADIUS);
    this.prevPos.x = this.pos.x;
    this.prevPos.y = this.pos.y;
    this.prevPos.z = this.pos.z;
    this.onGround = false;
  }

  private pickTarget(enemies: readonly EnemyRef[], brushes: readonly Brush[], eyeY: number): EnemyRef | null {
    let best: EnemyRef | null = null;
    let bestScore = Infinity;
    for (const enemy of enemies) {
      if (!enemy.alive) continue;
      const dist = hypot2(enemy.x - this.pos.x, enemy.z - this.pos.z);
      const visible = losClear(this.pos.x, eyeY, this.pos.z, enemy.x, enemy.y + enemy.eye, enemy.z, brushes);
      const score = dist + (visible ? 0 : 800);
      if (score < bestScore) {
        bestScore = score;
        best = enemy;
      }
    }
    return best;
  }

  private applySeparation(allies: readonly Bot[]): void {
    let sx = 0;
    let sz = 0;
    for (const other of allies) {
      if (other.id === this.id || !other.alive || !other.active) continue;
      const dx = this.pos.x - other.pos.x;
      const dz = this.pos.z - other.pos.z;
      const d = hypot2(dx, dz);
      if (d < 1e-3 || d > 78) continue;
      const w = (78 - d) / 78;
      sx += (dx / d) * w * 1.6;
      sz += (dz / d) * w * 1.6;
    }
    this.plantX = sx;
    this.plantZ = sz;
  }

  private tryFire(
    tx: number,
    ty: number,
    tz: number,
  ): { fired: boolean; originX: number; originY: number; originZ: number; dirX: number; dirY: number; dirZ: number } | null {
    const def = WEAPONS[this.weapon];
    if (this.mag <= 0) {
      this.reload = def.reloadTime;
      return null;
    }
    if (this.cooldown > 0) return null;
    if (this.burstWait > 0) return null;
    if (this.kind === 'sniper') {
      if (this.cooldown > 0) return null;
      if (this.telegraph <= 0) {
        this.telegraph = 0.8;
        return null;
      }
      this.telegraph -= 0.016;
      if (this.telegraph > 0) return null;
    }
    if (this.burstLeft <= 0) {
      this.burstLeft = this.kind === 'bruiser' ? 4 : this.weapon === 'pistol' || this.kind === 'sniper' ? 1 : 3 + ((rand() * 3) | 0);
      this.burstWait = 0;
    }

    const ox = this.pos.x;
    const oy = this.pos.y + STAND_EYE;
    const oz = this.pos.z;
    let dx = tx - ox;
    let dy = ty - oy;
    let dz = tz - oz;
    const dist = Math.sqrt(dx * dx + dy * dy + dz * dz) || 1;
    dx /= dist;
    dy /= dist;
    dz /= dist;

    const yawErr = Math.abs(angDelta(this.yaw, Math.atan2(-(tx - ox), -(tz - oz))));
    if (yawErr > 0.18) return null;

    const spread = 4 * (Math.PI / 180);
    dx += (rand() * 2 - 1) * spread;
    dy += (rand() * 2 - 1) * spread * 0.7;
    dz += (rand() * 2 - 1) * spread;
    const inv = 1 / Math.sqrt(dx * dx + dy * dy + dz * dz);
    dx *= inv;
    dy *= inv;
    dz *= inv;

    this.mag -= 1;
    this.burstLeft -= 1;
    this.cooldown = this.kind === 'sniper' ? 2.5 : this.kind === 'maker' ? 0.16 : def.fireInterval;
    this.spawnProtect = 0;
    if (this.burstLeft <= 0) this.burstWait = this.kind === 'sniper' ? 2.5 : 0.24 + rand() * 0.3;
    if (this.mag <= 0) this.reload = def.reloadTime;

    return { fired: true, originX: ox, originY: oy, originZ: oz, dirX: dx, dirY: dy, dirZ: dz };
  }

  private repath(points: readonly Waypoint[], edges: readonly number[][]): void {
    const start = nearestWaypoint(points, this.pos.x, this.pos.z);
    let goal = start;
    if (this.state === 'engage' || this.state === 'hold') return;
    if (this.state === 'hunt' && this.hasLastKnown) {
      goal = nearestWaypoint(points, this.lastKnownX, this.lastKnownZ);
      const dx = this.pos.x - this.lastKnownX;
      const dz = this.pos.z - this.lastKnownZ;
      if (dx * dx + dz * dz < 140 * 140) {
        this.peekTimer = 0.55;
        this.state = 'peek';
        return;
      }
    } else if (this.state === 'peek') {
      return;
    } else {
      const goals = this.demo
        ? DEMO_GOALS
        : (this.team === 'emerald' ? EMERALD_GOALS : CRIMSON_GOALS)[this.lane]!;
      goal = goals[(rand() * goals.length) | 0]!;
      const nearSpawn = this.team === 'emerald' ? this.pos.z < -400 : this.pos.z > 400;
      if (!nearSpawn && rand() < 0.22) {
        this.holdTimer = 0.45 + rand() * 0.7;
        this.state = 'hold';
        this.path.length = 0;
        return;
      }
    }
    this.path.length = 0;
    findPath(points, edges, start, goal, this.path);
    this.pathIndex = this.path.length > 1 ? 1 : 0;
  }

  private followPath(points: readonly Waypoint[]): void {
    if (this.pathIndex >= this.path.length) return;
    const wp = points[this.path[this.pathIndex]!]!;
    const dx = wp.x - this.pos.x;
    const dz = wp.z - this.pos.z;
    if (dx * dx + dz * dz < 36 * 36) this.pathIndex += 1;
  }
}
