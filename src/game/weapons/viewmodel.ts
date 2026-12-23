import * as THREE from 'three';
import { defaultOutfit, type Outfit } from '../cosmetics/catalog.ts';
import { fabric, luminous } from '../engine/geometry.ts';
import { clamp, damp, lerp } from '../engine/math.ts';
import { disposeTree } from '../engine/resources.ts';
import { advance } from '../engine/sceneTime.ts';
import { dressArm, grip, type Arm } from '../entities/arms.ts';
import { armStyle } from '../entities/wardrobe.ts';
import { WEAPON_IDS, type WeaponId } from '../types.ts';
import { WeaponMount } from './mount.ts';
import { BLOWBACK, RELOAD } from './weapons.ts';

function smooth(t: number, a: number, b: number): number {
  const u = clamp((t - a) / (b - a), 0, 1);
  return u * u * (3 - 2 * u);
}

const RACK = new THREE.Vector3(-0.038, 0.021, 0.04);

/** One set of hands for every firearm. The magazine and support wrist use
 * the same trajectory through release, removal, seating and bolt recovery. */
export class Viewmodel {
  readonly scene = new THREE.Scene();
  readonly camera: THREE.PerspectiveCamera;
  readonly root = new THREE.Group();
  private readonly models = new Map<WeaponId, WeaponMount>();
  private right!: Arm;
  private left!: Arm;
  private look = '';
  private readonly support = new THREE.Vector3();
  private readonly magGrip = new THREE.Vector3();
  private gear!: WeaponMount;
  private swayX = 0;
  private swayY = 0;
  private shotTime = 1;
  private reload = 0;
  private bob = 0;
  private stride = 0;
  private flinch = 0;
  private drawTime = 0;
  hideForScope = false;

  constructor(aspect: number) {
    this.camera = new THREE.PerspectiveCamera(56, aspect, 0.012, 5);
    this.scene.add(this.root);
    this.dress(defaultOutfit());
    const key = new THREE.DirectionalLight(0xffe6c5, 2.85);
    key.position.set(-1, 2.1, 0.55);
    const edge = new THREE.DirectionalLight(0xb7deff, 2.9);
    edge.position.set(1.1, 0.7, -1.3);
    this.scene.add(key, edge, new THREE.HemisphereLight(0xf2f8ff, 0xafa9a4, 1.55));
    this.setAspect(aspect);
  }

  /** The same sleeves, gloves and gun skins everybody else sees. */
  dress(outfit: Outfit): void {
    const style = armStyle(outfit), look = JSON.stringify(style);
    if (look !== this.look) {
      const shown = this.look ? this.left.hand.visible : true;
      if (this.look) for (const arm of [this.left, this.right]) disposeTree(arm.upper, arm.forearm, arm.hand);
      this.look = look;
      const body = fabric(), emission = luminous();
      this.right = dressArm(this.root, 1, style, body, emission, true);
      this.left = dressArm(this.root, -1, style, body, emission, true);
      this.left.forearm.visible = this.left.hand.visible = shown;
    }
    for (const id of WEAPON_IDS) {
      const old = this.models.get(id), skin = outfit.skins[id];
      if (old && old.skin === skin) continue;
      const model = new WeaponMount(id, true, skin);
      model.reset();
      model.root.visible = old ? old.root.visible : id === 'pistol';
      if (!old && id === 'pistol' || old && old === this.gear) this.gear = model;
      this.models.set(id, model);
      this.root.add(model.root);
      if (old) disposeTree(old.root);
    }
  }

  setAspect(aspect: number): void {
    this.camera.aspect = aspect;
    this.camera.fov = aspect < 1.32 ? 65 : 56;
    this.camera.updateProjectionMatrix();
  }

  setWeapon(id: WeaponId): void {
    this.gear.reset();
    this.gear.root.visible = false;
    this.gear = this.models.get(id)!;
    this.gear.root.visible = true;
    this.left.forearm.visible = this.left.hand.visible = !this.gear.blade;
    this.shotTime = 1;
    this.drawTime = 0.19;
    this.reload = this.swayX = this.swayY = this.flinch = 0;
  }

  getMuzzleNdc(out: THREE.Vector3): void {
    const gun = this.gear.root;
    out.copy(this.gear.muzzle).applyQuaternion(gun.quaternion).add(gun.position).project(this.camera);
  }

  kickFire(): void { this.shotTime = 0; }
  flinchHit(): void { this.flinch = 1; }
  setReload(remaining: number): void { this.reload = remaining > 0 ? 1 - remaining : 0; }

  update(dt: number, mouseX: number, mouseY: number, speed: number, grounded: boolean, alive: boolean, ads: number): void {
    const gear = this.gear, gun = gear.root;
    advance(dt);
    this.root.visible = alive && !this.hideForScope;
    const t = this.shotTime = Math.min(1, this.shotTime + dt);
    this.drawTime = Math.max(0, this.drawTime - dt);
    this.flinch = damp(this.flinch, 0, 12, dt);
    if (!this.root.visible) return;
    const hip = 1 - ads;
    this.swayX = damp(this.swayX, clamp(mouseX * 0.0015, -0.055, 0.055), 17, dt);
    this.swayY = damp(this.swayY, clamp(mouseY * 0.0012, -0.05, 0.05), 17, dt);
    this.stride = damp(this.stride, grounded ? Math.min(1, speed / 218) : 0, 15, dt);
    this.bob += dt * (2 + this.stride * 8.5);
    const bob = (this.stride * 0.011 + 0.0009) * hip;
    const side = Math.sin(this.bob) * bob, rise = Math.sin(2 * this.bob) * bob * 0.62;
    const recoil = gear.blade ? 0 : (1 - smooth(t, 0.014, 0.154)) * (gear.sidearm ? 1 : 0.76);
    const bolt = Math.sin(Math.PI * Math.min(1, t / BLOWBACK));
    const r = this.reload;
    const roll = smooth(r, 0, 0.18) - smooth(r, 0.81, 1);
    const drop = smooth(r, RELOAD.release, 0.37) - smooth(r, 0.43, RELOAD.seat);
    const rack = smooth(r, 0.73, RELOAD.rack) - smooth(r, 0.85, 0.92);
    const draw = (this.drawTime / 0.19) ** 2;
    const cut = gear.blade ? smooth(t, 0.025, 0.16) - smooth(t, 0.16, 0.36) : 0;
    const wind = gear.blade ? smooth(t, 0, 0.035) - smooth(t, 0.035, 0.09) : 0;
    const tilt = gear.blade ? 0.69 : gear.sidearm ? 0.064 : 0.036;
    const yaw = gear.blade ? 0.31 : gear.sidearm ? 0.235 : 0.184;
    gun.rotation.set(
      hip * (tilt + this.swayY + 0.42 * wind - 1.28 * cut) + recoil * 0.095 - draw * 0.38 + roll * 0.38,
      hip * (yaw + this.swayX + cut * 1.46 - wind * 0.38) + roll * 0.26,
      hip * ((gear.blade ? -0.49 : -0.038) + 0.25 * this.swayX + cut * 0.86) - roll * 0.61 + draw * 0.26, 'YXZ',
    );
    const px = gear.sidearm ? 0.155 : gear.blade ? 0.206 : 0.177;
    const py = gear.sidearm ? -0.14 : gear.blade ? -0.147 : -0.177;
    gun.position.set(
      lerp(px + this.swayX * 0.24 + 0.04 * wind - 0.32 * cut, -gear.aim.x, ads) + side - roll * 0.052,
      lerp(py + this.swayY * 0.22 + 0.04 * wind, -gear.aim.y, ads) + rise + 0.011 * recoil - draw * 0.16
        - this.flinch * 0.036 + roll * 0.061,
      lerp(gear.sidearm ? -0.459 : gear.blade ? -0.373 : -0.496, gear.sidearm ? -0.324 : -0.356, ads)
        + recoil * 0.03 + roll * 0.032 - cut * 0.13,
    );
    if (gear.flash) {
      gear.flash.visible = t < 0.043 && !gear.blade;
      gear.flash.rotation.z = t * 64;
    }
    if (gear.bolt) gear.bolt.position.z = gear.boltRest + Math.max(bolt, rack) * (gear.sidearm ? 0.036 : 0.063);
    if (gear.magazine) {
      gear.magazine.position.copy(gear.magRest);
      gear.magazine.position.y -= drop * 0.24;
      gear.magazine.position.x -= drop * 0.05;
      gear.magazine.position.z += drop * 0.045;
    }
    grip(this.right, gun, gear.grip, true);
    if (gear.blade) return;
    this.support.copy(gear.support);
    if (r && gear.magazine) {
      this.magGrip.copy(gear.magazine.position);
      this.magGrip.x -= 0.01;
      this.magGrip.y -= gear.sidearm ? 0.062 : 0.04;
      this.support.lerp(this.magGrip, smooth(r, 0, RELOAD.release) - smooth(r, RELOAD.seat, 0.79));
      this.support.lerp(RACK, smooth(r, 0.66, 0.79) - smooth(r, 0.87, 0.995));
      this.support.z += rack * 0.045;
    }
    grip(this.left, gun, this.support, true);
  }
}
