import * as THREE from 'three';
import { KillEffects } from '../engine/killEffects.ts';
import { fabric, joint, luminous } from '../engine/geometry.ts';
import { grip } from '../entities/arms.ts';
import { dressArms, dressBack, dressHead, dressLegs, dressTorso, MANNEQUIN, type Wearer } from '../entities/wardrobe.ts';
import { buildModel } from '../weapons/model.ts';
import { defaultOutfit, NONE, type Item, type Slot } from './catalog.ts';

export interface Exhibit {
  root: THREE.Object3D;
  /** Centre and height of what matters, in metres. */
  y: number;
  height: number;
  yaw: number;
}

const MOMENT: Record<string, number> = { coins: 0.2, confetti: 0.34, inferno: 0.17, pixels: 0.2, bolt: 0.04, blackhole: 0.5 };

/** One item on its own, the way a shop window would show it. */
export function exhibit(item: Item, dye: number): Exhibit {
  const root = new THREE.Group();
  const outfit = { ...defaultOutfit(), tone: MANNEQUIN, dye, hair: NONE, effect: NONE };
  if (item.slot !== 'skin') outfit[item.slot as Slot] = item.id;
  const wearer: Wearer = { outfit, body: fabric(), emission: luminous() };
  switch (item.slot) {
    case 'hair': case 'hat': case 'face':
      dressHead(root as THREE.Group, wearer).position.set(0, 0, 0);
      return { root, y: item.slot === 'hair' ? 0.2 : item.slot === 'hat' ? 0.235 : 0.165, height: item.slot === 'face' ? 0.42 : 0.6, yaw: item.id === 'headset' ? -0.75 : -0.42 };
    case 'top': {
      const torso = joint(root, 'spine');
      dressTorso(torso, wearer);
      const [left, right] = dressArms(torso, wearer), rest = new THREE.Group();
      for (const arm of [left, right]) {
        // Arms at its sides, palms in.
        rest.position.set(-arm.side * 0.335, -0.02, 0.045);
        rest.rotation.set(-Math.PI / 2 + 0.12, 0, -arm.side * 0.14, 'YXZ');
        grip(arm, rest, new THREE.Vector3());
        arm.hand.visible = false;
      }
      return { root, y: 0.275, height: 0.86, yaw: -0.42 };
    }
    case 'bottoms': {
      const hips = joint(root, 'pelvis');
      for (const leg of dressLegs(hips, { ...wearer, outfit: { ...outfit, top: 'obsidian' } })) {
        leg.ankle.visible = false;
        leg.hip.rotation.z = Math.sign(leg.hip.position.x) * 0.06;
      }
      return { root, y: -0.36, height: 1.02, yaw: -0.42 };
    }
    case 'shoes': {
      const hips = new THREE.Group(), pair = dressLegs(hips, wearer);
      pair.forEach((leg, i) => {
        root.add(leg.ankle);
        leg.ankle.position.set(i ? -0.085 : 0.085, 0, i ? 0.075 : -0.045);
        leg.ankle.rotation.y = i ? -0.12 : 0.06;
      });
      return { root, y: item.id === 'sliders' || item.id === 'rockets' ? 0.03 : 0.005, height: 0.43, yaw: -0.95 };
    }
    case 'back':
      dressBack(joint(root, 'spine'), wearer);
      return item.id === 'cape' ? { root, y: 0.13, height: 1.08, yaw: Math.PI - 0.5 }
        : { root, y: item.id === 'blades' ? 0.36 : 0.36, height: item.id === 'wings' ? 0.92 : item.id === 'blades' ? 0.86 : 0.74, yaw: Math.PI - 0.55 };
    case 'gloves': {
      const [left, right] = dressArms(joint(root, 'spine'), wearer);
      for (const arm of [left, right]) {
        root.add(arm.hand);
        arm.hand.position.set(-arm.side * 0.062, arm.side * 0.012, 0);
        arm.hand.rotation.set(0.5, Math.PI + arm.side * 0.72, arm.side * -0.2);
      }
      root.children[0]!.removeFromParent();
      return { root, y: 0, height: 0.225, yaw: 0 };
    }
    case 'effect': {
      const fx = new KillEffects(), steps = Math.round(MOMENT[item.id]! * 60);
      fx.burst(item.id, 0, 0, 0);
      for (let i = 0; i < steps; i++) fx.update(1 / 60);
      fx.group.scale.setScalar(1 / 40);
      root.add(fx.group);
      return { root, y: item.id === 'blackhole' || item.id === 'pixels' ? 1 : 1.3, height: item.id === 'pixels' ? 2.6 : item.id === 'blackhole' ? 2.4 : 3.3, yaw: 0 };
    }
    case 'skin': {
      const gun = buildModel('rifle', true, item.id);
      gun.getObjectByName('flash')!.visible = false;
      gun.position.set(0, 0.012, 0.09);
      root.add(gun);
      return { root, y: 0, height: 0.52, yaw: -Math.PI / 2 + 0.36 };
    }
  }
}
