import * as THREE from 'three';

const TAU = Math.PI * 2;
const spread = (n: number): number => (Math.random() * 2 - 1) * n;
const pick = <T>(list: readonly T[]): T => list[Math.floor(Math.random() * list.length)]!;

interface Bit {
  life: number;
  span: number;
  readonly at: THREE.Vector3;
  readonly v: THREE.Vector3;
  readonly turn: THREE.Euler;
  readonly spin: THREE.Vector3;
  readonly size: THREE.Vector3;
  readonly color: THREE.Color;
  gravity: number;
  drag: number;
  floor: number;
  /** Pulled toward here, for the black hole. */
  readonly home: THREE.Vector3;
  pull: number;
}

/** Solid pieces that fly, spin, bounce and shrink away, in one draw. */
class Bits {
  readonly mesh: THREE.InstancedMesh;
  private readonly pool: Bit[];
  private readonly dummy = new THREE.Object3D();
  private cursor = 0;
  private live = false;

  constructor(geometry: THREE.BufferGeometry, material: THREE.Material, size: number) {
    this.mesh = new THREE.InstancedMesh(geometry, material, size);
    this.mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(size * 3).fill(1), 3).setUsage(THREE.DynamicDrawUsage);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.frustumCulled = false;
    this.mesh.count = 0;
    this.mesh.visible = false;
    this.pool = Array.from({ length: size }, () => ({
      life: 0, span: 1, at: new THREE.Vector3(), v: new THREE.Vector3(), turn: new THREE.Euler(), spin: new THREE.Vector3(),
      size: new THREE.Vector3(1, 1, 1), color: new THREE.Color(), gravity: 0, drag: 0, floor: -1e9, home: new THREE.Vector3(), pull: 0,
    }));
  }

  add(x: number, y: number, z: number, span: number): Bit {
    const b = this.pool[this.cursor = (this.cursor + 1) % this.pool.length]!;
    b.life = b.span = span;
    b.at.set(x, y, z);
    b.turn.set(Math.random() * TAU, Math.random() * TAU, Math.random() * TAU);
    b.gravity = b.drag = b.pull = 0;
    b.floor = -1e9;
    this.live = true;
    return b;
  }

  update(dt: number): void {
    if (!this.live) return;
    const { mesh, dummy } = this;
    let n = 0;
    for (const b of this.pool) {
      if (b.life <= 0) continue;
      b.life -= dt;
      if (b.life <= 0) continue;
      if (b.pull) {
        // Falls in on a curve: toward the centre, and sideways around it.
        const dx = b.home.x - b.at.x, dy = b.home.y - b.at.y, dz = b.home.z - b.at.z, k = b.pull * dt * (1.4 - b.life / b.span);
        b.v.x += (dx * 9 - dz * 5) * k; b.v.y += dy * 11 * k; b.v.z += (dz * 9 + dx * 5) * k;
      }
      b.v.y -= b.gravity * dt;
      b.v.multiplyScalar(Math.exp(-b.drag * dt));
      b.at.addScaledVector(b.v, dt);
      if (b.at.y < b.floor && b.v.y < 0) {
        b.at.y = b.floor;
        b.v.y *= -0.42; b.v.x *= 0.7; b.v.z *= 0.7;
        b.spin.multiplyScalar(0.6);
      }
      b.turn.x += b.spin.x * dt; b.turn.y += b.spin.y * dt; b.turn.z += b.spin.z * dt;
      dummy.position.copy(b.at);
      dummy.rotation.copy(b.turn);
      dummy.scale.copy(b.size).multiplyScalar(Math.min(1, b.life / (b.span * 0.35)));
      dummy.updateMatrix();
      mesh.setMatrixAt(n, dummy.matrix);
      mesh.setColorAt(n++, b.color);
    }
    mesh.count = n;
    mesh.visible = this.live = n > 0;
    if (!n) return;
    mesh.instanceMatrix.needsUpdate = true;
    mesh.instanceColor!.needsUpdate = true;
  }

  reset(): void {
    for (const b of this.pool) b.life = 0;
    this.mesh.count = 0;
    this.mesh.visible = this.live = false;
  }
}

const BILLBOARD = `
  attribute vec4 state; varying vec2 p; varying float t; varying float seed;
  void main() {
    p = position.xy * 2.; t = state.x; seed = state.y;
    float unit = length(modelMatrix[0].xyz);
    vec4 view = modelViewMatrix * vec4(instanceMatrix[3].xyz, 1.);
    view.xy += position.xy * state.z * unit;
    gl_Position = projectionMatrix * view;
  }`;
const NOISE = `
  float h(float n) { return fract(sin(n * 127.1) * 43758.5453); }
  float n1(float x) { float i = floor(x), f = fract(x); f = f * f * (3. - 2. * f); return mix(h(i), h(i + 1.), f); }`;

/** Flat, shaded shapes: a flash, a flame, a bolt, a hole. `state` is progress, seed and size. */
class Quads {
  readonly mesh: THREE.InstancedMesh<THREE.PlaneGeometry, THREE.ShaderMaterial>;
  private readonly state: THREE.InstancedBufferAttribute;
  private readonly live: { x: number; y: number; z: number; vy: number; life: number; span: number; seed: number; size: number; grow: number }[] = [];
  private readonly matrix = new THREE.Matrix4();
  private readonly capacity: number;

  constructor(capacity: number, fragmentShader: string, vertexShader = BILLBOARD, blending: THREE.Blending = THREE.AdditiveBlending) {
    this.capacity = capacity;
    this.state = new THREE.InstancedBufferAttribute(new Float32Array(capacity * 4), 4).setUsage(THREE.DynamicDrawUsage);
    const quad = new THREE.PlaneGeometry();
    quad.setAttribute('state', this.state);
    this.mesh = new THREE.InstancedMesh(quad, new THREE.ShaderMaterial({
      vertexShader, fragmentShader: `varying vec2 p; varying float t; varying float seed;\n${NOISE}\n${fragmentShader}`,
      transparent: true, depthWrite: false, blending, side: THREE.DoubleSide,
    }), capacity);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 4;
    this.mesh.count = 0;
    this.mesh.visible = false;
  }

  add(x: number, y: number, z: number, span: number, size: number, grow = 0, vy = 0): void {
    if (this.live.length >= this.capacity) this.live.shift();
    this.live.push({ x, y, z, vy, life: span, span, seed: Math.random() * 90, size, grow });
  }

  update(dt: number): void {
    if (!this.live.length && !this.mesh.visible) return;
    let n = 0;
    for (const q of this.live) {
      q.life -= dt;
      if (q.life <= 0) continue;
      q.y += q.vy * dt;
      const t = 1 - q.life / q.span;
      this.mesh.setMatrixAt(n, this.matrix.makeTranslation(q.x, q.y, q.z));
      this.state.setXYZW(n, t, q.seed, q.size * (1 + q.grow * t), 0);
      this.live[n++] = q;
    }
    this.live.length = n;
    this.mesh.count = n;
    this.mesh.visible = n > 0;
    if (n) this.mesh.instanceMatrix.needsUpdate = this.state.needsUpdate = true;
  }

  reset(): void {
    this.live.length = 0;
    this.mesh.count = 0;
    this.mesh.visible = false;
  }
}

const CONFETTI = [0xefb50e, 0xff4d5e, 0x43c6ff, 0x5fe08a, 0xffffff, 0xb277ff];
const PIXELS = [0x37e6ff, 0xff3fa4, 0xffe14d, 0xffffff, 0x7a5cff];
const EMBERS = [0xffd257, 0xff8a1f, 0xff4a12];
const VOID = [0xb277ff, 0x6a3bff, 0xff7ad9, 0xffc36b];

/** What a kill leaves behind, chosen by whoever scored it. Works in arena
 * units (40 to a metre). Scale the group down to use it on the lobby stage. */
export class KillEffects {
  readonly group = new THREE.Group();
  private readonly coins: Bits;
  private readonly bits = new Bits(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial({ toneMapped: false }), 320);
  private readonly ring = new Quads(6, `
    void main() {
      float r = length(p), edge = mix(.12, 1., sqrt(t));
      float a = smoothstep(edge - .3, edge, r) * (1. - smoothstep(edge, edge + .015, r)) * (1. - t);
      gl_FragColor = vec4(vec3(1., .74, .24) * a * 1.5, a);
    }`, `
    attribute vec4 state; varying vec2 p; varying float t; varying float seed;
    void main() {
      p = position.xy * 2.; t = state.x; seed = state.y;
      vec3 at = instanceMatrix[3].xyz + vec3(position.x, 0., -position.y) * state.z;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(at, 1.);
    }`);
  private readonly flash = new Quads(12, `
    void main() {
      float r = length(p), a = pow(max(0., 1. - r), 2.4) * pow(1. - t, 1.6);
      gl_FragColor = vec4(mix(vec3(1., .62, .18), vec3(1., .97, .86), a) * a * 1.7, a);
    }`);
  private readonly flames = new Quads(80, `
    void main() {
      vec2 q = p; q.x += (n1(q.y * 2.4 - t * 6. + seed) - .5) * .7 * (q.y + 1.);
      float r = length(q * vec2(1.15, .92)), heat = max(0., 1. - r) * (1. - t);
      vec3 c = mix(vec3(.75, .08, .01), vec3(1., .5, .06), smoothstep(.1, .45, heat));
      c = mix(c, vec3(1., .93, .6), smoothstep(.45, .85, heat));
      float a = smoothstep(0., .3, heat);
      gl_FragColor = vec4(c * a * 1.25, a);
    }`);
  private readonly bolts = new Quads(4, `
    float path(float y) { return (n1(y * 5. + seed) - .5) * .55 + (n1(y * 17. + seed * 3.) - .5) * .22 + (n1(y * 43. + seed) - .5) * .07; }
    void main() {
      float y = p.y * .5 + .5, taper = smoothstep(0., .04, y), k = floor(t * 7.);
      float bend = path(y * 2.6 + k * .7) * smoothstep(0., .3, y);
      float d = abs(p.x - bend), glow = .016 / (d + .008) * taper;
      float fork = y > .3 && y < .72 ? .006 / (abs(p.x - bend - (y - .72) * 1.1 - path(y * 6. + 9.) * .25) + .008) : 0.;
      float a = (glow + fork) * (1. - t) * (.65 + .35 * h(k + seed)) * smoothstep(1., .55, abs(p.x));
      gl_FragColor = vec4(mix(vec3(.42, .55, 1.), vec3(1.), smoothstep(.6, 1.6, glow)) * a, min(1., a));
    }`, `
    attribute vec4 state; varying vec2 p; varying float t; varying float seed;
    void main() {
      p = position.xy * 2.; t = state.x; seed = state.y;
      vec4 view = modelViewMatrix * vec4(instanceMatrix[3].xyz + vec3(0., (position.y + .5) * state.z, 0.), 1.);
      view.x += position.x * state.z * .42 * length(modelMatrix[0].xyz);
      gl_Position = projectionMatrix * view;
    }`);
  private readonly holes = new Quads(4, `
    void main() {
      float open = smoothstep(0., .22, t) * (1. - smoothstep(.8, 1., t));
      vec2 q = p / max(.02, open);
      float r = length(q), a = atan(q.y, q.x);
      float core = 1. - smoothstep(.27, .3, r), halo = smoothstep(.28, .33, r) * pow(max(0., 1. - (r - .33) / .4), 3.);
      vec2 disc = vec2(q.x, (q.y - q.x * .18) * 4.2);
      float d = length(disc), swirl = .62 + .38 * sin(atan(disc.y, disc.x) * 3. - t * 42. + d * 14.);
      float belt = smoothstep(.36, .44, d) * (1. - smoothstep(.72, .98, d)) * swirl * (q.y - q.x * .18 < 0. || r > .29 ? 1. : 0.);
      vec3 c = vec3(1., .72, .38) * belt * 1.5 + mix(vec3(.55, .3, 1.), vec3(1.), .4) * halo * (.8 + .2 * sin(a * 2. + t * 20.));
      gl_FragColor = vec4(c, clamp(max(core, max(belt, halo)), 0., 1.));
    }`, BILLBOARD, THREE.NormalBlending);

  constructor() {
    const coin = new THREE.CylinderGeometry(2.7, 2.7, 0.75, 14);
    this.coins = new Bits(coin, new THREE.MeshStandardMaterial({ color: 0xf3b81d, emissive: 0x8a5500, emissiveIntensity: 0.55, metalness: 0.45, roughness: 0.28 }), 120);
    this.group.add(this.coins.mesh, this.bits.mesh, ...[this.ring, this.flash, this.flames, this.bolts, this.holes].map(q => q.mesh));
  }

  /** `y` is the ground they stood on. */
  burst(kind: string, x: number, y: number, z: number): void {
    const chest = y + 40;
    switch (kind) {
      case 'confetti': return this.confetti(x, chest, z, y);
      case 'inferno': return this.inferno(x, y, z);
      case 'pixels': return this.pixels(x, chest, z, y);
      case 'bolt': return this.bolt(x, y, z);
      case 'blackhole': return this.blackhole(x, chest, z);
      default: this.coinBurst(x, chest, z, y);
    }
  }

  private coinBurst(x: number, y: number, z: number, floor: number): void {
    this.flash.add(x, y, z, 0.24, 90, 0.5);
    this.ring.add(x, floor + 1.2, z, 0.5, 120);
    for (let i = 0; i < 24; i++) {
      const c = this.coins.add(x + spread(7), y + spread(14), z + spread(7), 1.15 + Math.random() * 0.6), a = Math.random() * TAU, speed = 40 + Math.random() * 105;
      c.v.set(Math.cos(a) * speed, 130 + Math.random() * 170, Math.sin(a) * speed);
      c.spin.set(spread(18), spread(6), spread(18));
      c.size.setScalar(0.8 + Math.random() * 0.5);
      c.color.setHex(0xffffff);
      c.gravity = 640;
      c.floor = floor + 1.2;
    }
  }

  private confetti(x: number, y: number, z: number, floor: number): void {
    this.flash.add(x, y, z, 0.16, 70, 0.4);
    for (let i = 0; i < 90; i++) {
      const c = this.bits.add(x + spread(6), y + spread(12), z + spread(6), 1.3 + Math.random() * 1.1), a = Math.random() * TAU, speed = 60 + Math.random() * 230;
      c.v.set(Math.cos(a) * speed, 110 + Math.random() * 270, Math.sin(a) * speed);
      c.spin.set(spread(13), spread(13), spread(13));
      c.size.set(3.4, 0.3, 2.1);
      c.color.setHex(pick(CONFETTI));
      c.gravity = 190;
      c.drag = 2.9;
      c.floor = floor + 0.6;
    }
  }

  private inferno(x: number, y: number, z: number): void {
    this.flash.add(x, y + 34, z, 0.3, 150, 0.6);
    for (let i = 0; i < 26; i++) {
      const a = Math.random() * TAU, r = Math.random() * 17;
      this.flames.add(x + Math.cos(a) * r, y + 8 + Math.random() * 46, z + Math.sin(a) * r, 0.4 + Math.random() * 0.6, 34 + Math.random() * 30, -0.35, 60 + Math.random() * 110);
    }
    for (let i = 0; i < 26; i++) {
      const e = this.bits.add(x + spread(14), y + 12 + Math.random() * 40, z + spread(14), 0.7 + Math.random() * 0.8);
      e.v.set(spread(70), 70 + Math.random() * 170, spread(70));
      e.spin.set(spread(9), spread(9), spread(9));
      e.size.setScalar(0.8 + Math.random() * 1.2);
      e.color.setHex(pick(EMBERS));
      e.gravity = -20;
      e.drag = 1.2;
    }
  }

  private pixels(x: number, y: number, z: number, floor: number): void {
    // The body goes to blocks where it stood, then the blocks go everywhere.
    for (let i = 0; i < 70; i++) {
      const px = spread(13), py = spread(32), pz = spread(8), b = this.bits.add(x + px, y + py, z + pz, 0.55 + Math.random() * 0.55);
      b.turn.set(0, 0, 0);
      b.v.set(px * 9 + spread(34), py * 3.2 + 60 + Math.random() * 60, pz * 13 + spread(34));
      b.spin.set(0, 0, 0);
      b.size.setScalar(3 + Math.floor(Math.random() * 3) * 1.5);
      b.color.setHex(pick(PIXELS));
      b.gravity = 300;
      b.floor = floor + 2;
    }
  }

  private bolt(x: number, y: number, z: number): void {
    this.bolts.add(x, y, z, 0.42, 620);
    this.flash.add(x, y + 18, z, 0.3, 210, 0.3);
    this.ring.add(x, y + 1.2, z, 0.45, 170);
    for (let i = 0; i < 34; i++) {
      const s = this.bits.add(x, y + 4, z, 0.25 + Math.random() * 0.45), a = Math.random() * TAU, speed = 70 + Math.random() * 210;
      s.v.set(Math.cos(a) * speed, 40 + Math.random() * 190, Math.sin(a) * speed);
      s.spin.set(spread(8), spread(8), spread(8));
      s.size.set(0.8, 0.8, 3.4);
      s.color.setHex(Math.random() < 0.5 ? 0xffffff : 0x8fa6ff);
      s.gravity = 420;
      s.floor = y + 0.8;
    }
  }

  private blackhole(x: number, y: number, z: number): void {
    this.holes.add(x, y, z, 1.15, 118);
    for (let i = 0; i < 70; i++) {
      const a = Math.random() * TAU, r = 22 + Math.random() * 44, b = this.bits.add(x + Math.cos(a) * r, y + spread(26), z + Math.sin(a) * r, 0.6 + Math.random() * 0.5);
      b.v.set(-Math.sin(a) * 95, spread(20), Math.cos(a) * 95);
      b.spin.set(spread(10), spread(10), spread(10));
      b.size.setScalar(0.9 + Math.random() * 1.9);
      b.color.setHex(pick(VOID));
      b.home.set(x, y, z);
      b.pull = 13;
      b.drag = 1.4;
    }
  }

  update(dt: number): void {
    this.coins.update(dt);
    this.bits.update(dt);
    this.ring.update(dt);
    this.flash.update(dt);
    this.flames.update(dt);
    this.bolts.update(dt);
    this.holes.update(dt);
  }

  reset(): void {
    this.coins.reset();
    this.bits.reset();
    for (const q of [this.ring, this.flash, this.flames, this.bolts, this.holes]) q.reset();
  }
}
