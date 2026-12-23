import * as THREE from 'three';
import { defaultOutfit, type Outfit } from '../cosmetics/catalog.ts';
import { alloy, fabric, joint, luminous, type FabricMaterial } from '../engine/geometry.ts';
import { clamp, damp, lerp } from '../engine/math.ts';
import type { EnemyKind, WeaponId } from '../types.ts';
import { WeaponMount } from '../weapons/mount.ts';
import { buildArm, grip, type Arm, type ArmStyle } from './arms.ts';
import { belt, combatBoot, greave, headJoint, helmet, kitFor, legJoints, plates, type Headgear, type Leg, type PlateFinish } from './armor.ts';
import { armStyle, dressArms, dressBack, dressHead, dressLegs, dressTorso, type Wearer } from './wardrobe.ts';

export const CHARACTER_HEIGHT = 1.855;
export const CHARACTER_WORLD_SCALE = 72 / CHARACTER_HEIGHT;
const STANCE = 0.901;
const HOSTILES: Record<EnemyKind, [finish: PlateFinish, headgear: Headgear, light: number]> = {
  scout: ['carbon', 'cyber', 0xff2746], heavy: ['carbon', 'helmet', 0xffb627],
  sniper: ['obsidian', 'hood', 0x55e5ff], warden: ['obsidian', 'cyber', 0xff662e],
};

export interface CharacterRig {
  root: THREE.Group;
  hips: THREE.Group;
  torso: THREE.Group;
  head: THREE.Group;
  left: Leg;
  right: Leg;
  lArm: Arm;
  rArm: Arm;
  gear: WeaponMount;
  body: THREE.MeshStandardMaterial;
  /** Players only: a rim of team colour. */
  rim: FabricMaterial['rim'] | null;
  sleeve: ArmStyle['sleeve'];
  /** A cape, or anything else that trails behind. */
  cloak: THREE.Group | null;
  kind?: EnemyKind;
  cycle: number;
  land: number;
  aim: number;
  speed: number;
  recoil: number;
  slide: number;
  hitFlash: number;
  hitHead: boolean;
}

function skeleton(name: string) {
  const root = new THREE.Group();
  root.name = name;
  const hips = joint(root, 'pelvis', 0, STANCE);
  return { root, hips, torso: joint(hips, 'spine') };
}

const REST = { land: 0, aim: 0, speed: 0, recoil: 0, slide: 0, hitFlash: 0, hitHead: false };

/** One of the Gauntlet's hostiles, in the first version's armour. */
export function createHostile(seed: number, weapon: WeaponId, kind: EnemyKind): CharacterRig {
  const [finish, headgear, light] = HOSTILES[kind];
  const body = alloy(finish === 'carbon' ? 0.44 : 0.63, 0.23), emission = luminous();
  const kit = kitFor(finish, headgear, light, body, emission, kind);
  const { root, hips, torso } = skeleton(kind);
  plates(torso, kit);
  belt(hips, kit);
  const head = headJoint(torso);
  helmet(head, kit);
  const [left, right] = [1, -1].map(s => {
    const limb = legJoints(hips, s);
    greave(limb, s, kit);
    combatBoot(limb, kit);
    return limb;
  }) as [Leg, Leg];
  const lArm = buildArm(torso, -1, body, kit.suit, kit.stripe, kit.trim, kit.heavy);
  const rArm = buildArm(torso, 1, body, kit.suit, kit.shell, kit.stripe, kit.heavy);
  const gear = new WeaponMount(weapon, false);
  torso.add(gear.root);
  return { root, hips, torso, head, left, right, lArm, rArm, gear, body, rim: null, sleeve: 'plate', cloak: null, kind, cycle: seed * 2.37, ...REST };
}

/** A player, dressed. The default gun is the close-up model, for the lobby and the shop. */
export function createCharacter(seed: number, weapon: WeaponId, outfit: Outfit = defaultOutfit(),
  gear = new WeaponMount(weapon, true, outfit.skins[weapon])): CharacterRig {
  const body = fabric(), wearer: Wearer = { outfit, body, emission: luminous() };
  const { root, hips, torso } = skeleton('agent');
  dressTorso(torso, wearer);
  const head = dressHead(torso, wearer);
  const [left, right] = dressLegs(hips, wearer), [lArm, rArm] = dressArms(torso, wearer);
  const cloak = dressBack(torso, wearer) ?? null;
  torso.add(gear.root);
  const rig: CharacterRig = { root, hips, torso, head, left, right, lArm, rArm, gear, body, rim: body.rim, sleeve: armStyle(outfit).sleeve, cloak, cycle: seed * 2.37, ...REST };
  root.traverse(obj => { if (obj instanceof THREE.Mesh) obj.castShadow = true; });
  animateLobbyIdle(rig, 0);
  return rig;
}

function poseWeapon(rig: CharacterRig, aim: number, pitch: number, check: number, bob: number): void {
  const { gear, rArm, lArm, recoil } = rig;
  const gun = gear.root;
  const reach = gear.sidearm ? 0.44 : 0.281;
  gun.position.set(
    lerp(-0.088, gear.sidearm ? -0.022 : -0.112, aim),
    lerp(0.311, 0.493, aim) + bob + check * 0.101 + recoil * 0.018,
    lerp(0.293, reach, aim) - recoil * 0.048 + check * 0.042,
  );
  // +Z is forward for agents, -Z for the shared first-person weapon.
  gun.rotation.set(
    lerp(-0.39, pitch * 0.61 + 0.04, aim) + check * 0.52 + recoil * 0.104,
    Math.PI + lerp(1.19, 0, aim) - check * 0.17, -check * 0.58 - 0.08 * (1 - aim), 'YXZ',
  );
  grip(rArm, gun, gear.grip);
  grip(lArm, gun, gear.support);
  if (gear.flash) gear.flash.visible = recoil > 0.57;
}

function gait(limb: Leg, side: number, swing: number, run: number, strafe: number, crouch: number, fall: number): void {
  const reach = swing * side;
  const flex = 0.25 + crouch * 0.85 + 0.91 * run * Math.max(0, -reach) + fall * 0.72;
  const roll = side * (0.135 + run * 0.046) + strafe * reach * 0.33;
  limb.hip.rotation.set(-flex * 0.5 - run * reach * 0.58 + side * 0.074 - fall * 0.7,
    side * 0.088, roll);
  limb.knee.rotation.x = flex;
  limb.ankle.rotation.set(-limb.hip.rotation.x - flex + 0.24 * run * Math.max(0, -reach), side * 0.065, -roll);
}

function brace(limb: Leg, hip: number, knee: number, amount: number): void {
  limb.hip.rotation.x = lerp(limb.hip.rotation.x, hip, amount);
  limb.knee.rotation.x = lerp(limb.knee.rotation.x, knee, amount);
  limb.ankle.rotation.x = lerp(limb.ankle.rotation.x, -0.2, amount);
}

export function animateCharacter(
  rig: CharacterRig, speed: number, grounded: boolean, dt: number, aiming: boolean,
  strafe = 0, pitch = 0, velY = 0, crouch = 0, deathTime = 0, sliding = false,
): void {
  const slide = rig.slide = damp(rig.slide, sliding ? 1 : 0, 20, dt);
  const run = rig.speed = damp(rig.speed, grounded && !sliding ? Math.min(1, speed / 215) : 0, 15, dt);
  const aim = rig.aim = damp(rig.aim, aiming ? 1 : 0, 13, dt);
  rig.land = Math.max(0, rig.land - dt * 6.5);
  rig.recoil = Math.max(0, rig.recoil - dt * 10);
  rig.cycle += dt * (1.75 + run * 11.1);
  const swing = Math.sin(rig.cycle), stride = Math.min(1, speed / 180) * (1 - slide);
  const lean = clamp(strafe / 184, -1, 1);
  const t = Math.min(1, deathTime / 0.54);
  const fall = t * t * (3 - 2 * t);
  const bend = crouch * (1 - slide) + rig.land * 0.48 + (grounded ? 0 : velY > 0 ? 0.75 : 0.28);
  const breath = Math.sin(rig.cycle * 0.73) * 0.006;
  gait(rig.left, 1, swing, run, lean, bend, fall);
  gait(rig.right, -1, swing, run, lean, bend, fall);
  rig.hips.position.y = STANCE - (0.021 + 0.048 * swing * swing) * run - bend * 0.16 - fall * 0.744 - slide * 0.55 * (1 - fall);
  rig.hips.rotation.set(-fall * 1.43 - slide * 0.52 * (1 - fall), swing * run * 0.094, 0.34 * fall);
  if (slide > 0.01) {
    // One leg out in front, the other folded under.
    brace(rig.left, -1.08, 0.2, slide);
    brace(rig.right, -0.72, 1.62, slide);
  }
  rig.torso.position.y = breath;
  rig.torso.rotation.set(0.018 + stride * 0.132 + bend * 0.13 + slide * 0.62 - pitch * 0.39 + Math.sin(t * Math.PI) * 0.41
    - rig.hitFlash * 1.53, -rig.hips.rotation.y, -lean * 0.126);
  rig.head.rotation.set(-pitch * 0.61 - stride * 0.12, 0, lean * 0.034);
  if (rig.cloak) rig.cloak.rotation.set(
    0.05 + stride * (0.62 + swing * 0.07) + clamp(-velY / 420, -0.25, 0.9) + crouch * 0.42 - rig.torso.rotation.x, 0, -lean * 0.2);
  poseWeapon(rig, aim * (1 - fall), pitch, 0, swing * run * 0.027);
}

export function animateLobbyIdle(rig: CharacterRig, dt: number): void {
  rig.cycle += dt;
  const t = rig.cycle;
  const breath = Math.sin(t * 1.98) * 0.009;
  const shift = Math.sin(t * 0.63) * 0.018;
  const check = Math.max(0, Math.cos(t * 0.76 - 3.75)) ** 8;
  rig.hips.position.set(shift, STANCE, 0);
  rig.hips.rotation.y = 0.105;
  gait(rig.left, 1, 0, 0, 0, 0, 0);
  gait(rig.right, -1, 0, 0, 0, 0, 0);
  rig.left.hip.rotation.z = 0.195 - shift;
  rig.right.hip.rotation.z = -0.174 - shift;
  rig.torso.position.y = breath;
  rig.torso.rotation.set(0.019 + breath * 0.71 + check * 0.044, -0.155 + shift, -0.014 - shift);
  rig.head.rotation.set(0.025 + check * 0.29 - breath * 1.3, Math.sin(t * 0.61) * 0.117 + check * 0.2, -0.021);
  rig.cloak?.rotation.set(0.03 + Math.sin(t * 1.1) * 0.02, 0, Math.sin(t * 0.7) * 0.012);
  poseWeapon(rig, 0, 0, check, breath * 0.57);
}

export function markLanding(rig: CharacterRig): void { rig.land = 1; }
