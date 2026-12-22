import * as THREE from 'three';
import { VISOR_COLORS, type Cosmetics } from '../net/protocol.ts';
import type { WeaponId } from './types.ts';

const ARMOR_FINISH: Record<Cosmetics['armor'], { suit: number; vest: number; pants: number; helmet: number }> = {
  obsidian: { suit: 0x16191e, vest: 0x1b2420, pants: 0x12151a, helmet: 0x101318 },
  carbon: { suit: 0x2a3038, vest: 0x343c46, pants: 0x222830, helmet: 0x1c222a },
  desert: { suit: 0x8a7355, vest: 0x6e5a40, pants: 0x5c4a34, helmet: 0x6a5840 },
  arctic: { suit: 0xc5ced6, vest: 0x9aa6b0, pants: 0x8b97a1, helmet: 0xb7c2cb },
};

export interface CharacterSkin {
  name: string;
  skin: number;
  suit: number;
  vest: number;
  pants: number;
  boots: number;
  accent: number;
  helmet: number;
  visor: number;
}

export const EMERALD_SKIN: CharacterSkin = {
  name: 'Emerald',
  skin: 0xc4a07a,
  suit: 0x16191e,
  vest: 0x1b2420,
  pants: 0x12151a,
  boots: 0x0b0d10,
  accent: 0x00e676,
  helmet: 0x101318,
  visor: 0x00e676,
};

export const CRIMSON_SKIN: CharacterSkin = {
  name: 'Crimson',
  skin: 0xb89272,
  suit: 0x2a3038,
  vest: 0x3a2428,
  pants: 0x222830,
  boots: 0x12151a,
  accent: 0xff3b4a,
  helmet: 0x1c222a,
  visor: 0xff3b4a,
};

export const CHARACTER_SKINS: CharacterSkin[] = [EMERALD_SKIN, CRIMSON_SKIN];
export const CHARACTER_HEIGHT = 1.85;
export const CHARACTER_WORLD_SCALE = 72 / CHARACTER_HEIGHT;

const HIP_Y = 0.85;

export interface CharacterRig {
  root: THREE.Group;
  hips: THREE.Group;
  torso: THREE.Group;
  head: THREE.Group;
  legL: THREE.Group;
  legR: THREE.Group;
  kneeL: THREE.Group;
  kneeR: THREE.Group;
  armL: THREE.Group;
  armR: THREE.Group;
  elbowL: THREE.Group;
  elbowR: THREE.Group;
  handL: THREE.Group;
  handR: THREE.Group;
  weapon: THREE.Group;
  weaponGuard: THREE.Object3D;
  weaponKind: 'rifle' | 'pistol';
  cycle: number;
  land: number;
  death: number;
  hitFlash: number;
  hitHead: boolean;
}

function lambert(color: number): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({ color, metalness: 0.18, roughness: 0.62, emissive: 0x000000 });
}

function mesh(
  geo: THREE.BufferGeometry,
  color: number,
  x: number,
  y: number,
  z: number,
): THREE.Mesh {
  const m = new THREE.Mesh(geo, lambert(color));
  m.position.set(x, y, z);
  m.castShadow = true;
  m.receiveShadow = true;
  return m;
}

function box(
  w: number,
  h: number,
  d: number,
  color: number,
  x: number,
  y: number,
  z: number,
): THREE.Mesh {
  return mesh(new THREE.BoxGeometry(w, h, d), color, x, y, z);
}

function holdKind(weapon: WeaponId): 'rifle' | 'pistol' {
  return weapon === 'pistol' || weapon === 'deagle' || weapon === 'g18' ? 'pistol' : 'rifle';
}

function buildHeldWeapon(weapon: WeaponId, gun: THREE.Group, weaponGuard: THREE.Object3D): void {
  if (weapon === 'm4') {
    gun.add(box(0.04, 0.05, 0.14, 0x2a3034, 0, 0.012, -0.07));
    gun.add(box(0.048, 0.066, 0.46, 0x2c3338, 0, 0.02, 0.16));
    gun.add(box(0.042, 0.12, 0.055, 0x2a2e28, 0, -0.055, 0.01));
    gun.add(box(0.044, 0.05, 0.2, 0x1c2226, 0, 0.006, 0.24));
    gun.add(box(0.028, 0.028, 0.16, 0x3a4248, 0, 0.018, 0.42));
    weaponGuard.position.set(0, 0.0, 0.24);
    return;
  }
  if (weapon === 'smg' || weapon === 'needle' || weapon === 'mpx') {
    gun.add(box(0.038, 0.046, 0.1, 0x2a2e32, 0, 0.01, -0.05));
    gun.add(box(0.044, 0.058, 0.28, 0x24282c, 0, 0.018, 0.1));
    gun.add(box(0.034, 0.16, 0.048, 0x2a2e32, 0, -0.07, 0.0));
    gun.add(box(0.03, 0.03, 0.12, 0x3a4046, 0, 0.016, 0.26));
    weaponGuard.position.set(0, 0.0, 0.14);
    return;
  }
  if (weapon === 'deagle') {
    gun.add(box(0.05, 0.078, 0.3, 0x4a5258, 0, 0.024, 0.12));
    gun.add(box(0.042, 0.13, 0.058, 0x2c2622, 0, -0.055, 0.02));
    gun.add(box(0.03, 0.03, 0.08, 0x9aa3ab, 0, 0.02, 0.28));
    weaponGuard.position.set(0, 0.0, 0.18);
    return;
  }
  if (weapon === 'pistol') {
    gun.add(box(0.045, 0.07, 0.26, 0x22262a, 0, 0.02, 0.1));
    gun.add(box(0.04, 0.12, 0.055, 0x1a1c1e, 0, -0.05, 0.01));
    weaponGuard.position.set(0, 0.0, 0.16);
    return;
  }
  if (weapon === 'knife') {
    gun.add(box(0.018, 0.03, 0.28, 0xc5ced6, 0, 0.02, 0.14));
    gun.add(box(0.03, 0.04, 0.08, 0x2c2622, 0, 0.0, -0.02));
    weaponGuard.position.set(0, 0.0, 0.1);
    return;
  }
  gun.add(box(0.042, 0.055, 0.16, 0x2a241c, 0, 0.015, -0.08));
  gun.add(box(0.05, 0.07, 0.5, 0x1c1e20, 0, 0.02, 0.18));
  gun.add(box(0.045, 0.14, 0.06, 0x3a3328, 0, -0.06, 0.02));
  gun.add(box(0.046, 0.055, 0.16, 0x6a4a2a, 0, 0.005, 0.22));
  weaponGuard.position.set(0, 0.0, 0.22);
}

export function createCharacter(
  skinIndex: number,
  weapon: WeaponId,
  accent?: number,
  cosmetics?: Cosmetics,
): CharacterRig {
  const base = CHARACTER_SKINS[skinIndex % CHARACTER_SKINS.length]!;
  const skin = accent === undefined ? { ...base } : { ...base, accent, visor: accent };
  if (cosmetics) {
    const finish = ARMOR_FINISH[cosmetics.armor];
    skin.suit = finish.suit;
    skin.vest = finish.vest;
    skin.pants = finish.pants;
    skin.helmet = finish.helmet;
    skin.visor = VISOR_COLORS[cosmetics.visor];
    skin.accent = VISOR_COLORS[cosmetics.visor];
  }
  const root = new THREE.Group();
  const hips = new THREE.Group();
  hips.position.y = HIP_Y;
  root.add(hips);
  hips.add(box(0.34, 0.16, 0.2, skin.pants, 0, 0, 0));

  const makeLeg = (x: number): { leg: THREE.Group; knee: THREE.Group } => {
    const leg = new THREE.Group();
    leg.position.set(x, 0, 0);
    leg.add(box(0.13, 0.4, 0.14, skin.pants, 0, -0.2, 0));
    const knee = new THREE.Group();
    knee.position.set(0, -0.4, 0);
    knee.add(box(0.135, 0.08, 0.15, skin.accent, 0, 0, 0.01));
    knee.add(box(0.12, 0.34, 0.13, skin.pants, 0, -0.16, 0.01));
    knee.add(box(0.14, 0.12, 0.24, skin.boots, 0, -0.39, 0.04));
    leg.add(knee);
    hips.add(leg);
    return { leg, knee };
  };
  const left = makeLeg(-0.125);
  const right = makeLeg(0.125);

  const torso = new THREE.Group();
  torso.position.y = 0;
  hips.add(torso);
  torso.add(box(0.36, 0.6, 0.22, skin.suit, 0, 0.3, 0));
  torso.add(box(0.4, 0.42, 0.26, skin.vest, 0, 0.34, 0.01));
  torso.add(box(0.14, 0.1, 0.1, skin.accent, -0.2, 0.52, 0.01));
  torso.add(box(0.14, 0.1, 0.1, skin.accent, 0.2, 0.52, 0.01));
  torso.add(box(0.12, 0.1, 0.06, skin.accent, -0.1, 0.36, 0.14));
  torso.add(box(0.12, 0.1, 0.06, skin.accent, 0.1, 0.36, 0.14));
  torso.add(box(0.34, 0.06, 0.24, 0x1a1c1e, 0, 0.04, 0.01));

  const makeArm = (x: number): { arm: THREE.Group; elbow: THREE.Group; hand: THREE.Group } => {
    const arm = new THREE.Group();
    arm.position.set(x, 0.52, 0);
    arm.add(box(0.11, 0.34, 0.11, skin.suit, 0, -0.17, 0));
    const elbow = new THREE.Group();
    elbow.position.set(0, -0.34, 0);
    elbow.add(box(0.1, 0.32, 0.1, skin.suit, 0, -0.16, 0));
    const hand = new THREE.Group();
    hand.position.set(0, -0.34, 0);
    hand.add(box(0.09, 0.08, 0.1, 0x1c2226, 0, -0.02, 0.01));
    elbow.add(hand);
    arm.add(elbow);
    torso.add(arm);
    return { arm, elbow, hand };
  };
  const armLeft = makeArm(-0.23);
  const armRight = makeArm(0.23);

  const head = new THREE.Group();
  head.position.y = 0.6;
  torso.add(head);
  head.add(box(0.12, 0.1, 0.12, skin.skin, 0, 0.05, 0));
  head.add(box(0.2, 0.2, 0.2, skin.skin, 0, 0.19, 0));
  const headgear = cosmetics?.headgear ?? 'helmet';
  if (headgear === 'hood') {
    head.add(box(0.24, 0.22, 0.24, skin.suit, 0, 0.24, -0.01));
  } else if (headgear === 'cyber') {
    head.add(box(0.22, 0.08, 0.22, skin.helmet, 0, 0.3, 0));
  } else {
    head.add(box(0.23, 0.12, 0.23, skin.helmet, 0, 0.29, 0));
    head.add(box(0.24, 0.06, 0.16, skin.helmet, 0, 0.37, -0.02));
  }
  const visor = new THREE.Mesh(
    new THREE.BoxGeometry(headgear === 'cyber' ? 0.22 : 0.2, headgear === 'cyber' ? 0.1 : 0.06, 0.03),
    new THREE.MeshBasicMaterial({ color: skin.visor }),
  );
  visor.position.set(0, 0.2, 0.11);
  head.add(visor);

  const gun = new THREE.Group();
  const weaponGuard = new THREE.Object3D();
  const kind = holdKind(weapon);
  buildHeldWeapon(weapon, gun, weaponGuard);
  gun.add(weaponGuard);
  armRight.hand.add(gun);
  gun.position.set(0.0, -0.035, 0.02);
  holdWeapon(root, armRight.arm, armRight.elbow, armRight.hand, armLeft.arm, armLeft.elbow, armLeft.hand, gun, weaponGuard, kind, false, 0);

  const rig: CharacterRig = {
    root,
    hips,
    torso,
    head,
    legL: left.leg,
    legR: right.leg,
    kneeL: left.knee,
    kneeR: right.knee,
    armL: armLeft.arm,
    armR: armRight.arm,
    elbowL: armLeft.elbow,
    elbowR: armRight.elbow,
    handL: armLeft.hand,
    handR: armRight.hand,
    weapon: gun,
    weaponGuard,
    weaponKind: kind,
    cycle: skinIndex * 0.7,
    land: 0,
    death: 0,
    hitFlash: 0,
    hitHead: false,
  };
  root.userData.rig = rig;
  return rig;
}

const _ikShoulder = new THREE.Vector3();
const _ikHold = new THREE.Vector3();
const _ikElbow = new THREE.Vector3();
const _ikDir = new THREE.Vector3();
const _ikPole = new THREE.Vector3();
const _ikPoleHint = new THREE.Vector3();
const _ikParentQ = new THREE.Quaternion();
const _ikLocalDir = new THREE.Vector3();
const _rightHold = new THREE.Vector3();
const _rightPole = new THREE.Vector3();
const _negY = new THREE.Vector3(0, -1, 0);
const UPPER_LEN = 0.34;
const FORE_LEN = 0.34;

function aimBoneNegY(bone: THREE.Object3D, worldTarget: THREE.Vector3): void {
  const parent = bone.parent;
  if (!parent) return;
  parent.updateWorldMatrix(true, false);
  bone.getWorldPosition(_ikShoulder);
  _ikDir.copy(worldTarget).sub(_ikShoulder);
  if (_ikDir.lengthSq() < 1e-8) return;
  _ikDir.normalize();
  parent.getWorldQuaternion(_ikParentQ);
  _ikLocalDir.copy(_ikDir).applyQuaternion(_ikParentQ.invert());
  bone.quaternion.setFromUnitVectors(_negY, _ikLocalDir);
}

function solveArm(
  arm: THREE.Group,
  elbow: THREE.Group,
  hand: THREE.Group,
  target: THREE.Vector3,
  pole: THREE.Vector3,
): void {
  arm.updateWorldMatrix(true, true);
  _ikHold.copy(target);
  arm.getWorldPosition(_ikShoulder);
  _ikDir.copy(_ikHold).sub(_ikShoulder);
  let dist = _ikDir.length();
  if (dist < 1e-5) return;
  const maxDist = UPPER_LEN + FORE_LEN - 0.002;
  const minDist = Math.abs(UPPER_LEN - FORE_LEN) + 0.002;
  dist = Math.min(maxDist, Math.max(minDist, dist));
  _ikDir.normalize();
  const along = (UPPER_LEN * UPPER_LEN - FORE_LEN * FORE_LEN + dist * dist) / (2 * dist);
  const height = Math.sqrt(Math.max(0, UPPER_LEN * UPPER_LEN - along * along));
  _ikElbow.copy(_ikShoulder).addScaledVector(_ikDir, along);
  _ikPole.copy(pole).sub(_ikElbow);
  _ikPole.addScaledVector(_ikDir, -_ikPole.dot(_ikDir));
  if (_ikPole.lengthSq() < 1e-8) _ikPole.set(0, -1, 0);
  _ikPole.normalize();
  _ikElbow.addScaledVector(_ikPole, height);
  aimBoneNegY(arm, _ikElbow);
  arm.updateWorldMatrix(true, true);
  aimBoneNegY(elbow, _ikHold);
  elbow.updateWorldMatrix(true, true);
  hand.rotation.set(0.04, 0, 0);
}

function holdWeapon(
  root: THREE.Object3D,
  armR: THREE.Group,
  elbowR: THREE.Group,
  handR: THREE.Group,
  armL: THREE.Group,
  elbowL: THREE.Group,
  handL: THREE.Group,
  weapon: THREE.Group,
  guard: THREE.Object3D,
  kind: 'rifle' | 'pistol',
  aiming: boolean,
  pitch: number,
  relaxed = false,
): void {
  root.updateWorldMatrix(true, true);
  const reach = kind === 'rifle' ? (relaxed ? 0.26 : 0.34) : relaxed ? 0.24 : 0.3;
  _rightHold.set(relaxed ? 0.08 : 0.15, (relaxed ? 1.16 : 1.23) + pitch * 0.1 + (aiming ? 0.01 : 0), reach);
  root.localToWorld(_rightHold);
  _rightPole.set(0.48, 1.1, 0.04);
  root.localToWorld(_rightPole);
  solveArm(armR, elbowR, handR, _rightHold, _rightPole);
  handR.rotation.set(0.05, 0.02, 0);
  alignWeapon(root, handR, weapon);
  weapon.rotateX((aiming ? -0.03 : 0.01) - pitch * 0.16);
  if (relaxed) weapon.rotateY(-0.42);
  guard.getWorldPosition(_ikHold);
  _ikPoleHint.set(-0.48, 1.12, 0.1);
  root.localToWorld(_ikPoleHint);
  solveArm(armL, elbowL, handL, _ikHold, _ikPoleHint);
  handL.rotation.set(0.08, -0.16, 0.04);
}

const _handQ = new THREE.Quaternion();
const _rootQ = new THREE.Quaternion();

function alignWeapon(root: THREE.Object3D, hand: THREE.Object3D, weapon: THREE.Object3D): void {
  root.updateWorldMatrix(true, true);
  hand.getWorldQuaternion(_handQ);
  root.getWorldQuaternion(_rootQ);
  weapon.quaternion.copy(_handQ).invert().multiply(_rootQ);
}

export function animateCharacter(
  rig: CharacterRig,
  speed: number,
  onGround: boolean,
  dt: number,
  aiming: boolean,
  strafe = 0,
  pitch = 0,
  velY = 0,
  crouch = 0,
  deathT = 0,
): void {
  if (deathT > 0) {
    rig.death = Math.min(1, deathT / 0.4);
    const u = rig.death;
    rig.root.rotation.x = u * 1.35;
    rig.root.rotation.z = u * 0.35;
    rig.hips.position.y = HIP_Y - u * 0.46;
    rig.armL.rotation.set(0.4, 0.2, 0.8);
    rig.armR.rotation.set(0.3, -0.2, -0.7);
    return;
  }
  rig.root.rotation.x = 0;
  rig.root.rotation.z = 0;
  rig.death = 0;

  const moving = speed > 12 && onGround;
  const stride = Math.min(1, speed / 180);
  const strafeAmt = Math.max(-1, Math.min(1, strafe / 180));
  if (moving) rig.cycle += dt * (6.2 + stride * 6.2);
  else rig.cycle += dt * 1.85;

  if (onGround && rig.land > 0) rig.land = Math.max(0, rig.land - dt * 6);
  if (!onGround) rig.land = 0;

  const swing = moving ? Math.sin(rig.cycle) * (0.52 + stride * 0.42) : Math.sin(rig.cycle) * 0.035;
  const bob = moving ? Math.abs(Math.sin(rig.cycle)) * 0.046 * stride : Math.sin(rig.cycle) * 0.01;
  const breath = Math.sin(rig.cycle * 0.85) * (moving ? 0.004 : 0.008);
  const crouchAmt = Math.max(0, Math.min(1, crouch));

  rig.legL.rotation.x = swing + strafeAmt * 0.12;
  rig.legR.rotation.x = -swing - strafeAmt * 0.12;
  rig.kneeL.rotation.x = moving ? Math.max(0, -swing) * 0.7 : 0;
  rig.kneeR.rotation.x = moving ? Math.max(0, swing) * 0.7 : 0;
  rig.legL.rotation.z = moving ? -0.05 + strafeAmt * 0.08 : -0.04;
  rig.legR.rotation.z = moving ? 0.05 + strafeAmt * 0.08 : 0.04;
  rig.hips.position.y = HIP_Y + bob + breath - crouchAmt * 0.26 - rig.land * 0.1;
  rig.hips.rotation.z = -strafeAmt * 0.08;
  rig.torso.rotation.y = moving ? Math.sin(rig.cycle) * 0.07 : Math.sin(rig.cycle) * 0.02;
  rig.torso.rotation.x = (aiming ? 0.06 : moving ? 0.07 : 0.02) + breath * 0.04 + crouchAmt * 0.18 - pitch * 0.35;
  rig.torso.rotation.z = -strafeAmt * 0.14;
  rig.head.rotation.x = -pitch * 0.7;
  rig.head.rotation.z = strafeAmt * 0.05;

  const holdBob = moving ? Math.sin(rig.cycle) * 0.03 * stride : breath * 0.05;
  holdWeapon(
    rig.root,
    rig.armR,
    rig.elbowR,
    rig.handR,
    rig.armL,
    rig.elbowL,
    rig.handL,
    rig.weapon,
    rig.weaponGuard,
    rig.weaponKind,
    aiming,
    pitch - holdBob,
  );

  if (!onGround) {
    const tuck = velY > 40 ? 0.7 : 0.35;
    rig.legL.rotation.x = tuck;
    rig.legR.rotation.x = tuck * 0.55;
    rig.kneeL.rotation.x = 0.85;
    rig.kneeR.rotation.x = 0.7;
    rig.hips.position.y = HIP_Y + 0.03;
    rig.torso.rotation.x = 0.1 - pitch * 0.25;
  } else if (rig.land > 0.05) {
    rig.kneeL.rotation.x = 0.45 * rig.land;
    rig.kneeR.rotation.x = 0.45 * rig.land;
  }
}

export function animateLobbyIdle(rig: CharacterRig, dt: number): void {
  rig.cycle += dt * 1.12;
  const breath = Math.sin(rig.cycle) * 0.014;
  const shift = Math.sin(rig.cycle * 0.42) * 0.04;
  const scan = Math.sin(rig.cycle * 0.28) * 0.22;
  rig.root.rotation.x = 0;
  rig.root.rotation.z = 0;
  rig.hips.position.y = HIP_Y + breath;
  rig.hips.rotation.z = shift;
  rig.hips.rotation.y = shift * 0.35;
  rig.torso.rotation.x = 0.05 + breath * 0.8;
  rig.torso.rotation.y = scan * 0.2;
  rig.torso.rotation.z = -shift * 0.4;
  rig.torso.scale.set(1 + breath * 0.35, 1 + breath * 0.55, 1 + breath * 0.25);
  rig.head.rotation.y = scan;
  rig.head.rotation.x = Math.sin(rig.cycle * 0.5) * 0.05;
  rig.head.rotation.z = -shift * 0.3;
  rig.legL.rotation.z = -0.055 + shift * 0.12;
  rig.legR.rotation.z = 0.055 + shift * 0.12;
  rig.kneeL.rotation.x = 0.04 + Math.max(0, shift) * 0.2;
  rig.kneeR.rotation.x = 0.04 + Math.max(0, -shift) * 0.2;
  holdWeapon(
    rig.root,
    rig.armR,
    rig.elbowR,
    rig.handR,
    rig.armL,
    rig.elbowL,
    rig.handL,
    rig.weapon,
    rig.weaponGuard,
    rig.weaponKind,
    false,
    0,
    true,
  );
}

export function markLanding(rig: CharacterRig): void {
  rig.land = 1;
}
