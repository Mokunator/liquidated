import { TICK_DT } from '../constants.ts';
import type { Player } from '../entities/player.ts';
import type { WeaponId, World } from '../types.ts';
import type { InputMsg, SelfSnap } from '../../net/protocol.ts';
import { damp } from './math.ts';
import { weaponSpread } from '../weapons/weapons.ts';

const forward = { x: 0, y: 0, z: 0 };
const right = { x: 0, y: 0, z: 0 };

/** Reused per simulation. No raycasts, damage or presentation during replay. */
export class ArenaStep {
  yaw = 0;
  pitch = 0;
  spread = 0;

  run(p: Player, cmd: InputMsg, world: World, now: number, playing: boolean, combat = playing): boolean {
    if (!p.alive) return false;
    p.yaw = cmd.yaw;
    p.pitch = cmd.pitch;
    if (!playing) return false;
    if (cmd.slot) {
      const next = p.slotWeapon(cmd.slot);
      if (next) p.switchTo(next);
    }
    // No client-selected movement constants or dt. Analog stick magnitude is
    // preserved, but diagonal input never buys extra speed.
    p.tickMove(TICK_DT, cmd.mx, cmd.mz, cmd.walk, cmd.crouch, cmd.jump, world, forward, right,
      false, Math.min(1, Math.hypot(cmd.mx, cmd.mz)));
    const def = p.def, st = p.state;
    const blade = def.id === 'knife';
    p.ads = damp(p.ads, cmd.ads && !blade && !st.reload ? 1 : 0, 19, TICK_DT);
    p.tickWeapons(TICK_DT, now);
    if (cmd.reload || !blade && !st.mag && st.cooldown <= 0) p.tryReload();
    if (!combat || !cmd.fire || p.switchTimer > 0 || st.cooldown > 0 || st.reload > 0 || (!blade && !st.mag)) return false;
    p.spawnProtect = 0;
    this.yaw = p.yaw + p.punchY;
    this.pitch = p.pitch + p.punchP;
    this.spread = weaponSpread(def, p.speed, def.maxSpeed, p.onGround, p.crouching, st.sprayIndex, p.ads);
    st.cooldown = blade && cmd.ads ? 0.65 : def.fireInterval;
    st.lastFire = now;
    if (!blade) {
      st.mag--;
      const kick = def.pattern[Math.min(st.sprayIndex++, def.pattern.length - 1)]!;
      p.punchP += kick.p * def.punchScale * 0.012;
      p.punchY += kick.y * def.punchScale * 0.012;
    }
    return true;
  }
}

/** Capture the whole predicted state, including the timers of holstered guns.
 * An empty slot is null, so a client never predicts a switch to a gun it lacks. */
export function capturePlayer(f: SelfSnap, p: Player): void {
  f.x = p.pos.x; f.y = p.pos.y; f.z = p.pos.z;
  f.vx = p.vel.x; f.vy = p.vel.y; f.vz = p.vel.z;
  f.yaw = p.yaw; f.pitch = p.pitch;
  f.punchY = p.punchY; f.punchP = p.punchP;
  f.height = p.height; f.eye = p.eye;
  f.onGround = p.onGround; f.crouching = p.crouching;
  f.alive = p.alive; f.health = p.health; f.armor = p.armor;
  f.respawn = p.respawn; f.spawnProtect = p.spawnProtect;
  f.ads = p.ads; f.switchTimer = p.switchTimer;
  f.slide = p.slide; f.slideCool = p.slideCool; f.crouchHeld = p.crouchHeld;
  f.speedy = p.speedy; f.double = p.double;
  f.primary = p.primary && p.owned[p.primary] ? p.primary : null;
  f.secondary = p.owned[p.secondary] ? p.secondary : null;
  f.stash = p.stash;
  f.weapon = p.weapon;
  if (f.primary) Object.assign(f.guns[0]!, p.weapons[f.primary]);
  if (f.secondary) Object.assign(f.guns[1]!, p.weapons[f.secondary]);
  Object.assign(f.guns[2]!, p.weapons.knife);
}

export function restorePlayer(p: Player, f: SelfSnap): void {
  p.pos.x = p.prevPos.x = f.x; p.pos.y = p.prevPos.y = f.y; p.pos.z = p.prevPos.z = f.z;
  p.vel.x = f.vx; p.vel.y = f.vy; p.vel.z = f.vz;
  p.yaw = f.yaw; p.pitch = f.pitch;
  p.punchY = f.punchY; p.punchP = f.punchP;
  p.height = f.height; p.eye = f.eye;
  p.onGround = f.onGround; p.crouching = f.crouching;
  p.alive = f.alive; p.isDead = !f.alive;
  p.health = f.health; p.armor = f.armor;
  p.respawn = f.respawn; p.spawnProtect = f.spawnProtect;
  p.ads = f.ads; p.switchTimer = f.switchTimer;
  p.slide = f.slide; p.slideCool = f.slideCool; p.crouchHeld = f.crouchHeld;
  p.speedy = f.speedy; p.double = f.double;
  // A crate or a Gun Game promotion can change what is carried mid-life.
  own(p, p.primary, f.primary);
  own(p, p.secondary, f.secondary);
  p.primary = f.primary;
  if (f.secondary) p.secondary = f.secondary;
  p.stash = f.stash;
  p.weapon = f.weapon;
  if (f.primary) Object.assign(p.weapons[f.primary], f.guns[0]);
  if (f.secondary) Object.assign(p.weapons[f.secondary], f.guns[1]);
  Object.assign(p.weapons.knife, f.guns[2]);
}

function own(p: Player, before: WeaponId | null, after: WeaponId | null): void {
  if (before && before !== after) p.owned[before] = false;
  if (after) p.owned[after] = true;
}
