import * as THREE from 'three';
import { alloy, Facets, luminous } from '../engine/geometry.ts';
import { applySkin } from './skins.ts';

const TILE = 128;

function grain(carbon: boolean): Uint8Array {
  const data = new Uint8Array(TILE * TILE * 4);
  for (let y = 0; y < TILE; y++) {
    const streak = Math.random() * 0.074;
    for (let x = 0; x < TILE; x++) {
      const offset = (y * TILE + x) * 4;
      const u = (x + y) & 127, v = (128 + y - x) & 127;
      const cross = ((u >> 3) + (v >> 2)) % 2;
      const fiber = cross ? u : v;
      const value = carbon ? 0.56 + cross * 0.18 + 0.12 * Math.sin(fiber * 2.36) :
        0.93 - streak + (Math.random() - 0.5) * 0.062;
      data[offset] = data[offset + 1] = data[offset + 2] = Math.floor(255 * value);
      data[offset + 3] = 255;
    }
  }
  return data;
}

// Only the tiny read-only pixel arrays are shared across disposable model roots.
const brushed = grain(false), weave = grain(true);

export function surface(material: THREE.MeshStandardMaterial, carbon: boolean): void {
  const texture = new THREE.DataTexture(carbon ? weave : brushed, TILE, TILE);
  texture.generateMipmaps = true;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.anisotropy = 8;
  texture.needsUpdate = true;
  material.map = texture;
}

function projectUV(g: THREE.BufferGeometry, scale: number): void {
  const p = g.getAttribute('position'), n = g.getAttribute('normal');
  const uv = new THREE.BufferAttribute(new Float32Array(p.count * 2), 2);
  for (let i = 0; i < p.count; i++) {
    const end = Math.abs(n.getZ(i)) > 0.7, top = Math.abs(n.getY(i)) > 0.7;
    uv.setXY(i, (end ? p.getX(i) : p.getZ(i)) * scale, (top ? p.getX(i) : p.getY(i)) * scale);
  }
  g.setAttribute('uv', uv);
}

/** Material, not detail count, determines draw count. Enemy world models
 * omit the fine texture sampling and tiny machining details. */
export class Machining {
  readonly metal = new Facets();
  readonly black = new Facets();
  readonly carbon = new Facets();
  readonly glow = new Facets();
  readonly steel = alloy(0.32, 0.6);
  readonly polymer = alloy(0.59, 0.19);
  readonly composite = alloy(0.4, 0.32);
  readonly emit = luminous();
  readonly detail: boolean;

  constructor(detail: boolean, skin?: string) {
    this.detail = detail;
    if (detail) {
      surface(this.steel, false);
      surface(this.composite, true);
    }
    // Paint covers the metal and the furniture. Grips, sights and screws stay as they are.
    for (const material of [this.steel, this.composite]) {
      material.userData.coated = true;
      applySkin(material, skin);
    }
  }

  attachMetal(parent: THREE.Object3D, part: Facets, name: string): THREE.Mesh {
    const mesh = part.attach(parent, this.steel, name);
    if (this.detail) projectUV(mesh.geometry, 6);
    return mesh;
  }

  finish(root: THREE.Group): void {
    this.attachMetal(root, this.metal, 'receiver');
    this.black.attach(root, this.polymer, 'frame');
    const stock = this.carbon.attach(root, this.composite, 'composite');
    if (this.detail) projectUV(stock.geometry, 10);
    this.glow.attach(root, this.emit, 'emitter');
  }
}
