import * as THREE from 'three';
import { alloy, Facets, HALF_PI, luminous, SIDES } from '../engine/geometry.ts';
import { ARENAS, buildBrushes, type ArenaId } from '../maps/map.ts';
import { canvas, randomSequence, texture } from '../maps/materials.ts';
import { panorama } from '../maps/skyline.ts';

const INK = 0x101820, STEEL = 0x39495b, TRIM = 0x758ba1, PLATE = 0x253341;
const TEAL = 0x00e676, GOLD = 0xeda83e;

/** Draw the actual cover layout with the player's starting direction facing up. */
function briefing(id: ArenaId): HTMLCanvasElement {
  return canvas(512, 336, c => {
    c.fillStyle = '#081e29';
    c.fillRect(0, 0, 512, 336);
    c.fillStyle = '#183643';
    for (let x = 0; x < 512; x += 24) c.fillRect(x, 0, 1, 336);
    for (let y = 0; y < 336; y += 24) c.fillRect(0, y, 512, 1);
    c.save();
    c.translate(164, 168);
    c.scale(-0.215, -0.215);
    for (const b of buildBrushes(id)) {
      if (b.piece === 'floor' || b.miny > 100) continue;
      c.fillStyle = b.kind === 'wall' ? '#487485' : b.kind === 'metal' ? '#86afbf' : '#296158';
      c.fillRect(b.minx, b.minz, b.maxx - b.minx, b.maxz - b.minz);
    }
    c.restore();
    c.lineWidth = 2;
    c.strokeStyle = '#91ffe38a';
    for (const radius of [53, 100, 146]) {
      c.beginPath(); c.arc(164, 168, radius, 0, Math.PI * 2); c.stroke();
    }
    c.fillStyle = '#f9bf64';
    for (const [x, y] of [[136, 75], [236, 132], [90, 106]] as const) {
      c.beginPath(); c.arc(x, y, 6, 0, Math.PI * 2); c.fill();
    }
    c.fillStyle = '#62ffbc';
    c.beginPath(); c.moveTo(164, 265); c.lineTo(175, 286); c.lineTo(164, 282); c.lineTo(153, 286); c.fill();
    c.fillRect(329, 108, 52, 5);
    c.font = 'bold 33px Arial';
    c.fillStyle = '#ddf8ff';
    ARENAS[id].toUpperCase().split(' ').forEach((line, i) => c.fillText(line, 328, 156 + 38 * i, 167));
    c.font = 'bold 19px monospace';
    c.fillStyle = '#76d1c1';
    c.fillText(id === 'apex' ? 'HELIPAD' : 'COURTYARD', 330, 230);
  });
}

function terminal(parent: THREE.Group, side: number, max: number) {
  const frame = new THREE.Group();
  frame.position.set(side * 2.07, 1.83, -1.98);
  frame.rotation.y = -side * 0.49;
  frame.scale.setScalar(0.91);
  const shell = new Facets().box(INK, 0, 0, 0, 1.36, 0.92, 0.1, 0.025)
    .box(STEEL, 0, -0.068, -0.13, 0.46, 1.4, 0.12, 0.02)
    .box(PLATE, 0, -1.125, -0.13, 0.22, 2.25, 0.12, 0.02);
  for (const s of SIDES) shell.box(TRIM, s * 0.66, 0, 0.045, 0.018, 0.89, 0.018);
  shell.attach(frame, alloy());
  const display = briefing(side < 0 ? 'mirage' : 'apex');
  const screen = new THREE.Mesh(new THREE.PlaneGeometry(1.28, 0.84),
    new THREE.MeshBasicMaterial({ map: texture(display, max), toneMapped: false }));
  screen.position.z = 0.051;
  const sweep = canvas(256, 256, c => {
    const glow = c.createConicGradient(0, 128, 128);
    glow.addColorStop(0.78, '#00e67600');
    glow.addColorStop(1, '#00e67699');
    c.fillStyle = glow;
    c.fillRect(0, 0, 256, 256);
    c.fillStyle = '#8bffcf';
    c.fillRect(128, 127, 128, 2);
  });
  const radar = new THREE.Mesh(new THREE.CircleGeometry(0.365, 48),
    new THREE.MeshBasicMaterial({ map: texture(sweep, max), toneMapped: false, transparent: true, depthWrite: false }));
  radar.position.set(-0.23, 0, 0.054);
  frame.add(screen, radar);
  parent.add(frame);
  return (time: number) => { radar.rotation.z = side - time * 1.26; };
}

function deck(parent: THREE.Group, max: number): void {
  const pad = new Facets();
  const light = new Facets();
  pad.tube(INK, [0, -0.254, 0], [0, -0.063, 0], 1.82, 1.76, 48)
    .tube(STEEL, [0, -0.063, 0], [0, -0.026, 0], 1.72, 1.69, 48)
    .tube(PLATE, [0, -0.025, 0], [0, -0.004, 0], 1.48, 1.48, 64);
  for (let i = 0; i < 64; i++) {
    const a = i * Math.PI / 32;
    const dx = Math.sin(a), dz = Math.cos(a);
    pad.box(i % 8 === 0 ? GOLD : TRIM, dx * 1.565, -0.024, dz * 1.565, 0.021, 0.009, i % 8 ? 0.072 : 0.145, 0, 0, a)
      .box(INK, dx * 1.36, -0.003, dz * 1.36, 0.006, 0.002, 0.224, 0, 0, a);
    if (i % 8 !== 0) light.box(TEAL, dx * 1.157, -0.0008, dz * 1.157, 0.111, 0.006, 0.013, 0, 0, a);
    if (i % 4 === 0) pad.box(INK, dx * 1.71, -0.042, dz * 1.71, 0.24, 0.064, 0.056, 0.008, 0, a);
  }
  const structure = pad.attach(parent, alloy(0.63, 0.36));
  structure.receiveShadow = true;
  light.attach(parent, luminous());
  const plate = canvas(768, 768, ctx => {
    ctx.translate(384, 384);
    ctx.fillStyle = '#354856';
    ctx.beginPath(); ctx.arc(0, 0, 383, 0, Math.PI * 2); ctx.fill();
    for (const r of [373, 341, 326, 248, 183]) {
      ctx.lineWidth = r === 341 ? 3 : 1.2;
      ctx.strokeStyle = r === 341 ? '#14252e' : '#53646f';
      ctx.beginPath(); ctx.arc(0, 0, r, 0, Math.PI * 2); ctx.stroke();
    }
    for (let i = 0; i < 96; i++) {
      ctx.rotate(Math.PI / 48);
      ctx.fillStyle = i % 12 === 0 ? '#b7d0d2' : '#64818a';
      ctx.fillRect(-1, 350, 2, i % 12 === 0 ? 18 : 8);
    }
    for (const s of SIDES) {
      const blob = ctx.createRadialGradient(s * 79, 5, 6, s * 79, 5, 150);
      blob.addColorStop(0, '#030a10'); blob.addColorStop(0.48, '#04101b88'); blob.addColorStop(1, '#04101b00');
      ctx.fillStyle = blob;
      ctx.fillRect(-380, -380, 760, 760);
    }
  });
  const center = new THREE.Mesh(new THREE.CircleGeometry(1.119, 80), new THREE.MeshStandardMaterial({
    map: texture(plate, max), roughness: 0.66, metalness: 0.27,
  }));
  center.rotation.x = -HALF_PI;
  center.receiveShadow = true;
  parent.add(center);
}

function structure(parent: THREE.Group): void {
  const metal = new Facets(), light = new Facets();
  metal.box(0x425464, 0, -0.305, -2.2, 20, 0.17, 14)
    .box(INK, 0, 3.88, -0.35, 13.5, 0.28, 9);
  for (let i = -7; i <= 7; i++) {
    metal.box(PLATE, i * 1.17, -0.217, -2, 0.028, 0.008, 13);
    metal.box(INK, 0, -0.217, i * 1.17, 17, 0.009, 0.022);
  }
  for (const s of SIDES) {
    const x = s * 3.38;
    metal.box(STEEL, x, 1.96, -3.82, 0.57, 4.6, 0.54, 0.042)
      .box(INK, s * 5.3, 1.91, -3.9, 3.64, 4.82, 0.37)
      .box(TRIM, x * 0.947, 2.02, -3.54, 0.08, 4.63, 0.1)
      .box(INK, x * 0.862, 2.9, -3.35, 0.32, 3.16, 0.43, 0.03, 0, 0, s * 0.7)
      .box(STEEL, x * 0.87, 2.9, -3.082, 0.215, 3.1, 0.18, 0.018, 0, 0, s * 0.7)
      .box(PLATE, x * 0.96, 0.41, -3.48, 0.84, 1.48, 0.89, 0.05)
      .box(0xc18135, x * 0.96, 0.54, -3.48, 0.86, 0.14, 0.91, 0.016)
      .box(0xac8e5c, s * 1.915, -0.213, -3.1, 0.075, 0.016, 11.21);
    for (let i = 0; i < 11; i++) {
      metal.box(PLATE, s * 4.65, i * 0.36, -3.7, 2.5, 0.22, 0.33);
      metal.box(INK, s * 2.33, -0.208, 2.16 - i * 0.71, 0.36, 0.02, 0.56);
      light.box(0xffc36d, s * 2.33, -0.191, 2.16 - i * 0.71, 0.062, 0.027, 0.42);
    }
    for (const z of [0.72, -0.83, -2.39]) {
      metal.box(INK, s * 3.75, 1.84, z, 0.52, 4.12, 0.44, 0.025)
        .box(TRIM, s * 3.61, 2.87, z + 0.22, 0.12, 2.05, 0.12)
        .box(STEEL, 0, 3.71, z, 8.14, 0.33, 0.29, 0.04);
      light.box(0xdff9ff, s * 2.42, 3.51, z, 2.16, 0.07, 0.14);
    }
    light.box(0xffcf89, s * 3.1, 1.94, -3.239, 0.045, 1.52, 0.042)
      .box(0xb7eaff, x * 0.857, 2.9, -2.99, 0.044, 2.78, 0.059, 0, 0, 0, s * 0.7);
    for (let n = 0; n < 4; n++) {
      const cx = s * (2.76 + 0.5 * (n % 2)), cz = -1.14 - 0.78 * (n >> 1);
      const h = 0.66 + (n % 3) * 0.13;
      metal.box(PLATE, cx, h / 2 - 0.22, cz, 0.46, h, 0.71, 0.027);
      metal.box(INK, cx, h - 0.31, cz, 0.49, 0.122, 0.74, 0.02);
      metal.box(GOLD, cx + s * 0.12, h - 0.26, cz, 0.043, 0.115, 0.75);
    }
  }
  metal.box(INK, 0, 3.45, -3.82, 7.4, 0.72, 0.66)
    .box(STEEL, 0, 3.21, -3.47, 6.93, 0.24, 0.083)
    .box(NAVY_RAIL, 0, -0.17, -5.8, 12, 0.22, 0.3);
  for (let i = -7; i <= 7; i++) {
    metal.box(STEEL, i * 0.8, 0.18, -5.86, 0.045, 0.72, 0.052);
    if (i % 2 === 0) light.box(0xffac49, i * 0.8, 0.53, -5.86, 0.052, 0.07, 0.052);
  }
  for (const y of [0.13, 0.481]) metal.box(NAVY_RAIL, 0, y, -5.86, 11.72, 0.033, 0.037);
  for (let i = -2; i <= 2; i++) light.box(0xe0f7ff, i * 0.75, 3.09, -3.45, 0.65, 0.044, 0.071);
  const mesh = metal.attach(parent, alloy(0.61, 0.36));
  mesh.receiveShadow = true;
  light.attach(parent, luminous());
}
const NAVY_RAIL = 0x304961;

function atmosphere(parent: THREE.Group): THREE.Points {
  const shafts = new THREE.ShaderMaterial({
    transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide,
    vertexShader: `varying vec2 v;
      void main(){v=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
    fragmentShader: `varying vec2 v;
      void main(){
        float falloff = smoothstep(0.,.3,v.y)*(1.-smoothstep(.68,1.,v.y));
        float beam = pow(max(0.,sin(v.x*3.14159)),1.7);
        gl_FragColor=vec4(1.,.81,.48,.145*beam*falloff);
      }`,
  });
  for (let i = 0; i < 5; i++) {
    const ray = new THREE.Mesh(new THREE.PlaneGeometry(i % 2 === 0 ? 0.23 : 0.92, 5.9), shafts);
    ray.position.set(1.34 - i * 0.81, 1.51, -0.542 - i * 0.261);
    ray.rotation.z = -0.77;
    parent.add(ray);
  }
  const random = randomSequence(116);
  const flecks = Float32Array.from({ length: 282 }, (_, i) => random() * (i % 3 === 1 ? 3.6 : 5.1) - (i % 3 === 1 ? 0.1 : 2.85));
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(flecks, 3));
  const dust = new THREE.Points(geo, new THREE.PointsMaterial({
    size: 0.009, color: 0xffeac9, opacity: 0.54, depthWrite: false, transparent: true,
  }));
  parent.add(dust);
  return dust;
}

export class Hangar {
  private readonly left: ReturnType<typeof terminal>;
  private readonly right: ReturnType<typeof terminal>;
  private readonly dust: THREE.Points;
  private time = 0;

  constructor(scene: THREE.Scene, max: number, mobile: boolean) {
    scene.background = new THREE.Color(0xabc6d6);
    scene.fog = new THREE.Fog(0xffebce, 3.6, 22);
    const distant = new THREE.Group();
    distant.scale.setScalar(0.0078);
    panorama(distant, 'apex', max);
    scene.add(distant);
    const key = new THREE.DirectionalLight(0xffe0b5, 3.6);
    key.position.set(3.8, 5, 2.6);
    key.castShadow = true;
    Object.assign(key.shadow.camera, { left: -2, right: 2, top: 2, bottom: -2, near: 0.12, far: 14 });
    key.shadow.camera.updateProjectionMatrix();
    key.shadow.mapSize.setScalar(mobile ? 512 : 1024);
    key.shadow.normalBias = 0.004;
    key.shadow.bias = -0.0004;
    const rim = new THREE.DirectionalLight(0xffdc9f, 4.6);
    rim.position.set(2.1, 2.2, -3.8);
    const fill = new THREE.DirectionalLight(0x8ecaff, 2.13);
    fill.position.set(-2.3, 1.72, 0.71);
    scene.add(new THREE.HemisphereLight(0xd5eaff, 0x718295, 1.23), key, rim, fill);
    const stage = new THREE.Group();
    scene.add(stage);
    structure(stage);
    deck(stage, max);
    this.left = terminal(stage, -1, max);
    this.right = terminal(stage, 1, max);
    this.dust = atmosphere(stage);
  }

  update(dt: number): void {
    this.time += dt;
    this.left(this.time);
    this.right(this.time);
    this.dust.position.set(0.21 * Math.sin(this.time * 0.42), 0.14 * Math.cos(this.time * 0.6), 0);
  }
}
