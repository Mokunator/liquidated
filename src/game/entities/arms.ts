import * as THREE from 'three';
import { Facets, joint } from '../engine/geometry.ts';

const cloth = 0x242e3a, cuff = 0x10161e, rubber = 0x171c23, piping = 0x566473;
const knuckles = 0x343f4c, leather = 0x423d36, skin = 0xb77a5b;
const DOWN = new THREE.Vector3(0, -1, 0);
const axis = new THREE.Vector3(), normal = new THREE.Vector3(), jointPos = new THREE.Vector3();
const wrist = new THREE.Vector3();

export interface Arm {
  upper: THREE.Group;
  forearm: THREE.Group;
  hand: THREE.Group;
  side: number;
}

// Hands are in weapon space, with -Z toward the muzzle. The grip axis runs
// through the palm, not the wrist. Palm armor and each digit move as one unit.
function glove(right: boolean, fp: boolean): Facets {
  const s = right ? 1 : -1;
  const hand = new Facets()
    .loft(rubber, [
      [-0.047, 0.057, 0.066, s * 0.014, 0.019], [-0.023, 0.068, 0.086, s * 0.018, 0.013],
      [0.028, 0.054, 0.076, s * 0.023, 0.006], [0.039, 0.041, 0.051, s * 0.025, 0.008],
    ])
    .box(knuckles, s * 0.046, -0.002, 0.005, 0.014, 0.066, 0.063, 0.005, -0.15)
    .tube(leather, [s * 0.012, 0.009, 0.03], [-s * 0.025, 0.025, 0.022], 0.016, 0.013)
    .tube(fp ? skin : rubber, [-s * 0.025, 0.025, 0.022], [-s * 0.032, 0.025, -0.005], 0.013, 0.011)
    .tube(fp ? skin : rubber, [-s * 0.032, 0.025, -0.005], [-s * 0.029, 0.022, -0.014], 0.011, 0.006);
  for (let i = 0; i < 4; i++) {
    const y = 0.027 - 0.019 * i;
    const z = right && !i ? -0.052 : -0.032 + 0.003 * i;
    hand.tube(knuckles, [s * 0.036, y, -0.012], [s * 0.024, y, z], 0.013, 0.011);
    hand.tube(rubber, [s * 0.024, y, z], [s * 0.008, y - 0.002, z - 0.007], 0.011);
    hand.tube(fp ? skin : cloth, [s * 0.009, y - 0.002, z - 0.006], [-s * 0.008, y - 0.003, z], 0.01, 0.009)
      .tube(fp ? skin : cloth, [-s * 0.008, y - 0.003, z], [-s * 0.014, y - 0.004, z + 0.009], 0.009, 0.005);
    if (fp) hand.box(leather, s * 0.049, y, -0.013, 0.012, 0.014, 0.018, 0.003);
  }
  return hand;
}

export function buildArm(parent: THREE.Group, side: number, material: THREE.Material, suit: number,
  armor: number, trim: number, bulky: boolean, firstPerson = false): Arm {
  const suffix = side > 0 ? 'R' : 'L';
  const upper = joint(parent, `shoulder${suffix}`, -side * (bulky ? 0.296 : 0.247), 0.536, 0);
  const forearm = joint(parent, `elbow${suffix}`);
  const hand = joint(parent, `hand${suffix}`);
  if (!firstPerson) {
    const w = bulky ? 0.225 : 0.17;
    const sleeve = new Facets()
      .loft(suit, [[-0.352, 0.113, 0.12], [-0.26, 0.147, 0.16], [-0.145, w, 0.175], [-0.04, w, w], [0.055, 0.118, 0.123]])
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
    if (bulky) sleeve.loft(0x465263, [[-0.213, w, w, -side * 0.052], [-0.15, w * 1.24, w * 1.21, -side * 0.04]]);
    sleeve.attach(upper, material);
  }
  const fore = new Facets()
    .loft(firstPerson ? cloth : suit, [
      [-0.321, 0.079, 0.077], [-0.25, 0.096, 0.097], [-0.141, 0.124, 0.13],
      [-0.042, 0.138, 0.135], [0.012, 0.119, 0.127], [0.047, 0.08, 0.072],
    ])
    .tube(cuff, [0, -0.316, 0], [0, -0.258, 0], 0.049, 0.055, 10)
    .tube(piping, [0, -0.26, 0], [0, -0.25, 0], 0.056, 0.055)
    .loft(firstPerson ? knuckles : armor, [
      [-0.236, 0.105, 0.1], [-0.209, 0.119, 0.12], [-0.117, 0.144, 0.147], [-0.092, 0.133, 0.135],
    ])
    .tube(cuff, [0, -0.139, 0], [0, -0.116, 0], 0.08, 0.081)
    .tube(trim, [0, -0.242, 0], [0, -0.236, 0], 0.057)
    .box(rubber, 0, -0.023, -0.055, 0.112, 0.123, 0.047, 0.018);
  if (firstPerson) {
    for (let i = 0; i < 4; i++) fore.tube(i % 2 ? rubber : cloth,
      [0, -0.106 + i * 0.024, 0], [0, -0.09 + i * 0.024, 0], 0.073, 0.075, 10);
    fore.box(cuff, 0, -0.279, 0.048, 0.054, 0.04, 0.013, 0.004)
      .box(piping, 0, -0.279, 0.055, 0.042, 0.027, 0.003)
      .box(rubber, 0, -0.279, 0.057, 0.026, 0.019, 0.003);
  }
  fore.attach(forearm, material);
  glove(side > 0, firstPerson).attach(hand, material);
  return { upper, forearm, hand, side };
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
