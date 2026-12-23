import * as THREE from 'three';
import type { Outfit } from '../cosmetics/catalog.ts';
import { animateLobbyIdle, createCharacter, type CharacterRig } from '../entities/character.ts';
import type { WeaponId } from '../types.ts';
import { worldWeapon } from './characterBatch.ts';
import { disposeTree } from './resources.ts';

export interface Frame { x: number; y: number; w: number; h: number }

/** Whoever just got you, live on the death card: drawn into a corner of the
 * main canvas, right where the card leaves a window. */
export class Portrait {
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.PerspectiveCamera(24, 1, 0.1, 20);
  private rig?: CharacterRig;
  private look = '';

  constructor() {
    const key = new THREE.DirectionalLight(0xffe2b8, 3.7), rim = new THREE.DirectionalLight(0xff5a4a, 5), fill = new THREE.DirectionalLight(0x9fd2ff, 1.4);
    key.position.set(1.8, 2.4, 3);
    rim.position.set(-2.4, 1.6, -2.4);
    fill.position.set(-2.6, 0.6, 2);
    this.scene.background = new THREE.Color(0x1d0d12);
    this.scene.add(key, rim, fill, new THREE.HemisphereLight(0xe5f1ff, 0x5a4650, 1.35));
  }

  show(outfit: Outfit, weapon: WeaponId): void {
    const look = JSON.stringify([outfit, weapon]);
    if (look !== this.look) {
      this.hide();
      this.look = look;
      this.rig = createCharacter(3, weapon, outfit, worldWeapon(weapon, outfit.skins[weapon]));
      this.scene.add(this.rig.root);
    }
    if (this.rig) this.rig.cycle = 0;
  }

  get active(): boolean { return !!this.rig; }

  render(gl: THREE.WebGLRenderer, at: Frame, dt: number): void {
    const { rig, camera } = this;
    if (!rig || at.w < 4 || at.h < 4) return;
    animateLobbyIdle(rig, dt);
    rig.root.rotation.y = -0.38 + Math.sin(rig.cycle * 0.9) * 0.1;
    camera.aspect = at.w / at.h;
    camera.position.set(0, 1.5, 2.75);
    camera.lookAt(0, 1.41, 0);
    camera.updateProjectionMatrix();
    const height = gl.domElement.height / gl.getPixelRatio(), y = height - at.y - at.h;
    const full = gl.getViewport(new THREE.Vector4());
    gl.setViewport(at.x, y, at.w, at.h);
    gl.setScissor(at.x, y, at.w, at.h);
    gl.setScissorTest(true);
    gl.clear();
    gl.render(this.scene, camera);
    gl.setScissorTest(false);
    gl.setViewport(full);
  }

  hide(): void {
    if (this.rig) disposeTree(this.rig.root);
    this.rig = undefined;
    this.look = '';
  }

  dispose(): void { this.hide(); disposeTree(this.scene); }
}
