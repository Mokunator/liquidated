import * as THREE from 'three';
import { DEFAULT_COSMETICS, VISOR_COLORS, type Cosmetics } from '../../net/protocol.ts';
import { alloy, joint, luminous } from '../engine/geometry.ts';
import { clamp, damp, lerp } from '../engine/math.ts';
import type { EnemyKind, WeaponId } from '../types.ts';
import { WeaponMount } from '../weapons/mount.ts';
import { buildArm, grip } from './arms.ts';
import { carrier, helmet, kitFor, leg, type Leg } from './armor.ts';

export const CHARACTER_HEIGHT = 1.855;
export const CHARACTER_WORLD_SCALE = 72 / CHARACTER_HEIGHT;
const STANCE = 0.901;
const signals: Record<EnemyKind, number> = {
  scalper: 0xff2746, bruiser: 0xffb627, sniper: 0x55e5ff, maker: 0xff662e,
};

export function createCharacter(seed: number, weapon: WeaponId, accent?: number,
  cosmetics: Cosmetics = DEFAULT_COSMETICS, kind?: EnemyKind) {
  const body = alloy(cosmetics.armor === 'carbon' ? 0.44 : 0.63, 0.23);
  const emission = luminous();
  const kit = kitFor(cosmetics, kind ? signals[kind] : accent ?? VISOR_COLORS[cosmetics.visor], body, emission, kind);
  const root = new THREE.Group();
  root.name = kind ?? 'agent';
  const hips = joint(root, 'pelvis', 0, STANCE);
  const torso = joint(hips, 'spine');
  carrier(torso, hips, kit);
  const head = helmet(torso, kit);
  const left = leg(hips, 1, kit), right = leg(hips, -1, kit);
  const lArm = buildArm(torso, -1, body, kit.suit, kit.stripe, kit.trim, kit.heavy);
  const rArm = buildArm(torso, 1, body, kit.suit, kit.shell, kit.stripe, kit.heavy);
  const gear = new WeaponMount(weapon, !kind);
  torso.add(gear.root);
  const rig = {
    root, hips, torso, head, left, right, lArm, rArm, gear, body, kind,
    cycle: seed * 2.37, land: 0, aim: 0, speed: 0, recoil: 0, hitFlash: 0, hitHead: false,
  };
  if (!kind) {
    root.traverse(obj => { if (obj instanceof THREE.Mesh) obj.castShadow = true; });
    animateLobbyIdle(rig, 0);
  }
  return rig;
}

export type CharacterRig = ReturnType<typeof createCharacter>;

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

export function animateCharacter(
  rig: CharacterRig, speed: number, grounded: boolean, dt: number, aiming: boolean,
  strafe = 0, pitch = 0, velY = 0, crouch = 0, deathTime = 0,
): void {
  const run = rig.speed = damp(rig.speed, grounded ? Math.min(1, speed / 215) : 0, 15, dt);
  const aim = rig.aim = damp(rig.aim, aiming ? 1 : 0, 13, dt);
  rig.land = Math.max(0, rig.land - dt * 6.5);
  rig.recoil = Math.max(0, rig.recoil - dt * 10);
  rig.cycle += dt * (1.75 + run * 11.1);
  const swing = Math.sin(rig.cycle), stride = Math.min(1, speed / 180);
  const lean = clamp(strafe / 184, -1, 1);
  const t = Math.min(1, deathTime / 0.54);
  const fall = t * t * (3 - 2 * t);
  const bend = crouch + rig.land * 0.48 + (grounded ? 0 : velY > 0 ? 0.75 : 0.28);
  const breath = Math.sin(rig.cycle * 0.73) * 0.006;
  gait(rig.left, 1, swing, run, lean, bend, fall);
  gait(rig.right, -1, swing, run, lean, bend, fall);
  rig.hips.position.y = STANCE - (0.021 + 0.048 * swing * swing) * run - bend * 0.16 - fall * 0.744;
  rig.hips.rotation.set(-fall * 1.43, swing * run * 0.094, 0.34 * fall);
  rig.torso.position.y = breath;
  rig.torso.rotation.set(0.018 + stride * 0.132 + bend * 0.13 - pitch * 0.39 + Math.sin(t * Math.PI) * 0.41
    - rig.hitFlash * 1.53, -rig.hips.rotation.y, -lean * 0.126);
  rig.head.rotation.set(-pitch * 0.61 - stride * 0.12, 0, lean * 0.034);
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
  poseWeapon(rig, 0, 0, check, breath * 0.57);
}

export function markLanding(rig: CharacterRig): void { rig.land = 1; }
