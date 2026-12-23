import * as THREE from 'three';
import { POWER_RETURN, type ArenaMap, type PowerKind } from '../maps/map.ts';
import { worldWeapon } from './characterBatch.ts';
import { Facets, SIDES } from './geometry.ts';
import { disposeTree } from './resources.ts';

const POWER_COLORS: Record<PowerKind, number> = { health: 0x46e08a, armor: 0x4aa8ff, speed: 0x37e6ff, double: 0xb25cff, rail: 0xffb51f };
/** A spot this map has, but this match does not use. */
const ABSENT = 60;

function model(kind: PowerKind): Facets {
  const f = new Facets(), c = POWER_COLORS[kind];
  switch (kind) {
    case 'health':
      f.box(0xf2f5f7, 0, 0, 0, 17, 13, 9, 2);
      for (const s of SIDES) f.box(c, 0, 0, s * 4.7, 9.5, 3.4, 0.9).box(c, 0, 0, s * 4.7, 3.4, 9.5, 0.9);
      return f.box(0xaab6c1, 0, 7.4, 0, 7, 2.2, 3, 0.8);
    case 'armor':
      return f.plate(0xdcecff, 2.1, 4.2, [[-8, 8], [0, 10.5], [8, 8], [7.2, -2], [0, -11], [-7.2, -2]])
        .plate(c, 3.2, 6.4, [[-5.7, 5.8], [0, 7.7], [5.7, 5.8], [5, -1.4], [0, -7.8], [-5, -1.4]]);
    case 'speed':
      return f.plate(c, 2, 4, [[2.4, 12], [-7.5, -1.6], [-0.6, -1.6]]).plate(c, 2, 4, [[-2.4, -12], [7.5, 1.6], [0.6, 1.6]])
        .plate(c, 2, 4, [[-4.4, -1.7], [2.2, -1.7], [4.4, 1.7], [-2.2, 1.7]]);
    case 'double':
      f.tube(c, [0, 0, 0], [0, 11.5, 0], 8.6, 0.2, 6).tube(0x7c33d6, [0, -11.5, 0], [0, 0, 0], 0.2, 8.6, 6);
      return f.tube(0xf0ddff, [0, -0.6, 0], [0, 0.6, 0], 9.2, 9.2, 6);
    case 'rail': return f;
  }
}

/** Vertex colours that shine a little by themselves, so items read in shade. */
function glowing(): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.32, metalness: 0.15 });
  m.customProgramCacheKey = () => 'pickup';
  m.onBeforeCompile = shader => {
    shader.fragmentShader = shader.fragmentShader.replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += vColor.rgb * vColor.rgb * .85;');
  };
  return m;
}

interface Spot {
  kind: PowerKind;
  item: THREE.Object3D;
  timer: THREE.Sprite;
  draw: CanvasRenderingContext2D;
  second: number;
  /** Eases the item in when it returns and out when somebody takes it. */
  size: number;
  x: number; y: number; z: number;
}

/** Jump pads and power-ups, with a clock over every one that is gone. */
export class Pickups {
  private readonly scene: THREE.Scene;
  private readonly root = new THREE.Group();
  private readonly clock = { value: 0 };
  private readonly spots: Spot[] = [];
  private rings?: THREE.InstancedMesh;
  private state?: THREE.InstancedBufferAttribute;
  private map?: ArenaMap;

  constructor(scene: THREE.Scene) { this.scene = scene; }

  /** Solo play leaves the power-ups out, but the pads work everywhere. */
  build(map: ArenaMap, powers: boolean): void {
    if (this.map === map && powers === this.spots.length > 0) return;
    this.clear();
    this.map = map;
    this.scene.add(this.root);
    this.pads(map);
    if (powers) this.powers(map);
  }

  private pads(map: ArenaMap): void {
    if (!map.pads.length) return;
    const rim = new Facets();
    for (const p of map.pads) {
      const r = p.r;
      rim.tube(0x18202a, [p.x, p.y, p.z], [p.x, p.y + 1.7, p.z], r + 5, r + 3.2, 24).tube(0x39464f, [p.x, p.y + 1.7, p.z], [p.x, p.y + 2, p.z], r + 2.2, r + 1.8, 24);
      for (let i = 0; i < 8; i++) {
        const a = (i + 0.5) * Math.PI / 4;
        rim.box(0xefb50e, p.x + Math.sin(a) * (r + 3.6), p.y + 1.1, p.z + Math.cos(a) * (r + 3.6), 5.5, 1.6, 1.8, 0, 0, a);
      }
    }
    const base = rim.attach(this.root, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.5, metalness: 0.4 }));
    base.receiveShadow = true;
    const disc = new THREE.InstancedMesh(new THREE.PlaneGeometry().rotateX(-Math.PI / 2), new THREE.ShaderMaterial({
      uniforms: { t: this.clock }, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3,
      vertexShader: 'varying vec2 p; void main() { p = position.xz * 2.; gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.); }',
      fragmentShader: `varying vec2 p; uniform float t;
        void main() {
          float r = length(p); if (r > 1.) discard;
          // Chevrons running the way it throws you.
          float s = fract((p.y + abs(p.x) * .75) * 1.7 + t * 1.5), arrow = smoothstep(.0, .06, s) * smoothstep(.42, .36, s) * smoothstep(.62, .52, abs(p.x)) * smoothstep(.95, .75, r);
          float edge = smoothstep(.86, .93, r) * smoothstep(1., .97, r);
          vec3 c = vec3(.02, .03, .045) + vec3(1., .66, .1) * (arrow * 1.25 + edge * 1.1) + vec3(.35, .2, .02) * (1. - r);
          gl_FragColor = vec4(c, .96);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    }), map.pads.length);
    // A faint column of light, to find it from across the map.
    const beam = new THREE.InstancedMesh(new THREE.CylinderGeometry(1, 0.86, 1, 24, 1, true).translate(0, 0.5, 0), new THREE.ShaderMaterial({
      uniforms: { t: this.clock }, transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending,
      vertexShader: 'varying vec2 v; void main() { v = uv; gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.); }',
      fragmentShader: `varying vec2 v; uniform float t;
        void main() { float a = pow(1. - v.y, 2.6) * (.26 + .12 * sin(v.y * 26. - t * 7.)); gl_FragColor = vec4(vec3(1., .7, .2) * a, a); }`,
    }), map.pads.length);
    const o = new THREE.Object3D();
    map.pads.forEach((p, i) => {
      o.position.set(p.x, p.y + 2.05, p.z);
      o.rotation.y = Math.atan2(p.tx - p.x, p.tz - p.z) + Math.PI;
      o.scale.set(p.r * 2, 1, p.r * 2);
      o.updateMatrix();
      disc.setMatrixAt(i, o.matrix);
      o.scale.set(p.r * 0.96, 78, p.r * 0.96);
      o.updateMatrix();
      beam.setMatrixAt(i, o.matrix);
    });
    disc.renderOrder = 2;
    beam.renderOrder = 3;
    for (const mesh of [disc, beam]) { mesh.computeBoundingSphere(); this.root.add(mesh); }
  }

  private powers(map: ArenaMap): void {
    const n = map.powers.length;
    if (!n) return;
    const base = new Facets();
    map.powers.forEach(p => {
      const c = POWER_COLORS[p.kind];
      base.tube(0x1b232d, [p.x, p.y, p.z], [p.x, p.y + 2.2, p.z], 19, 16.5, 20).tube(c, [p.x, p.y + 2.2, p.z], [p.x, p.y + 2.5, p.z], 13.6, 13.6, 20).tube(0x232d38, [p.x, p.y + 2.5, p.z], [p.x, p.y + 2.9, p.z], 11.6, 11.2, 20);
      if (p.kind !== 'rail') return;
      // The crate it came in, lid off.
      for (const s of SIDES) base.box(0x8a6420, p.x + s * 31, p.y + 4.5, p.z, 9, 9, 21, 1).box(0xefb50e, p.x + s * 31, p.y + 8.4, p.z, 9.6, 1.6, 21.6, 0.4);
    });
    const plinth = base.attach(this.root, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.5, metalness: 0.35 }));
    plinth.receiveShadow = true;

    const ring = new THREE.PlaneGeometry().rotateX(-Math.PI / 2), tint = new Float32Array(n * 3), color = new THREE.Color();
    this.state = new THREE.InstancedBufferAttribute(new Float32Array(n).fill(1), 1).setUsage(THREE.DynamicDrawUsage);
    ring.setAttribute('filled', this.state);
    ring.setAttribute('tint', new THREE.InstancedBufferAttribute(tint, 3));
    this.rings = new THREE.InstancedMesh(ring, new THREE.ShaderMaterial({
      uniforms: { t: this.clock }, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
      vertexShader: `attribute float filled; attribute vec3 tint; varying vec2 p; varying float f; varying vec3 c;
        void main() { p = position.xz * 2.; f = filled; c = tint; gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.); }`,
      fragmentShader: `varying vec2 p; varying float f; varying vec3 c; uniform float t;
        void main() {
          float r = length(p), a = atan(p.x, -p.y) / 6.28318 + .5, line = smoothstep(.8, .85, r) * smoothstep(.98, .93, r);
          float full = step(.999, f), glow = pow(max(0., 1. - r), 1.6) * full * (.75 + .2 * sin(t * 3.));
          float v = line * mix(.16, 1.25, step(a, f)) * (.85 + .15 * full * sin(t * 4.)) + glow;
          gl_FragColor = vec4(c * v, v);
          #include <colorspace_fragment>
        }`,
    }), n);
    const o = new THREE.Object3D();
    map.powers.forEach((p, i) => {
      o.position.set(p.x, p.y + 3.1, p.z);
      o.scale.set(47, 1, 47);
      o.updateMatrix();
      this.rings!.setMatrixAt(i, o.matrix);
      color.setHex(POWER_COLORS[p.kind]).toArray(tint, i * 3);
      this.spots.push(this.spot(p.kind, p.x, p.y, p.z));
    });
    this.rings.renderOrder = 2;
    this.rings.computeBoundingSphere();
    this.root.add(this.rings);
  }

  private spot(kind: PowerKind, x: number, y: number, z: number): Spot {
    let item: THREE.Object3D;
    if (kind === 'rail') {
      const gun = worldWeapon('rail');
      item = new THREE.Group();
      gun.root.scale.setScalar(54);
      gun.root.position.z = 14;
      item.add(gun.root);
    } else {
      item = new THREE.Mesh(model(kind).geometry(), glowing());
    }
    const canvas = document.createElement('canvas');
    canvas.width = 128;
    canvas.height = 64;
    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.generateMipmaps = false;
    texture.minFilter = THREE.LinearFilter;
    const timer = new THREE.Sprite(new THREE.SpriteMaterial({ map: texture, transparent: true, depthWrite: false, fog: false, toneMapped: false }));
    timer.position.set(x, y + 34, z);
    timer.scale.set(52, 26, 1);
    timer.visible = false;
    timer.renderOrder = 3;
    this.root.add(item, timer);
    return { kind, item, timer, draw: canvas.getContext('2d')!, second: -1, size: 1, x, y, z };
  }

  /** `powers` is seconds until each spot is full again. `first` hears about every one just taken. */
  update(dt: number, powers: readonly number[] | null, taken?: (kind: PowerKind, x: number, y: number, z: number) => void): void {
    this.clock.value = (this.clock.value + dt) % 1000;
    if (!this.spots.length) return;
    const t = this.clock.value;
    this.spots.forEach((s, i) => {
      const left = powers?.[i] ?? ABSENT, gone = left >= ABSENT, ready = left <= 0;
      if (!ready && s.second === 0) taken?.(s.kind, s.x, s.y, s.z);
      const second = gone ? -2 : Math.ceil(left);
      s.size += ((ready ? 1 : 0) - s.size) * (1 - Math.exp(-14 * dt));
      s.item.visible = s.size > 0.02;
      if (s.item.visible) {
        s.item.position.set(s.x, s.y + (s.kind === 'rail' ? 27 : 24) + Math.sin(t * 2.2 + i) * 2.4, s.z);
        s.item.rotation.y = t * (s.kind === 'rail' ? 0.9 : 1.7) + i;
        s.item.scale.setScalar(s.size * (ready ? 1 + Math.max(0, Math.sin(s.size * Math.PI)) * 0.3 : 1 + (1 - s.size) * 0.8));
      }
      s.timer.visible = !ready && !gone;
      this.state!.setX(i, ready ? 1 : gone ? 0 : 1 - Math.min(1, left / POWER_RETURN[s.kind]));
      if (second === s.second) return;
      s.second = second;
      if (second <= 0) return;
      const c = s.draw;
      c.clearRect(0, 0, 128, 64);
      c.font = '800 48px "Barlow", Arial, sans-serif';
      c.textAlign = 'center';
      c.textBaseline = 'middle';
      c.lineWidth = 8;
      c.lineJoin = 'round';
      c.strokeStyle = '#04070cd0';
      c.strokeText(String(second), 64, 34);
      c.fillStyle = `#${POWER_COLORS[s.kind].toString(16).padStart(6, '0')}`;
      c.fillText(String(second), 64, 34);
      s.timer.material.map!.needsUpdate = true;
    });
    this.state!.needsUpdate = true;
  }

  clear(): void {
    if (this.root.children.length) disposeTree(this.root);
    this.spots.length = 0;
    this.rings = this.state = this.map = undefined;
  }
}
