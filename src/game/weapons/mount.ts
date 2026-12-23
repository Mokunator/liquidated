import * as THREE from 'three';
import type { WeaponId } from '../types.ts';
import { buildModel } from './model.ts';
import { WEAPONS } from './weapons.ts';

/** Weapon sockets are cached in common meter coordinates, barrel pointing -Z. */
export class WeaponMount {
  readonly root: THREE.Group;
  readonly grip: THREE.Vector3;
  readonly support: THREE.Vector3;
  readonly aim: THREE.Vector3;
  readonly muzzle: THREE.Vector3;
  readonly magazine: THREE.Object3D | undefined;
  readonly magRest: THREE.Vector3;
  readonly bolt: THREE.Object3D | undefined;
  readonly boltRest: number;
  readonly flash: THREE.Object3D | undefined;
  readonly sidearm: boolean;
  readonly blade: boolean;
  readonly skin?: string;

  constructor(id: WeaponId, detail = true, skin?: string, root = buildModel(id, detail, skin)) {
    this.skin = skin;
    this.root = root;
    const pistol = this.sidearm = WEAPONS[id].slot === 2;
    this.blade = id === 'knife';
    const point = (name: string, x: number, y: number, z: number) => {
      const node = root.getObjectByName(name);
      return node ? node.getWorldPosition(new THREE.Vector3()) : new THREE.Vector3(x, y, z);
    };
    this.grip = this.blade ? point('grip', 0, 0, 0.074) : point('grip', 0, -0.057, pistol ? 0.023 : 0.07);
    this.support = pistol ? point('support', -0.025, -0.076, 0.032) :
      point('support', -0.009, -0.028, id === 'smg' || id === 'mpx' ? -0.14 : -0.26);
    this.aim = point('aim', 0, 0.086, -0.1);
    this.muzzle = point('flash', 0, 0, -0.72);
    this.flash = root.getObjectByName('flash');
    this.magazine = root.getObjectByName('mag');
    this.magRest = this.magazine?.position.clone() ?? new THREE.Vector3();
    this.bolt = root.getObjectByName('bolt') ?? root.getObjectByName('slide');
    this.boltRest = this.bolt?.position.z ?? 0;
  }

  reset(): void {
    if (this.flash) this.flash.visible = false;
    this.magazine?.position.copy(this.magRest);
    if (this.bolt) this.bolt.position.z = this.boltRest;
  }
}
