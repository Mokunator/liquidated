import * as THREE from 'three';
import type { Bot } from './bots.ts';
import type { CharacterRig } from './character.ts';
import { HALF_PI } from '../engine/geometry.ts';

export const SHOCK_RADIUS = 235;
const UP = new THREE.Vector3(0, 1, 0);
const origin = new THREE.Vector3(), delta = new THREE.Vector3();

function ring(inner: number, color: number): THREE.Mesh<THREE.RingGeometry, THREE.MeshBasicMaterial> {
  const mesh = new THREE.Mesh(new THREE.RingGeometry(inner, 1, 80), new THREE.MeshBasicMaterial({
    color, transparent: true, side: THREE.DoubleSide, depthWrite: false, toneMapped: false,
    polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -4,
  }));
  mesh.rotation.x = -HALF_PI;
  mesh.visible = false;
  return mesh;
}

export class ThreatSignals {
  private readonly beam?: THREE.Mesh<THREE.CylinderGeometry, THREE.MeshBasicMaterial>;
  private readonly boundary?: ReturnType<typeof ring>;
  private readonly ripple?: ReturnType<typeof ring>;

  constructor(parent: THREE.Scene, bot: Bot) {
    if (bot.kind === 'sniper') {
      this.beam = new THREE.Mesh(new THREE.CylinderGeometry(0.27, 0.62, 1, 6), new THREE.MeshBasicMaterial({
        color: 0xff294e, transparent: true, depthWrite: false, toneMapped: false,
      }));
      this.beam.visible = false;
      parent.add(this.beam);
    } else if (bot.kind === 'warden') {
      this.boundary = ring(0.983, 0xff5c24);
      this.ripple = ring(0.913, 0xffcb62);
      parent.add(this.boundary, this.ripple);
    }
  }

  update(bot: Bot, rig: CharacterRig): void {
    const active = bot.active && bot.alive;
    const beam = this.beam;
    if (beam) {
      beam.visible = active && bot.telegraph > 0;
      if (!beam.visible) return;
      const { sight } = bot;
      rig.gear.root.localToWorld(origin.copy(rig.gear.muzzle));
      delta.set(sight.x, sight.y, sight.z).sub(origin);
      beam.position.copy(origin).addScaledVector(delta, 0.5);
      beam.scale.y = delta.length();
      beam.quaternion.setFromUnitVectors(UP, delta.normalize());
      beam.material.opacity = 0.99 - bot.telegraph * 0.45;
    }
    if (this.boundary && this.ripple) {
      const { shock, aoe } = bot;
      this.boundary.visible = active && aoe > 0;
      this.ripple.visible = active && (aoe > 0 || shock.radius > 0);
      if (!this.ripple.visible) return;
      this.boundary.position.set(shock.x, shock.y + 0.015, shock.z);
      this.boundary.scale.setScalar(SHOCK_RADIUS);
      this.boundary.material.opacity = 0.75 + 0.24 * Math.sin(aoe * 29);
      this.ripple.position.set(shock.x, shock.y + 1.4, shock.z);
      this.ripple.scale.setScalar(aoe > 0 ? SHOCK_RADIUS * aoe / 0.8 : shock.radius);
      this.ripple.material.opacity = aoe > 0 ? 0.47 : 0.96;
    }
  }
}
