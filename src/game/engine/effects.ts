import * as THREE from 'three';
import type { DamagePopup } from '../types.ts';

const TRACER_LIFE = 0.14;
const DECAL_FADE = 1.4;
const DECAL_OPACITY = 0.88;
const PUFF_LIFE = 0.8;
const SMOKE_LIFE = 0.65;
const HEAD_SPARK = new THREE.Color(0xfff1b0);
const HIT_SPARK = new THREE.Color(0xff5a4a);
const WALL_SPARK = new THREE.Color(0xffc878);
const BLOOD = new THREE.Color(0xc42828);

interface Particle {
  active: boolean;
  slot: number;
  life: number;
  vx: number;
  vy: number;
  vz: number;
  position: THREE.Vector3;
  rotation: THREE.Euler | null;
  size: number;
  color: THREE.Color;
}

function freeSlot<T extends { active: boolean }>(pool: T[], fallback = 0): T {
  for (let i = 0; i < pool.length; i++) if (!pool[i]!.active) return pool[i]!;
  return pool[fallback]!;
}

function particlePool(count: number, spins = false): Particle[] {
  return Array.from({ length: count }, () => ({
    active: false, slot: 0, life: 0, vx: 0, vy: 0, vz: 0,
    position: new THREE.Vector3(), rotation: spins ? new THREE.Euler() : null,
    size: 1, color: WALL_SPARK,
  }));
}

function deactivate(pool: { active: boolean }[]): void {
  for (let i = 0; i < pool.length; i++) pool[i]!.active = false;
}

function instances(geometry: THREE.BufferGeometry, material: THREE.Material, capacity: number): THREE.InstancedMesh {
  const batch = new THREE.InstancedMesh(geometry, material, capacity);
  batch.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  // The live instances move independently, so a cached batch bound would cull new hits.
  batch.frustumCulled = false;
  batch.count = 0;
  batch.visible = false;
  return batch;
}

// Three's instanceColor is RGB only. An instanced RGBA vertex color keeps
// individual fades on the standard material path (including fog and tone mapping).
function fadeColors(capacity: number): THREE.InstancedBufferAttribute {
  return new THREE.InstancedBufferAttribute(new Float32Array(capacity * 4).fill(1), 4)
    .setUsage(THREE.DynamicDrawUsage);
}

function publish(batch: THREE.InstancedMesh, count = batch.count): void {
  batch.count = count;
  batch.visible = count > 0;
  if (!count) return;
  batch.instanceMatrix.needsUpdate = true;
  const colors = batch.instanceColor ?? batch.geometry.attributes.color;
  if (colors) colors.needsUpdate = true;
}

function startParticle(
  pool: Particle[], batch: THREE.InstancedMesh, life: number, x: number, y: number, z: number, fallback = 0,
): Particle {
  const p = freeSlot(pool, fallback);
  // Spawns are drawable immediately, even between updates. Replacing a full
  // pool's fallback particle reuses its current slot in the packed batch.
  if (!p.active) p.slot = batch.count++;
  p.active = true;
  p.life = life;
  p.position.set(x, y, z);
  return p;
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
  private readonly matrix = new THREE.Matrix4();
  private readonly target = new THREE.Vector3();
  private readonly origin = new THREE.Vector3();
  private readonly tint = new THREE.Color();

  private readonly tracerLife = new Float64Array(32);
  private readonly tracerPositions = new THREE.BufferAttribute(new Float32Array(this.tracerLife.length * 6), 3)
    .setUsage(THREE.DynamicDrawUsage);
  private readonly tracerColors = new THREE.BufferAttribute(new Float32Array(this.tracerLife.length * 8), 4)
    .setUsage(THREE.DynamicDrawUsage);
  private readonly tracers: THREE.LineSegments;
  private tracerCount = 0;

  private readonly decalLife = new Float64Array(80);
  private readonly decalColors = fadeColors(this.decalLife.length);
  private readonly decals: THREE.InstancedMesh;
  private readonly sparks = particlePool(48);
  private readonly debris = particlePool(32, true);
  private readonly brass = particlePool(36, true);
  private readonly puffs = particlePool(40);
  private readonly smoke = particlePool(24);
  private readonly spriteColors = fadeColors(this.puffs.length + this.smoke.length);
  private readonly sparkBatch: THREE.InstancedMesh;
  private readonly debrisBatch: THREE.InstancedMesh;
  private readonly brassBatch: THREE.InstancedMesh;
  private readonly spriteBatch: THREE.InstancedMesh;
  popups: DamagePopup[] = [];
  muzzle = 0;

  constructor() {
    const decalGeo = new THREE.CircleGeometry(2.4, 10);
    decalGeo.setAttribute('color', this.decalColors);
    const decalMat = new THREE.MeshBasicMaterial({
      color: 0x141210,
      vertexColors: true,
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
    });
    this.decals = instances(decalGeo, decalMat, this.decalLife.length);

    const lines = new THREE.BufferGeometry();
    lines.setAttribute('position', this.tracerPositions);
    lines.setAttribute('color', this.tracerColors);
    this.tracers = new THREE.LineSegments(lines, new THREE.LineBasicMaterial({
      vertexColors: true, transparent: true, depthWrite: false,
    }));
    this.tracers.frustumCulled = false;
    this.setTracerCount(0);

    this.sparkBatch = instances(new THREE.BoxGeometry(1.2, 1.2, 2.4), new THREE.MeshBasicMaterial(), this.sparks.length);
    this.sparkBatch.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(this.sparks.length * 3), 3)
      .setUsage(THREE.DynamicDrawUsage);
    this.debrisBatch = instances(
      new THREE.BoxGeometry(1.6, 1.1, 1.3), new THREE.MeshLambertMaterial({ color: 0x6a6258 }), this.debris.length,
    );
    this.brassBatch = instances(
      new THREE.CylinderGeometry(0.45, 0.45, 2.4, 6), new THREE.MeshLambertMaterial({ color: 0xc4a24a }), this.brass.length,
    );
    this.brassBatch.castShadow = true;

    const quad = new THREE.PlaneGeometry();
    quad.setAttribute('color', this.spriteColors);
    const puffMat = new THREE.MeshBasicMaterial({
      map: puffTexture(),
      vertexColors: true,
      transparent: true,
      depthWrite: false,
    });
    // Match Sprite's perspective attenuation: project the center, then offset
    // in view space. Smoke and impact puffs share one camera-facing draw.
    puffMat.onBeforeCompile = shader => {
      shader.vertexShader = shader.vertexShader.replace('#include <project_vertex>', `
        vec4 mvPosition = modelViewMatrix * instanceMatrix[3];
        mvPosition.xy += transformed.xy * instanceMatrix[0].x;
        gl_Position = projectionMatrix * mvPosition;
      `);
    };
    this.spriteBatch = instances(quad, puffMat, this.spriteColors.count);
    this.group.add(this.decals, this.tracers, this.sparkBatch, this.debrisBatch, this.brassBatch, this.spriteBatch);

    for (let i = 0; i < 16; i++) {
      this.popups.push({
        active: false,
        x: 0,
        y: 0,
        z: 0,
        amount: 0,
        headshot: false,
        label: undefined,
        life: 0,
        maxLife: 0.7,
      });
    }
  }

  reset(): void {
    this.muzzle = 0;
    this.setTracerCount(0);
    publish(this.decals, 0);
    publish(this.sparkBatch, 0);
    publish(this.debrisBatch, 0);
    publish(this.brassBatch, 0);
    publish(this.spriteBatch, 0);
    deactivate(this.sparks);
    deactivate(this.debris);
    deactivate(this.brass);
    deactivate(this.puffs);
    deactivate(this.smoke);
    deactivate(this.popups);
  }

  private setTracerCount(count: number): void {
    this.tracerCount = count;
    this.tracers.geometry.setDrawRange(0, count * 2);
    this.tracers.visible = count > 0;
  }

  spawnTracer(x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, color: number): void {
    const slot = this.tracerCount < this.tracerLife.length ? this.tracerCount : 0;
    if (slot === this.tracerCount) this.setTracerCount(slot + 1);
    this.tracerLife[slot] = TRACER_LIFE;
    const i = slot * 2;
    this.tracerPositions.setXYZ(i, x0, y0, z0);
    this.tracerPositions.setXYZ(i + 1, x1, y1, z1);
    this.tracerPositions.needsUpdate = true;
    const c = this.tint.setHex(color);
    this.tracerColors.setXYZW(i, c.r, c.g, c.b, 0.95);
    this.tracerColors.copyAt(i + 1, this.tracerColors, i);
    this.tracerColors.needsUpdate = true;
  }

  spawnDecal(x: number, y: number, z: number, nx: number, ny: number, nz: number): void {
    const slot = this.decals.count < this.decalLife.length ? this.decals.count++ : 0;
    this.decalLife[slot] = 14;
    this.origin.set(x + nx * 0.015, y + ny * 0.015, z + nz * 0.015);
    this.target.set(x + nx, y + ny, z + nz);
    this.matrix.lookAt(this.target, this.origin, this.group.up).setPosition(this.origin);
    this.decals.setMatrixAt(slot, this.matrix);
    this.decalColors.setW(slot, DECAL_OPACITY);
    publish(this.decals);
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
    const color = headshot ? HEAD_SPARK : nx === 0 && ny === 1 && nz === 0 ? HIT_SPARK : WALL_SPARK;
    for (let n = 0; n < count; n++) {
      const s = startParticle(this.sparks, this.sparkBatch, headshot ? 0.22 : 0.16, x, y, z, n);
      s.size = headshot ? 1.15 : 0.8;
      s.color = color;
      s.vx = nx * 40 + (Math.random() * 2 - 1) * (headshot ? 90 : 70);
      s.vy = ny * 30 + 40 + Math.random() * (headshot ? 110 : 70);
      s.vz = nz * 40 + (Math.random() * 2 - 1) * (headshot ? 90 : 70);
      this.writeParticle(this.sparkBatch, s);
    }
    publish(this.sparkBatch);
  }

  spawnBlood(x: number, y: number, z: number, dx: number, dy: number, dz: number): void {
    this.spawnSparks(x, y, z, false, dx, dy, dz);
    for (let n = 0; n < 5; n++) {
      const s = startParticle(this.sparks, this.sparkBatch, 0.2, x, y, z, n);
      s.color = BLOOD;
      s.vx = dx * 50 + (Math.random() * 2 - 1) * 40;
      s.vy = 30 + Math.random() * 50;
      s.vz = dz * 50 + (Math.random() * 2 - 1) * 40;
      this.writeParticle(this.sparkBatch, s);
    }
    publish(this.sparkBatch);
  }

  spawnBrass(x: number, y: number, z: number, rx: number, rz: number): void {
    const b = startParticle(this.brass, this.brassBatch, 1.6, x, y, z);
    b.rotation!.set(Math.random() * 3, Math.random() * 3, Math.random() * 3);
    b.vx = rx * (80 + Math.random() * 40) + (Math.random() * 2 - 1) * 14;
    b.vy = 60 + Math.random() * 40;
    b.vz = rz * (80 + Math.random() * 40) + (Math.random() * 2 - 1) * 14;
    this.writeParticle(this.brassBatch, b);
    publish(this.brassBatch);
  }

  spawnBarrelSmoke(x: number, y: number, z: number, dx: number, dy: number, dz: number): void {
    const s = startParticle(this.smoke, this.spriteBatch, SMOKE_LIFE, x + dx * 10, y + dy * 10, z + dz * 10);
    s.size = 5;
    s.vx = dx * 18 + (Math.random() * 2 - 1) * 6;
    s.vy = 16 + Math.random() * 10;
    s.vz = dz * 18 + (Math.random() * 2 - 1) * 6;
    this.writeParticle(this.spriteBatch, s);
    this.spriteColors.setW(s.slot, 0.45);
    publish(this.spriteBatch);
  }

  update(dt: number): void {
    if (this.tracerCount) this.stepTracers(dt);
    if (this.decals.count) this.stepDecals(dt);
    for (let i = 0; i < this.popups.length; i++) {
      const p = this.popups[i]!;
      if (!p.active) continue;
      p.life -= dt;
      p.y += 28 * dt;
      if (p.life <= 0) p.active = false;
    }
    this.stepParticles(this.sparks, this.sparkBatch, dt, 420, 0);
    this.stepParticles(this.debris, this.debrisBatch, dt, 680, 8);
    this.stepParticles(this.brass, this.brassBatch, dt, 820, 14);
    if (this.spriteBatch.count) {
      const puffs = this.stepSprites(this.puffs, dt, PUFF_LIFE, 0);
      publish(this.spriteBatch, this.stepSprites(this.smoke, dt, SMOKE_LIFE, puffs));
    }
    if (this.muzzle > 0) this.muzzle -= dt;
  }

  private stepTracers(dt: number): void {
    let live = 0;
    const positions = this.tracerPositions;
    const colors = this.tracerColors;
    for (let i = 0; i < this.tracerCount; i++) {
      const life = this.tracerLife[i]! - dt;
      if (life <= 0) continue;
      this.tracerLife[live] = life;
      const dst = live * 2;
      if (live !== i) {
        positions.copyAt(dst, positions, i * 2);
        positions.copyAt(dst + 1, positions, i * 2 + 1);
        colors.copyAt(dst, colors, i * 2);
        colors.copyAt(dst + 1, colors, i * 2 + 1);
      }
      colors.setW(dst, life / TRACER_LIFE);
      colors.setW(dst + 1, life / TRACER_LIFE);
      live++;
    }
    if (live !== this.tracerCount) {
      this.setTracerCount(live);
      positions.needsUpdate = true;
    }
    colors.needsUpdate = true;
  }

  private stepDecals(dt: number): void {
    let live = 0;
    let fading = false;
    const matrices = this.decals.instanceMatrix;
    for (let i = 0; i < this.decals.count; i++) {
      const life = this.decalLife[i]! - dt;
      if (life <= 0) continue;
      this.decalLife[live] = life;
      if (live !== i) matrices.copyAt(live, matrices, i);
      if (live !== i || life < DECAL_FADE) {
        this.decalColors.setW(live, DECAL_OPACITY * Math.min(1, life / DECAL_FADE));
        fading = true;
      }
      live++;
    }
    // Stationary holes need no uploads between spawn and fade-out.
    if (live !== this.decals.count) publish(this.decals, live);
    else if (fading) this.decalColors.needsUpdate = true;
  }

  private spawnPuff(x: number, y: number, z: number): void {
    const p = startParticle(this.puffs, this.spriteBatch, PUFF_LIFE, x, y, z);
    p.size = 14;
    p.vx = (Math.random() * 2 - 1) * 8;
    p.vy = 18 + Math.random() * 10;
    p.vz = (Math.random() * 2 - 1) * 8;
    this.writeParticle(this.spriteBatch, p);
    this.spriteColors.setW(p.slot, 0.62);
    publish(this.spriteBatch);
  }

  private spawnDebris(x: number, y: number, z: number, nx: number, ny: number, nz: number): void {
    for (let n = 0; n < 3; n++) {
      const d = startParticle(this.debris, this.debrisBatch, 0.4, x, y, z, n);
      d.vx = nx * 50 + (Math.random() * 2 - 1) * 40;
      d.vy = ny * 20 + 30 + Math.random() * 50;
      d.vz = nz * 50 + (Math.random() * 2 - 1) * 40;
      this.writeParticle(this.debrisBatch, d);
    }
    publish(this.debrisBatch);
  }

  private writeParticle(batch: THREE.InstancedMesh, p: Particle): void {
    if (p.rotation) this.matrix.makeRotationFromEuler(p.rotation);
    else this.matrix.makeScale(p.size, p.size, p.size);
    batch.setMatrixAt(p.slot, this.matrix.setPosition(p.position));
    if (batch.instanceColor) batch.setColorAt(p.slot, p.color);
  }

  private stepParticles(list: Particle[], batch: THREE.InstancedMesh, dt: number, gravity: number, spin: number): void {
    if (!batch.count) return;
    let live = 0;
    for (let i = 0; i < list.length; i++) {
      const p = list[i]!;
      if (!p.active) continue;
      p.life -= dt;
      if (p.life <= 0) {
        p.active = false;
        continue;
      }
      p.vy -= gravity * dt;
      p.position.x += p.vx * dt;
      p.position.y += p.vy * dt;
      p.position.z += p.vz * dt;
      if (p.rotation) {
        p.rotation.x += dt * spin;
        p.rotation.z += dt * spin * 0.7;
        if (p.position.y < 1.5 && p.vy < 0) {
          p.position.y = 1.5;
          p.vy *= -0.32;
          p.vx *= 0.64;
          p.vz *= 0.64;
        }
      }
      p.slot = live++;
      this.writeParticle(batch, p);
    }
    publish(batch, live);
  }

  private stepSprites(list: Particle[], dt: number, maxLife: number, live: number): number {
    for (let i = 0; i < list.length; i++) {
      const p = list[i]!;
      if (!p.active) continue;
      p.life -= dt;
      if (p.life <= 0) {
        p.active = false;
        continue;
      }
      p.position.x += p.vx * dt;
      p.position.y += p.vy * dt;
      p.position.z += p.vz * dt;
      const u = p.life / maxLife;
      p.size = 12 + (1 - u) * 22;
      p.slot = live++;
      this.writeParticle(this.spriteBatch, p);
      this.spriteColors.setW(p.slot, 0.55 * u);
    }
    return live;
  }
}
