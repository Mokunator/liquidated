import * as THREE from 'three';
import type { DamagePopup } from '../types.ts';

interface Tracer {
  active: boolean;
  life: number;
  mesh: THREE.Line;
}

interface Decal {
  active: boolean;
  life: number;
  mesh: THREE.Mesh;
}

interface Particle {
  active: boolean;
  life: number;
  maxLife: number;
  vx: number;
  vy: number;
  vz: number;
  mesh: THREE.Object3D;
  spin: number;
}

function freeSlot<T extends { active: boolean }>(pool: T[], fallback = 0): T {
  for (let i = 0; i < pool.length; i++) if (!pool[i]!.active) return pool[i]!;
  return pool[fallback]!;
}

function puffTexture(): THREE.CanvasTexture {
  const size = 128;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d')!;
  const img = ctx.createImageData(size, size);
  const cx = (size - 1) * 0.5;
  const sigma = size * 0.22;
  const inv = 1 / (2 * sigma * sigma);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const dx = x - cx;
      const dy = y - cx;
      const g = Math.exp(-(dx * dx + dy * dy) * inv);
      const i = (y * size + x) * 4;
      img.data[i] = 198;
      img.data[i + 1] = 194;
      img.data[i + 2] = 186;
      img.data[i + 3] = Math.round(g * 210);
    }
  }
  ctx.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.minFilter = THREE.LinearFilter;
  tex.magFilter = THREE.LinearFilter;
  return tex;
}

export class Effects {
  readonly group = new THREE.Group();
  private tracers: Tracer[] = [];
  private decals: Decal[] = [];
  private sparks: Particle[] = [];
  private debris: Particle[] = [];
  private brass: Particle[] = [];
  private puffs: Particle[] = [];
  private smoke: Particle[] = [];
  popups: DamagePopup[] = [];
  muzzle = 0;
  private puffMap: THREE.CanvasTexture;

  constructor() {
    this.puffMap = puffTexture();
    const tracerMat = new THREE.LineBasicMaterial({
      color: 0xffe08a,
      transparent: true,
      opacity: 0.9,
      depthWrite: false,
    });
    const decalGeo = new THREE.CircleGeometry(2.4, 10);
    const decalMat = new THREE.MeshBasicMaterial({
      color: 0x141210,
      transparent: true,
      opacity: 0.88,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
    });

    for (let i = 0; i < 32; i++) {
      const geo = new THREE.BufferGeometry();
      const arr = new Float32Array(6);
      geo.setAttribute('position', new THREE.BufferAttribute(arr, 3));
      const mesh = new THREE.Line(geo, tracerMat.clone());
      mesh.frustumCulled = false;
      mesh.visible = false;
      this.group.add(mesh);
      this.tracers.push({ active: false, life: 0, mesh });
    }

    for (let i = 0; i < 80; i++) {
      const mesh = new THREE.Mesh(decalGeo, decalMat.clone());
      mesh.visible = false;
      this.group.add(mesh);
      this.decals.push({ active: false, life: 0, mesh });
    }

    const sparkGeo = new THREE.BoxGeometry(1.2, 1.2, 2.4);
    for (let i = 0; i < 48; i++) {
      const mesh = new THREE.Mesh(sparkGeo, new THREE.MeshBasicMaterial({ color: 0xffe08a }));
      mesh.visible = false;
      this.group.add(mesh);
      this.sparks.push({ active: false, life: 0, maxLife: 0.18, vx: 0, vy: 0, vz: 0, mesh, spin: 0 });
    }

    const debrisGeo = new THREE.BoxGeometry(1.6, 1.1, 1.3);
    const debrisMat = new THREE.MeshLambertMaterial({ color: 0x6a6258 });
    for (let i = 0; i < 32; i++) {
      const mesh = new THREE.Mesh(debrisGeo, debrisMat);
      mesh.visible = false;
      this.group.add(mesh);
      this.debris.push({ active: false, life: 0, maxLife: 0.45, vx: 0, vy: 0, vz: 0, mesh, spin: 8 });
    }

    const brassGeo = new THREE.CylinderGeometry(0.45, 0.45, 2.4, 6);
    const brassMat = new THREE.MeshLambertMaterial({ color: 0xc4a24a });
    for (let i = 0; i < 36; i++) {
      const mesh = new THREE.Mesh(brassGeo, brassMat);
      mesh.visible = false;
      mesh.castShadow = true;
      this.group.add(mesh);
      this.brass.push({ active: false, life: 0, maxLife: 1.6, vx: 0, vy: 0, vz: 0, mesh, spin: 14 });
    }

    const puffMat = new THREE.SpriteMaterial({
      map: this.puffMap,
      transparent: true,
      depthWrite: false,
      opacity: 0.7,
    });
    for (let i = 0; i < 40; i++) {
      const mesh = new THREE.Sprite(puffMat.clone());
      mesh.visible = false;
      mesh.scale.set(10, 10, 1);
      this.group.add(mesh);
      this.puffs.push({ active: false, life: 0, maxLife: 0.8, vx: 0, vy: 0, vz: 0, mesh, spin: 0 });
    }

    for (let i = 0; i < 24; i++) {
      const mesh = new THREE.Sprite(puffMat.clone());
      mesh.visible = false;
      mesh.scale.set(6, 6, 1);
      this.group.add(mesh);
      this.smoke.push({ active: false, life: 0, maxLife: 0.7, vx: 0, vy: 0, vz: 0, mesh, spin: 0 });
    }

    for (let i = 0; i < 16; i++) {
      this.popups.push({
        active: false,
        x: 0,
        y: 0,
        z: 0,
        amount: 0,
        headshot: false,
        life: 0,
        maxLife: 0.7,
      });
    }
  }

  reset(): void {
    this.muzzle = 0;
    for (const pool of [this.tracers, this.decals, this.sparks, this.debris, this.brass, this.puffs, this.smoke]) {
      for (const item of pool) item.active = item.mesh.visible = false;
    }
    for (const popup of this.popups) popup.active = false;
  }

  spawnTracer(x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, color: number): void {
    const t = freeSlot(this.tracers);
    t.active = true;
    t.life = 0.14;
    const attr = t.mesh.geometry.getAttribute('position') as THREE.BufferAttribute;
    attr.setXYZ(0, x0, y0, z0);
    attr.setXYZ(1, x1, y1, z1);
    attr.needsUpdate = true;
    t.mesh.visible = true;
    const material = t.mesh.material as THREE.LineBasicMaterial;
    material.color.setHex(color);
    material.opacity = 0.95;
  }

  spawnDecal(x: number, y: number, z: number, nx: number, ny: number, nz: number): void {
    const d = freeSlot(this.decals);
    d.active = true;
    d.life = 14;
    d.mesh.visible = true;
    d.mesh.position.set(x + nx * 0.015, y + ny * 0.015, z + nz * 0.015);
    d.mesh.lookAt(x + nx, y + ny, z + nz);
    (d.mesh.material as THREE.MeshBasicMaterial).opacity = 0.88;
  }

  spawnImpact(x: number, y: number, z: number, nx: number, ny: number, nz: number): void {
    this.spawnDecal(x, y, z, nx, ny, nz);
    this.spawnPuff(x + nx * 2, y + ny * 2, z + nz * 2);
    this.spawnSparks(x, y, z, false, nx, ny, nz);
    this.spawnDebris(x, y, z, nx, ny, nz);
  }

  spawnPopup(x: number, y: number, z: number, amount: number, headshot: boolean, label?: string): void {
    const p = freeSlot(this.popups);
    p.active = true;
    p.x = x;
    p.y = y;
    p.z = z;
    p.amount = amount;
    p.headshot = headshot;
    p.label = label;
    p.life = p.maxLife;
  }

  spawnSparks(x: number, y: number, z: number, headshot: boolean, nx = 0, ny = 1, nz = 0): void {
    const count = headshot ? 8 : 6;
    const color = headshot ? 0xfff1b0 : nx === 0 && ny === 1 && nz === 0 ? 0xff5a4a : 0xffc878;
    for (let n = 0; n < count; n++) {
      const s = freeSlot(this.sparks, n);
      s.active = true;
      s.maxLife = headshot ? 0.22 : 0.16;
      s.life = s.maxLife;
      s.mesh.visible = true;
      s.mesh.position.set(x, y, z);
      s.mesh.scale.setScalar(headshot ? 1.15 : 0.8);
      ((s.mesh as THREE.Mesh).material as THREE.MeshBasicMaterial).color.setHex(
        headshot ? 0xfff1b0 : color === 0xff5a4a ? 0xff5a4a : 0xffc878,
      );
      s.vx = nx * 40 + (Math.random() * 2 - 1) * (headshot ? 90 : 70);
      s.vy = ny * 30 + 40 + Math.random() * (headshot ? 110 : 70);
      s.vz = nz * 40 + (Math.random() * 2 - 1) * (headshot ? 90 : 70);
    }
  }

  spawnBlood(x: number, y: number, z: number, dx: number, dy: number, dz: number): void {
    this.spawnSparks(x, y, z, false, dx, dy, dz);
    for (let n = 0; n < 5; n++) {
      const s = freeSlot(this.sparks, n);
      s.active = true;
      s.maxLife = 0.2;
      s.life = s.maxLife;
      s.mesh.visible = true;
      s.mesh.position.set(x, y, z);
      ((s.mesh as THREE.Mesh).material as THREE.MeshBasicMaterial).color.setHex(0xc42828);
      s.vx = dx * 50 + (Math.random() * 2 - 1) * 40;
      s.vy = 30 + Math.random() * 50;
      s.vz = dz * 50 + (Math.random() * 2 - 1) * 40;
    }
  }

  spawnBrass(x: number, y: number, z: number, rx: number, rz: number): void {
    const b = freeSlot(this.brass);
    b.active = true;
    b.life = b.maxLife;
    b.mesh.visible = true;
    b.mesh.position.set(x, y, z);
    b.mesh.rotation.set(Math.random() * 3, Math.random() * 3, Math.random() * 3);
    b.vx = rx * (80 + Math.random() * 40) + (Math.random() * 2 - 1) * 14;
    b.vy = 60 + Math.random() * 40;
    b.vz = rz * (80 + Math.random() * 40) + (Math.random() * 2 - 1) * 14;
  }

  spawnBarrelSmoke(x: number, y: number, z: number, dx: number, dy: number, dz: number): void {
    const s = freeSlot(this.smoke);
    s.active = true;
    s.maxLife = 0.65;
    s.life = s.maxLife;
    s.mesh.visible = true;
    s.mesh.position.set(x + dx * 10, y + dy * 10, z + dz * 10);
    s.mesh.scale.set(5, 5, 1);
    s.vx = dx * 18 + (Math.random() * 2 - 1) * 6;
    s.vy = 16 + Math.random() * 10;
    s.vz = dz * 18 + (Math.random() * 2 - 1) * 6;
    (s.mesh as THREE.Sprite).material.opacity = 0.45;
  }

  update(dt: number): void {
    for (const t of this.tracers) {
      if (!t.active) continue;
      t.life -= dt;
      if (t.life <= 0) {
        t.active = false;
        t.mesh.visible = false;
      } else {
        (t.mesh.material as THREE.LineBasicMaterial).opacity = Math.max(0, t.life / 0.14);
      }
    }
    for (const d of this.decals) {
      if (!d.active) continue;
      d.life -= dt;
      if (d.life <= 0) {
        d.active = false;
        d.mesh.visible = false;
      } else if (d.life < 1.4) {
        (d.mesh.material as THREE.MeshBasicMaterial).opacity = 0.88 * (d.life / 1.4);
      }
    }
    for (const p of this.popups) {
      if (!p.active) continue;
      p.life -= dt;
      p.y += 28 * dt;
      if (p.life <= 0) p.active = false;
    }
    this.stepParticles(this.sparks, dt, 420, false, false);
    this.stepParticles(this.debris, dt, 680, true, true);
    this.stepParticles(this.brass, dt, 820, true, true);
    this.stepSprites(this.puffs, dt, 0.8);
    this.stepSprites(this.smoke, dt, 0.65);
    if (this.muzzle > 0) this.muzzle -= dt;
  }

  private spawnPuff(x: number, y: number, z: number): void {
    const p = freeSlot(this.puffs);
    p.active = true;
    p.maxLife = 0.8;
    p.life = 0.8;
    p.mesh.visible = true;
    p.mesh.position.set(x, y, z);
    p.mesh.scale.set(14, 14, 1);
    p.vx = (Math.random() * 2 - 1) * 8;
    p.vy = 18 + Math.random() * 10;
    p.vz = (Math.random() * 2 - 1) * 8;
    (p.mesh as THREE.Sprite).material.opacity = 0.62;
  }

  private spawnDebris(x: number, y: number, z: number, nx: number, ny: number, nz: number): void {
    for (let n = 0; n < 3; n++) {
      const d = freeSlot(this.debris, n);
      d.active = true;
      d.maxLife = 0.4;
      d.life = 0.4;
      d.mesh.visible = true;
      d.mesh.position.set(x, y, z);
      d.vx = nx * 50 + (Math.random() * 2 - 1) * 40;
      d.vy = ny * 20 + 30 + Math.random() * 50;
      d.vz = nz * 50 + (Math.random() * 2 - 1) * 40;
    }
  }

  private stepParticles(list: Particle[], dt: number, gravity: number, bounce: boolean, spin: boolean): void {
    for (const p of list) {
      if (!p.active) continue;
      p.life -= dt;
      if (p.life <= 0) {
        p.active = false;
        p.mesh.visible = false;
        continue;
      }
      p.vy -= gravity * dt;
      p.mesh.position.x += p.vx * dt;
      p.mesh.position.y += p.vy * dt;
      p.mesh.position.z += p.vz * dt;
      if (spin) {
        p.mesh.rotation.x += dt * p.spin;
        p.mesh.rotation.z += dt * p.spin * 0.7;
      }
      if (bounce && p.mesh.position.y < 1.5 && p.vy < 0) {
        p.mesh.position.y = 1.5;
        p.vy *= -0.32;
        p.vx *= 0.64;
        p.vz *= 0.64;
      }
    }
  }

  private stepSprites(list: Particle[], dt: number, maxLife: number): void {
    for (const p of list) {
      if (!p.active) continue;
      p.life -= dt;
      if (p.life <= 0) {
        p.active = false;
        p.mesh.visible = false;
        continue;
      }
      p.mesh.position.x += p.vx * dt;
      p.mesh.position.y += p.vy * dt;
      p.mesh.position.z += p.vz * dt;
      const u = p.life / maxLife;
      const grow = 12 + (1 - u) * 22;
      p.mesh.scale.set(grow, grow, 1);
      (p.mesh as THREE.Sprite).material.opacity = 0.55 * u;
    }
  }
}
