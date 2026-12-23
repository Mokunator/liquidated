import * as THREE from 'three';
import { CLOTH, Fabric, Facets, joint, LEATHER, METAL, RUBBER as RUBBERY, SKIN } from '../engine/geometry.ts';

const cloth = 0x242e3a, cuff = 0x10161e, rubber = 0x171c23, piping = 0x566473;
const knuckles = 0x343f4c, leather = 0x423d36;
const DOWN = new THREE.Vector3(0, -1, 0);
const axis = new THREE.Vector3(), normal = new THREE.Vector3(), jointPos = new THREE.Vector3();
const wrist = new THREE.Vector3();

export interface Arm {
  upper: THREE.Group;
  forearm: THREE.Group;
  hand: THREE.Group;
  side: number;
}

export type Glove = 'none' | 'fingerless' | 'tactical' | 'neon' | 'midas';
/** How a player's arms are dressed, in third and first person alike. */
export interface ArmStyle {
  sleeve: 'short' | 'long' | 'puffy' | 'plate';
  cloth: number;
  shade: number;
  cuff: number;
  /** Shoulder plates, for armour. */
  shell: number;
  trim: number;
  finish: number;
  skin: number;
  glove: Glove;
}

interface HandColors { palm: number; back: number; base: number; tip: number; thumb: number; strap: number; armored: boolean }

// Hands are in weapon space, with -Z toward the muzzle. The grip axis runs
// through the palm, not the wrist. Palm armor and each digit move as one unit.
function buildHand<T extends Facets>(hand: T, right: boolean, c: HandColors): T {
  const s = right ? 1 : -1;
  hand.loft(c.palm, [
    [-0.047, 0.057, 0.066, s * 0.014, 0.019], [-0.023, 0.068, 0.086, s * 0.018, 0.013],
    [0.028, 0.054, 0.076, s * 0.023, 0.006], [0.039, 0.041, 0.051, s * 0.025, 0.008],
  ])
    .tube(c.strap, [s * 0.012, 0.009, 0.03], [-s * 0.025, 0.025, 0.022], 0.016, 0.013)
    .tube(c.thumb, [-s * 0.025, 0.025, 0.022], [-s * 0.032, 0.025, -0.005], 0.013, 0.011)
    .tube(c.thumb, [-s * 0.032, 0.025, -0.005], [-s * 0.029, 0.022, -0.014], 0.011, 0.006);
  if (c.armored) hand.box(c.back, s * 0.046, -0.002, 0.005, 0.014, 0.066, 0.063, 0.005, -0.15);
  for (let i = 0; i < 4; i++) {
    const y = 0.027 - 0.019 * i;
    const z = right && !i ? -0.052 : -0.032 + 0.003 * i;
    hand.tube(c.back, [s * 0.036, y, -0.012], [s * 0.024, y, z], 0.013, 0.011);
    hand.tube(c.base, [s * 0.024, y, z], [s * 0.008, y - 0.002, z - 0.007], 0.011);
    hand.tube(c.tip, [s * 0.009, y - 0.002, z - 0.006], [-s * 0.008, y - 0.003, z], 0.01, 0.009)
      .tube(c.tip, [-s * 0.008, y - 0.003, z], [-s * 0.014, y - 0.004, z + 0.009], 0.009, 0.005);
  }
  return hand;
}

export function armJoints(parent: THREE.Group, side: number, bulky = false): Arm {
  const suffix = side > 0 ? 'R' : 'L';
  return {
    upper: joint(parent, `shoulder${suffix}`, -side * (bulky ? 0.296 : 0.247), 0.536, 0),
    forearm: joint(parent, `elbow${suffix}`), hand: joint(parent, `hand${suffix}`), side,
  };
}

function plateSleeve(upper: Facets, fore: Facets, side: number, suit: number, armor: number, trim: number, bulky: boolean): void {
  const w = bulky ? 0.225 : 0.17;
  upper.loft(suit, [[-0.352, 0.113, 0.12], [-0.26, 0.147, 0.16], [-0.145, w, 0.175], [-0.04, w, w], [0.055, 0.118, 0.123]])
    .tube(cuff, [0, -0.29, 0], [0, -0.252, 0], 0.079, 0.084)
    .tube(0x46515f, [0, -0.24, 0], [0, -0.222, 0], 0.085)
    .loft(armor, [
      [-0.158, w * 0.85, w * 1.08, -side * 0.045], [-0.105, w * 1.16, w * 1.32, -side * 0.027],
      [-0.003, w * 1.21, w * 1.24, -side * 0.02], [0.061, w * 0.92, w * 0.94, -side * 0.008],
      [0.077, w * 0.71, w * 0.76],
    ], 0.21)
    .loft(trim, [[-0.132, w * 1.1, w * 1.24, -side * 0.034], [-0.115, w * 1.15, w * 1.31, -side * 0.032]])
    .box(cuff, -side * 0.073, -0.046, w * 0.56, 0.057, 0.061, 0.021, 0.006)
    .box(0xe2d4ab, -side * 0.073, -0.046, w * 0.63, 0.033, 0.009, 0.006, 0, 0, 0, 0.38);
  if (bulky) upper.loft(0x465263, [[-0.213, w, w, -side * 0.052], [-0.15, w * 1.24, w * 1.21, -side * 0.04]]);
  fore.loft(suit, [
    [-0.321, 0.079, 0.077], [-0.25, 0.096, 0.097], [-0.141, 0.124, 0.13],
    [-0.042, 0.138, 0.135], [0.012, 0.119, 0.127], [0.047, 0.08, 0.072],
  ])
    .tube(cuff, [0, -0.316, 0], [0, -0.258, 0], 0.049, 0.055, 10)
    .tube(piping, [0, -0.26, 0], [0, -0.25, 0], 0.056, 0.055)
    .loft(armor, [
      [-0.236, 0.105, 0.1], [-0.209, 0.119, 0.12], [-0.117, 0.144, 0.147], [-0.092, 0.133, 0.135],
    ])
    .tube(cuff, [0, -0.139, 0], [0, -0.116, 0], 0.08, 0.081)
    .tube(trim, [0, -0.242, 0], [0, -0.236, 0], 0.057)
    .box(rubber, 0, -0.023, -0.055, 0.112, 0.123, 0.047, 0.018);
}

/** The Gauntlet's hostiles. */
export function buildArm(parent: THREE.Group, side: number, material: THREE.Material, suit: number,
  armor: number, trim: number, bulky: boolean): Arm {
  const arm = armJoints(parent, side, bulky);
  const upper = new Facets(), fore = new Facets();
  plateSleeve(upper, fore, side, suit, armor, trim, bulky);
  upper.attach(arm.upper, material);
  fore.attach(arm.forearm, material);
  buildHand(new Facets(), side > 0, {
    palm: rubber, back: knuckles, base: rubber, tip: cloth, thumb: rubber, strap: leather, armored: true,
  }).attach(arm.hand, material);
  return arm;
}

/** Slightly darker, for creases and the inside of folds. */
export function shade(hex: number, amount = 0.78): number {
  const c = new THREE.Color(hex);
  return c.multiplyScalar(amount).getHex();
}

function dressHand(style: ArmStyle, right: boolean): { hand: Fabric; glow: Facets | null } {
  const { skin } = style, dark = shade(skin, 0.86), s = right ? 1 : -1;
  const bare = { palm: skin, back: dark, base: skin, tip: skin, thumb: skin, strap: skin, armored: false };
  switch (style.glove) {
    case 'none': return { hand: buildHand(new Fabric(SKIN), right, bare), glow: null };
    case 'fingerless': return {
      hand: buildHand(new Fabric(RUBBERY), right, { ...bare, palm: 0x1f242b, back: 0x2b323b, base: 0x1f242b, strap: 0x1f242b })
        .tube(0x3a434e, [s * 0.015, -0.046, 0.02], [s * 0.014, -0.036, 0.018], 0.041, 0.041), glow: null,
    };
    case 'tactical': {
      const hand = buildHand(new Fabric(LEATHER), right, { palm: rubber, back: knuckles, base: rubber, tip: cloth, thumb: rubber, strap: leather, armored: true });
      for (let i = 0; i < 4; i++) hand.box(leather, s * 0.049, 0.027 - 0.019 * i, -0.013, 0.012, 0.014, 0.018, 0.003);
      return { hand, glow: null };
    }
    case 'neon': {
      const ink = 0x14181f, glow = new Facets();
      for (let i = 0; i < 4; i++) {
        const y = 0.027 - 0.019 * i, z = right && !i ? -0.052 : -0.032 + 0.003 * i;
        glow.box(0x39ffd0, s * 0.043, y, (z - 0.012) / 2, 0.004, 0.005, -z - 0.012, 0, 0, s * 0.4);
      }
      glow.tube(0x39ffd0, [s * 0.015, -0.043, 0.02], [s * 0.014, -0.036, 0.018], 0.042, 0.042);
      return { hand: buildHand(new Fabric(RUBBERY), right, { palm: ink, back: 0x222832, base: ink, tip: ink, thumb: ink, strap: ink, armored: true }), glow };
    }
    case 'midas': {
      const gold = 0xe5ac22;
      return { hand: buildHand(new Fabric(METAL), right, { palm: gold, back: 0xf7d262, base: gold, tip: 0xf0bf3c, thumb: gold, strap: gold, armored: true }), glow: null };
    }
  }
}

/** A player's arm. First person shows the same forearm and hand, without the
 * upper arm that would only ever be off screen. */
export function dressArm(parent: THREE.Group, side: number, style: ArmStyle, body: THREE.Material, emission: THREE.Material, firstPerson = false): Arm {
  const arm = armJoints(parent, side);
  const { cloth: main, shade: dark, cuff: band, skin } = style;
  const upper = new Fabric(CLOTH), fore = new Fabric(CLOTH);
  if (style.sleeve === 'plate') {
    plateSleeve(upper.as(style.finish), fore.as(style.finish), side, main, style.shell, style.trim, false);
  } else if (style.sleeve === 'short') {
    upper.loft(main, [[-0.178, 0.134, 0.14], [-0.14, 0.147, 0.153], [-0.05, 0.152, 0.157], [0.035, 0.137, 0.141], [0.072, 0.088, 0.094]], 0.26)
      .loft(dark, [[-0.187, 0.139, 0.146], [-0.172, 0.14, 0.147]], 0.26)
      .as(SKIN).loft(skin, [[-0.346, 0.078, 0.082], [-0.26, 0.094, 0.1], [-0.16, 0.101, 0.106]], 0.27);
    fore.as(SKIN).loft(skin, [
      [-0.314, 0.053, 0.05], [-0.262, 0.061, 0.058], [-0.16, 0.083, 0.082], [-0.06, 0.092, 0.093], [0.012, 0.084, 0.087], [0.044, 0.053, 0.055],
    ], 0.27);
    // A watch on the off hand, because nobody trusts the match clock.
    if (side < 0) fore.as(LEATHER).loft(0x1b2027, [[-0.272, 0.066, 0.063], [-0.25, 0.068, 0.065]], 0.27)
      .as(METAL).tube(0xe5ac22, [0, -0.261, -0.028], [0, -0.261, -0.041], 0.019, 0.017, 10)
      .tube(0x10151b, [0, -0.261, -0.041], [0, -0.261, -0.043], 0.014, 0.014, 10);
  } else {
    const puff = style.sleeve === 'puffy' ? 1.26 : 1;
    if (puff > 1) {
      for (let i = 0; i < 5; i++) {
        const y = 0.055 - i * 0.081;
        upper.loft(i % 2 ? dark : main, [[y - 0.085, 0.112, 0.118], [y - 0.062, 0.158, 0.165], [y - 0.02, 0.162, 0.169], [y, 0.114, 0.12]], 0.26);
      }
      for (let i = 0; i < 4; i++) {
        const y = 0.045 - i * 0.083;
        fore.loft(i % 2 ? main : dark, [[y - 0.086, 0.086, 0.086], [y - 0.062, 0.13, 0.13], [y - 0.02, 0.134, 0.134], [y, 0.09, 0.09]], 0.26);
      }
    } else {
      upper.loft(main, [[-0.352, 0.106, 0.11], [-0.31, 0.119, 0.125], [-0.2, 0.128, 0.134], [-0.07, 0.147, 0.152], [0.035, 0.137, 0.141], [0.072, 0.088, 0.094]], 0.26)
        .loft(dark, [[-0.331, 0.121, 0.127], [-0.319, 0.123, 0.129]], 0.26);
      fore.loft(main, [
        [-0.284, 0.083, 0.081], [-0.262, 0.1, 0.098], [-0.15, 0.111, 0.111], [-0.05, 0.121, 0.121], [0.014, 0.112, 0.114], [0.046, 0.07, 0.072],
      ], 0.26).loft(dark, [[-0.194, 0.112, 0.112], [-0.183, 0.114, 0.114]], 0.26);
    }
    fore.loft(band, [[-0.312, 0.07, 0.067], [-0.3, 0.079, 0.076], [-0.27, 0.083, 0.08]], 0.26);
  }
  if (!firstPerson) upper.attach(arm.upper, body);
  fore.attach(arm.forearm, body);
  const { hand, glow } = dressHand(style, side > 0);
  hand.attach(arm.hand, body);
  glow?.attach(arm.hand, emission);
  return arm;
}

function link(node: THREE.Group, start: THREE.Vector3, end: THREE.Vector3, length: number): void {
  node.position.copy(start);
  axis.subVectors(end, start);
  const dist = axis.length();
  node.scale.y = dist / length;
  node.quaternion.setFromUnitVectors(DOWN, axis.multiplyScalar(1 / (dist || 1)));
}

/** All nodes share one local coordinate frame. Solving here avoids world-scale
 * errors when the same agent is used on the meter stage and in the 40u/m arena. */
export function grip(arm: Arm, mount: THREE.Group, anchor: THREE.Vector3, firstPerson = false): void {
  arm.hand.position.copy(anchor).applyQuaternion(mount.quaternion).add(mount.position);
  arm.hand.quaternion.copy(mount.quaternion);
  wrist.set(arm.side * 0.016, -0.018, 0.047).applyQuaternion(mount.quaternion).add(arm.hand.position);
  if (!firstPerson) {
    const shoulder = arm.upper.position;
    axis.subVectors(wrist, shoulder);
    const dist = Math.max(0.001, axis.length());
    axis.multiplyScalar(1 / dist);
    normal.set(-arm.side * 0.58, -0.95, -0.55);
    normal.addScaledVector(axis, -normal.dot(axis)).normalize();
    const along = (0.336 ** 2 - 0.308 ** 2 + dist * dist) / (2 * dist);
    const bend = Math.sqrt(Math.max(0.0002, 0.336 ** 2 - along * along));
    jointPos.copy(shoulder).addScaledVector(axis, along).addScaledVector(normal, bend);
    link(arm.upper, shoulder, jointPos, 0.336);
  } else {
    // Off-screen elbows, never another pair of hands on the weapon model.
    jointPos.set(arm.side * 0.31, -0.38, arm.side === 1 ? -0.025 : -0.12);
  }
  link(arm.forearm, jointPos, wrist, 0.308);
}
