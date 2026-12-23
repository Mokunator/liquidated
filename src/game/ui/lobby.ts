import * as THREE from 'three';
import { defaultOutfit, type ItemSlot, type Outfit } from '../cosmetics/catalog.ts';
import { KillEffects } from '../engine/killEffects.ts';
import { clamp, damp } from '../engine/math.ts';
import { disposeTree } from '../engine/resources.ts';
import { advance } from '../engine/sceneTime.ts';
import { animateLobbyIdle, createCharacter, type CharacterRig } from '../entities/character.ts';
import type { WeaponId } from '../types.ts';
import { buildModel } from '../weapons/model.ts';
import { Hangar } from './hangar.ts';

export type Screen = 'landing' | 'creator' | 'play' | 'solo' | 'browse' | 'host' | 'shop' | 'locker' | 'rewards' | 'leaderboard' | 'profile' | 'settings';
/** What the camera frames: the height of its middle, how much it shows, and which side faces it. */
interface Shot { y: number; tall: number; wide: number; yaw: number }
const FULL: Shot = { y: 0.96, tall: 2.2, wide: 1.15, yaw: -0.23 };
const HEAD: Shot = { y: 1.72, tall: 0.86, wide: 0.6, yaw: -0.36 };
const GUN: Shot = { y: 0.94, tall: 0.95, wide: 1.55, yaw: -1.34 };
const SHOTS: Record<ItemSlot, Shot> = {
  hair: HEAD, hat: HEAD, face: HEAD, top: { y: 1.3, tall: 1.3, wide: 1, yaw: -0.3 }, bottoms: { y: 0.5, tall: 1.35, wide: 1, yaw: -0.3 },
  shoes: { y: 0.17, tall: 0.7, wide: 0.75, yaw: -0.7 }, back: { y: 1.2, tall: 1.6, wide: 1.15, yaw: Math.PI - 0.55 },
  gloves: { y: 1.22, tall: 0.85, wide: 0.75, yaw: 0.2 }, effect: { y: 1.02, tall: 2.5, wide: 2.1, yaw: -0.23 }, skin: GUN,
};
const DISTANCE = 3.75;

export class LobbyScene {
  readonly scene = new THREE.Scene();
  readonly camera: THREE.PerspectiveCamera;
  private readonly hangar: Hangar;
  private readonly showcase = new THREE.Group();
  private readonly shade: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>;
  private readonly effects = new KillEffects();
  private readonly max: number;
  private agent: CharacterRig;
  private outfit = defaultOutfit();
  private weapon: WeaponId = 'rifle';
  private look = '';
  private shown = '';
  private effect: string | null = null;
  private nextEffect = 0;
  private length = 1;
  private time = 0;
  private yaw = FULL.yaw;
  private turnTo: number | null = null;
  private tilt = 0;
  private speed = 0;
  private pop = 0;
  private dragging = false;
  private shot = FULL;
  // The free area between the panels, as fractions of the screen.
  private readonly stage = { x: 0.5, y: 0.5, w: 1, h: 1 };
  private readonly view = { y: FULL.y, tall: 2.5, x: 0.5, up: 0.5 };
  private settled = false;

  constructor(aspect: number, anisotropy: number, mobile: boolean) {
    this.max = anisotropy;
    this.camera = new THREE.PerspectiveCamera(37, aspect, 0.035, 76);
    this.hangar = new Hangar(this.scene, anisotropy, mobile);
    this.agent = createCharacter(0, this.weapon, this.outfit);
    this.shade = new THREE.Mesh(new THREE.PlaneGeometry(42, 22), new THREE.MeshBasicMaterial({
      color: 0x040b12, transparent: true, opacity: 0, fog: false, depthWrite: false,
    }));
    this.shade.position.set(0, 1, -1.12);
    this.effects.group.scale.setScalar(1 / 40);
    this.scene.add(this.agent.root, this.showcase, this.shade, this.effects.group);
    this.shade.visible = this.showcase.visible = false;
    this.applyFrame();
  }

  setAspect(aspect: number): void {
    this.camera.aspect = aspect;
    this.settled = false;
  }

  /** Fractions of the visible viewport left free by the current screen's panels. */
  setStage(left: number, top: number, right: number, bottom: number): void {
    const s = this.stage;
    s.x = (left + right) / 2;
    s.y = (top + bottom) / 2;
    s.w = Math.max(0.12, right - left);
    s.h = Math.max(0.12, bottom - top);
  }

  /** Move in on whatever is being looked at. Null steps back to the whole agent. */
  focus(slot: ItemSlot | null): void {
    const shot = slot ? SHOTS[slot] : FULL, gun = shot === GUN;
    if (slot !== 'effect') this.effect = null;
    if (shot === this.shot) return;
    this.shot = shot;
    this.speed = this.tilt = 0;
    this.dragging = false;
    this.agent.root.visible = !gun;
    this.showcase.visible = gun;
    if (gun) { this.yaw = shot.yaw; this.turnTo = null; }
    else this.turnTo = shot.yaw;
  }

  dress(outfit: Outfit, weapon: WeaponId): void {
    const look = JSON.stringify([outfit, weapon]);
    if (this.look === look) return;
    const first = !this.look, phase = this.agent.cycle;
    this.look = look;
    this.weapon = weapon;
    this.outfit = structuredClone(outfit);
    disposeTree(this.agent.root);
    this.agent = createCharacter(0, weapon, this.outfit);
    this.agent.cycle = phase;
    this.agent.root.visible = this.shot !== GUN;
    this.filter(this.agent.root);
    this.scene.add(this.agent.root);
    if (!first) this.pop = 1;
  }

  inspect(id: WeaponId, skin?: string): void {
    const key = `${id}:${skin ?? ''}`;
    if (this.shown === key) return;
    this.shown = key;
    if (this.showcase.children.length) disposeTree(this.showcase.children[0]!);
    const gun = buildModel(id, true, skin), flash = gun.getObjectByName('flash');
    if (flash) disposeTree(flash);
    this.filter(gun);
    const bounds = new THREE.Box3().setFromObject(gun, true);
    bounds.getCenter(gun.position).negate();
    this.length = Math.max(bounds.max.z - bounds.min.z, (bounds.max.y - bounds.min.y) * 1.38);
    this.showcase.add(gun);
    this.showcase.scale.setScalar(1.36 / this.length);
    this.pop = 1;
  }

  /** Repeat a kill effect beside the agent until something else is chosen. */
  play(effect: string): void {
    this.effect = effect;
    this.effects.reset();
    this.nextEffect = 0.25;
  }

  private filter(root: THREE.Object3D): void {
    root.traverse(node => {
      if (node instanceof THREE.Mesh && node.material.map) node.material.map.anisotropy = this.max;
    });
  }

  addYaw(delta: number, dy = 0): void {
    this.dragging = true;
    this.turnTo = null;
    this.yaw += delta;
    this.speed = clamp(delta * 28, -3.5, 3.5);
    if (this.shot === GUN) this.tilt = clamp(this.tilt + dy, -1.15, 1.15);
  }
  releaseDrag(): void { this.dragging = false; }

  private applyFrame(): void {
    const { camera, view } = this;
    camera.fov = 2 * Math.atan(view.tall / 2 / DISTANCE) * 180 / Math.PI;
    camera.position.set(0, view.y + 0.13, DISTANCE);
    camera.lookAt(0, view.y, 0);
    const w = camera.aspect;
    camera.setViewOffset(w, 1, (0.5 - view.x) * w, 0.5 - view.up, w, 1);
  }

  private frame(dt: number): void {
    const { shot, stage, view } = this;
    const tall = Math.max(shot.tall / stage.h, shot.wide / (stage.w * this.camera.aspect));
    const ease = (from: number, to: number) => this.settled ? damp(from, to, 7.5, dt) : to;
    view.y = ease(view.y, shot.y);
    view.tall = ease(view.tall, Math.min(5.2, tall));
    view.x = ease(view.x, stage.x);
    view.up = ease(view.up, stage.y);
    this.settled = true;
    this.applyFrame();
  }

  update(dt: number): void {
    this.time += dt;
    advance(dt);
    if (this.turnTo !== null) {
      // The short way round.
      const gap = Math.atan2(Math.sin(this.turnTo - this.yaw), Math.cos(this.turnTo - this.yaw));
      this.yaw += gap * (1 - Math.exp(-7 * dt));
      if (Math.abs(gap) < 0.002) this.turnTo = null;
    } else if (!this.dragging) {
      this.yaw += this.speed * dt;
      this.speed *= Math.exp(-6.5 * dt);
      if (Math.abs(this.speed) < 0.001) this.speed = 0;
    }
    this.frame(dt);
    this.pop = Math.max(0, this.pop - dt * 3.6);
    const bounce = 1 + Math.sin(this.pop * Math.PI) * 0.035 * this.pop;
    const shade = this.shade.material;
    shade.opacity = damp(shade.opacity, this.showcase.visible ? 0.74 : 0, 10, dt);
    this.shade.visible = shade.opacity > 0.01;
    if (this.showcase.visible) {
      this.showcase.position.y = 0.94 + Math.sin(this.time * 1.65) * 0.02;
      this.showcase.rotation.set(0.12 + this.tilt, this.yaw, -0.105, 'ZXY');
      this.showcase.scale.setScalar(1.36 / this.length * bounce);
    } else {
      this.agent.root.rotation.y = this.yaw;
      this.agent.root.scale.setScalar(bounce);
      animateLobbyIdle(this.agent, dt);
    }
    if (this.effect && (this.nextEffect -= dt) <= 0) {
      this.nextEffect = 2.1;
      this.effects.burst(this.effect, 27, 0, 12);
    }
    this.effects.update(dt);
    this.hangar.update(dt);
  }
}
