import * as THREE from 'three';
import { DEFAULT_COSMETICS, type Cosmetics } from '../../net/protocol.ts';
import { clamp, damp } from '../engine/math.ts';
import { disposeTree } from '../engine/resources.ts';
import { animateLobbyIdle, createCharacter, type CharacterRig } from '../entities/character.ts';
import type { WeaponId } from '../types.ts';
import { buildModel } from '../weapons/model.ts';
import { Hangar } from './hangar.ts';

export type Screen = 'landing' | 'creator' | 'play' | 'armory' | 'locker' | 'leaderboard' | 'profile' | 'settings';

export class LobbyScene {
  readonly scene = new THREE.Scene();
  readonly camera: THREE.PerspectiveCamera;
  private readonly hangar: Hangar;
  private readonly showcase = new THREE.Group();
  private readonly shade: THREE.Mesh;
  private readonly cosmetics = { ...DEFAULT_COSMETICS };
  private readonly max: number;
  private agent: CharacterRig;
  private weapon: WeaponId = 'rifle';
  private inspected?: WeaponId;
  private length = 1;
  private time = 0;
  private yaw = -0.23;
  private tilt = 0;
  private speed = 0;
  private dragging = false;
  private shift = 0;
  private framing = 0;
  private portraitOffset = 0;
  private portraitFov = 44;
  private mode: Screen = 'play';

  constructor(aspect: number, anisotropy: number, mobile: boolean) {
    this.max = anisotropy;
    this.camera = new THREE.PerspectiveCamera(37, aspect, 0.035, 76);
    this.camera.position.set(0, 1.075, 3.75);
    this.camera.lookAt(0, 0.934, 0);
    this.hangar = new Hangar(this.scene, anisotropy, mobile);
    this.agent = createCharacter(0, this.weapon, undefined, this.cosmetics);
    this.scene.add(this.agent.root, this.showcase);
    this.shade = new THREE.Mesh(new THREE.PlaneGeometry(42, 22), new THREE.MeshBasicMaterial({
      color: 0x040b12, transparent: true, opacity: 0.74, fog: false, depthWrite: false,
    }));
    this.shade.position.set(0, 1, -1.12);
    this.shade.visible = this.showcase.visible = false;
    this.scene.add(this.shade);
    this.setAspect(aspect);
  }

  setAspect(aspect: number): void {
    this.camera.aspect = aspect;
    this.frame(true);
  }

  setScreen(screen: Screen): void {
    if (screen === this.mode) return;
    this.mode = screen;
    this.speed = this.tilt = 0;
    this.dragging = false;
    const gear = screen === 'armory';
    this.shade.visible = this.showcase.visible = gear;
    this.agent.root.visible = !gear;
    this.yaw = gear ? -1.35 : -0.23;
    this.frame(screen === 'landing');
  }

  private frame(snap: boolean): void {
    const aspect = this.camera.aspect;
    const narrow = aspect <= 1.04;
    const mode = this.mode;
    this.framing = narrow ? 0 : mode === 'landing' ? 0.185 :
      mode === 'creator' || mode === 'leaderboard' ? -0.172 :
      mode === 'locker' || mode === 'profile' || mode === 'settings' ? 0.16 : 0;
    if (snap) this.shift = this.framing;
    this.camera.fov = narrow ? this.portraitFov : 37;
    this.applyFrame();
  }

  /** Fractions of the visible viewport between the header and bottom drawer.
   * Keep the visor clear of mobile safe areas and frame the full agent on Play. */
  fitPortrait(top: number, bottom: number): void {
    if (this.camera.aspect > 1.04) return;
    const inspect = this.mode === 'armory';
    const fullBody = this.mode === 'play' || this.mode === 'landing';
    const height = clamp(bottom - top - 0.042, fullBody ? 0.39 : 0.59, 0.65);
    this.camera.fov = this.portraitFov = inspect ? 44 : 2 * Math.atan(0.253 / height) * 180 / Math.PI;
    this.portraitOffset = inspect ? 0.5 - (top + bottom) / 2 : 0.48 - top - height * 0.5;
    this.applyFrame();
  }

  private applyFrame(): void {
    const w = this.camera.aspect;
    const narrow = w <= 1.04;
    const y = narrow ? this.portraitOffset : 0;
    this.camera.setViewOffset(w, 1, -this.shift * w, y, w, 1);
    const scale = Math.min(2.16, w * (narrow ? 2.1 : 1.03)) / this.length;
    this.showcase.scale.setScalar(scale);
  }

  setLoadout(id: WeaponId, accent: number, next: Cosmetics): void {
    const c = this.cosmetics;
    if (this.weapon === id && next.visor === c.visor && next.armor === c.armor && next.headgear === c.headgear) return;
    const phase = this.agent.cycle;
    this.weapon = id;
    Object.assign(c, next);
    disposeTree(this.agent.root);
    this.agent = createCharacter(0, id, accent, c);
    this.agent.cycle = phase;
    this.agent.root.visible = this.mode !== 'armory';
    this.filter(this.agent.root);
    this.scene.add(this.agent.root);
  }

  private filter(root: THREE.Object3D): void {
    root.traverse(node => {
      if (node instanceof THREE.Mesh && node.material.map) node.material.map.anisotropy = this.max;
    });
  }

  inspect(id: WeaponId): void {
    if (this.inspected === id) return;
    this.inspected = id;
    if (this.showcase.children.length) disposeTree(this.showcase.children[0]!);
    const gun = buildModel(id);
    const flash = gun.getObjectByName('flash');
    if (flash) disposeTree(flash);
    this.filter(gun);
    const bounds = new THREE.Box3().setFromObject(gun, true);
    bounds.getCenter(gun.position).negate();
    this.length = Math.max(bounds.max.z - bounds.min.z, (bounds.max.y - bounds.min.y) * 1.38);
    this.showcase.add(gun);
    this.speed = this.tilt = 0;
    this.yaw = -1.34;
    this.applyFrame();
  }

  addYaw(delta: number, dy = 0): void {
    this.dragging = true;
    this.yaw += delta;
    this.speed = clamp(delta * 28, -3.5, 3.5);
    if (this.mode === 'armory') this.tilt = clamp(this.tilt + dy, -1.15, 1.15);
  }
  releaseDrag(): void { this.dragging = false; }

  update(dt: number): void {
    this.time += dt;
    if (!this.dragging) {
      this.yaw += this.speed * dt;
      this.speed *= Math.exp(-6.5 * dt);
      if (Math.abs(this.speed) < 0.001) this.speed = 0;
    }
    if (this.shift !== this.framing) {
      this.shift = damp(this.shift, this.framing, 15, dt);
      if (Math.abs(this.shift - this.framing) < 0.0001) this.shift = this.framing;
      this.applyFrame();
    }
    if (this.showcase.visible) {
      this.showcase.position.y = 0.94 + Math.sin(this.time * 1.65) * 0.025;
      this.showcase.rotation.set(0.12 + this.tilt, this.yaw, -0.105, 'ZXY');
    } else {
      this.agent.root.rotation.y = this.yaw;
      animateLobbyIdle(this.agent, dt);
    }
    this.hangar.update(dt);
  }
}
