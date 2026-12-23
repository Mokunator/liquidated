import * as THREE from 'three';
import { HALF_PI, SIDES } from '../engine/geometry.ts';
import { sceneTime } from '../engine/sceneTime.ts';
import type { Arena, Solid } from './map.ts';
import { canvas, contact, dimensions, grit, randomSequence, type Art } from './materials.ts';
import { container, crate, hazard, lamp, railing, tread } from './props.ts';

const NAVY = 0x24405f, WHITE = 0xeef0ec, RED = 0xb0382f, YELLOW = 0xeab021, IRON = 0x2b353f, GREY = 0x7f8c96, PALE = 0xc9ced0;
const TEAL = 0x2a6f74, TEAL_DARK = 0x1f565b, CONCRETE = 0xb8b1a4, DECK = 0x7a4a3c, BRICK = 0xa9573b;
export const WATER_LEVEL = -26;

/** Sun on water: a flat plane, a few travelling waves and a lot of glitter. */
export function sea(root: THREE.Object3D, minx: number, minz: number, maxx: number, maxz: number, sun: THREE.Vector3): void {
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(maxx - minx, maxz - minz), new THREE.ShaderMaterial({
    uniforms: { t: sceneTime, sun: { value: sun.clone().normalize() }, ...THREE.UniformsUtils.clone(THREE.UniformsLib.fog) }, fog: true,
    vertexShader: `varying vec3 at; varying vec3 seen;
      #include <fog_pars_vertex>
      void main() {
        vec4 w = modelMatrix * vec4(position, 1.); at = w.xyz; seen = cameraPosition - w.xyz;
        vec4 mvPosition = viewMatrix * w; gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }`,
    fragmentShader: `varying vec3 at; varying vec3 seen; uniform float t; uniform vec3 sun;
      #include <fog_pars_fragment>
      vec2 wave(vec2 p, vec2 dir, float k, float speed, float high) { return dir * cos(dot(p, dir) * k + t * speed) * k * high; }
      void main() {
        vec2 p = at.xz; float far = length(seen);
        vec2 slope = wave(p, vec2(.8, .6), .021, .9, 2.6) + wave(p, vec2(-.5, .86), .037, 1.35, 1.5) + wave(p, vec2(.98, -.2), .083, 2.1, .62)
          + wave(p + slope_seed(p), vec2(-.72, -.69), .17, 3., .3) + wave(p, vec2(.3, .95), .29, 3.9, .15);
        slope *= 1. / (1. + far * .0009);
        vec3 n = normalize(vec3(-slope.x, 1., -slope.y)), v = normalize(seen);
        float fresnel = .03 + .97 * pow(1. - max(0., dot(n, v)), 5.);
        vec3 r = reflect(-v, n); r.y = abs(r.y);
        vec3 air = mix(vec3(1., .84, .66), vec3(.3, .55, .82), smoothstep(0., .55, r.y));
        vec3 deep = mix(vec3(.012, .11, .14), vec3(.03, .23, .25), .5 + .5 * n.x * 4.);
        float shine = pow(max(0., dot(r, sun)), 190.) * 5. + pow(max(0., dot(r, sun)), 14.) * .22;
        gl_FragColor = vec4(mix(deep, air, fresnel) + vec3(1., .8, .5) * shine, 1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        #include <fog_fragment>
      }`.replace(' + slope_seed(p)', ''),
  }));
  mesh.rotation.x = -HALF_PI;
  mesh.position.set((minx + maxx) / 2, WATER_LEVEL, (minz + maxz) / 2);
  root.add(mesh);
}

function concrete(): HTMLCanvasElement {
  return canvas(512, 512, c => {
    const rng = randomSequence(77);
    c.fillStyle = '#b2aa9b';
    c.fillRect(0, 0, 512, 512);
    for (let i = 0; i < 2; i++) for (let j = 0; j < 2; j++) {
      c.fillStyle = `hsl(38 ${10 + rng() * 5}% ${65 + rng() * 5}%)`;
      c.fillRect(i * 256 + 1.5, j * 256 + 1.5, 253, 253);
    }
    for (let i = 0; i < 60; i++) {
      c.fillStyle = i % 3 ? '#4a42380d' : '#ffffff14';
      c.beginPath(); c.ellipse(rng() * 512, rng() * 512, rng() * 50 + 5, rng() * 26 + 4, rng() * 3, 0, 7); c.fill();
    }
    c.strokeStyle = '#4d463b52';
    c.lineWidth = 1.2;
    for (let i = 0; i < 5; i++) {
      c.beginPath();
      let x = rng() * 512, y = rng() * 512;
      c.moveTo(x, y);
      for (let j = 0; j < 7; j++) c.lineTo(x += rng() * 44 - 22, y += rng() * 44 - 18);
      c.stroke();
    }
    grit(c, 15);
  });
}

function ship(a: Art, hull: Solid): void {
  const { x, z, w, h, d } = dimensions(hull), m = a.steel, water = WATER_LEVEL - 6;
  m.box(NAVY, x, (h + 18) / 2, z, w, h - 18, d).box(RED, x, (18 + water) / 2, z, w + 0.6, 18 - water, d)
    .box(WHITE, x, h - 9, z, w + 1.6, 9, d).box(DECK, x, h - 0.6, z, w - 4, 1.4, d);
  for (let i = -9; i <= 9; i++) for (const s of SIDES) m.box(0x1d3550, x + s * (w / 2 + 0.6), h / 2 + 8, i * 66, 2.4, h - 40, 5);
  for (let i = -15; i <= 15; i++) m.box(0x653b2f, x, h + 0.2, i * 41, w - 8, 0.4, 1.6);
  // Bow and stern carry on over the water, past where anybody can walk.
  const deck = (sign: number, profile: [number, number, number][]): void => {
    for (let i = 1; i < profile.length; i++) {
      const [z0, w0, u0] = profile[i - 1]!, [z1, w1, u1] = profile[i]!;
      const ring = (q: number, half: number, up: number, flare: number): [number, number, number][] => [
        [x - half * flare ** 2, water, sign * q], [x + half * flare ** 2, water, sign * q], [x + half * flare, 18, sign * q], [x + half, h + up, sign * q], [x - half, h + up, sign * q], [x - half * flare, 18, sign * q],
      ];
      const lo = ring(z0, w0 / 2, u0, i > 1 ? 0.86 : 1), hi = ring(z1, w1 / 2, u1, 0.86);
      for (let k = 0; k < 6; k++) {
        const n = (k + 1) % 6, color = k === 0 ? RED : k === 1 || k === 5 ? RED : k === 3 ? DECK : NAVY;
        if (sign < 0) m.panel(color, lo[k]!, hi[k]!, hi[n]!, lo[n]!); else m.panel(color, lo[n]!, hi[n]!, hi[k]!, lo[k]!);
      }
      for (const s of SIDES) {
        const from: [number, number, number] = [x + s * w0 / 2, h + u0 + 14, sign * z0], to: [number, number, number] = [x + s * w1 / 2, h + u1 + 14, sign * z1];
        m.tube(WHITE, from, to, 9, 9, 4);
      }
    }
  };
  deck(-1, [[640, 376, 0], [740, 350, 6], [840, 262, 18], [915, 130, 32], [955, 8, 44]]);
  deck(1, [[640, 376, 0], [760, 366, 0], [810, 318, 4], [828, 250, 6]]);
  for (const s of SIDES) {
    hazard(m, x, h + 0.9, s * 630, w - 8, 1, 12);
    m.tube(IRON, [x - 60, h, s * 690], [x - 60, h + 26, s * 690], 15, 15, 12).tube(IRON, [x + 60, h, s * 690], [x + 60, h + 26, s * 690], 15, 15, 12);
    a.label('LIQUIDATED', x + w / 2 + 3, 66, s * 330, 250, '#eef0ec', '', HALF_PI);
  }
  // The edge you jump off, and the ropes that hold her.
  hazard(m, x + w / 2 - 4, h + 0.9, 0, 7, 1, d - 40);
  for (const q of [-600, -250, 250, 600]) {
    m.tube(0x222b33, [-852, 0, q], [-852, 17, q], 10, 9, 10).tube(0x222b33, [-852, 17, q], [-852, 23, q], 14, 14, 10);
    a.trim.tube(0xd9c79b, [-852, 13, q], [-873, 44, q * 1.03], 2.2, 2.2, 5).tube(0xd9c79b, [-873, 44, q * 1.03], [-884, h - 6, q * 1.05], 2.2, 2.2, 5);
  }
  for (let i = -11; i <= 11; i++) a.trim.tube(0x1c2229, [-868, -16, i * 104], [-868, -2, i * 104], 15, 15, 10);
}

function bridgehouse(a: Art, b: Solid): void {
  const { x, z, w, h, d } = dimensions(b), m = a.steel, base = b.miny;
  m.box(WHITE, x, base + h / 2, z, w, h, d, 3);
  for (let i = 0; i < 3; i++) {
    const y = base + 46 + i * 70;
    m.box(PALE, x, y + 34, z, w + 9, 5, d + 9, 1);
    for (const s of SIDES) {
      for (let k = -3; k <= 3; k++) m.box(i === 2 ? 0x17324a : 0x274f6b, x + s * (w / 2 + 0.8), y, z + k * 40, 2, i === 2 ? 34 : 24, i === 2 ? 37 : 22, 0.5);
      for (let k = -2; k <= 2; k++) m.box(i === 2 ? 0x17324a : 0x274f6b, x + k * 38, y, z + s * (d / 2 + 0.8), i === 2 ? 35 : 22, i === 2 ? 34 : 24, 2, 0.5);
    }
    if (i === 2) continue;
    for (const s of SIDES) for (const up of [16, 30]) m.box(YELLOW, x + s * (w / 2 + 12), y - 34 + up, z, 2, 2, d + 24);
  }
  m.box(WHITE, x, base + h + 8, z, w + 26, 16, d + 60, 3).box(0x3b4853, x, base + h + 18, z, w - 30, 5, d - 40);
  // Funnel, mast and the boats.
  m.loft(NAVY, [[base + h + 16, 92, 118, x - 20, z], [base + h + 110, 78, 96, x - 28, z]], 0.24).loft(YELLOW, [[base + h + 66, 87.5, 110, x - 24.5, z], [base + h + 88, 84, 105, x - 26, z]], 0.24)
    .loft(IRON, [[base + h + 109, 80, 98, x - 28, z], [base + h + 118, 78, 95, x - 28.5, z]], 0.24);
  a.label('LIQD', x + 23, base + h + 50, z, 74, '#f4c22c', '', HALF_PI);
  m.tube(WHITE, [x + 66, base + h + 16, z], [x + 66, base + h + 170, z], 5, 2.5).box(WHITE, x + 66, base + h + 120, z, 4, 4, 90).box(PALE, x + 66, base + h + 137, z, 9, 7, 58, 2);
  a.lamps.box(0xff5142, x + 66, base + h + 173, z, 6, 6, 6);
  for (const s of SIDES) {
    a.trim.loft(0xee7a25, [[base + 74, 26, 76, x + 4, z + s * (d / 2 + 26)], [base + 86, 40, 104, x + 4, z + s * (d / 2 + 26)], [base + 98, 38, 100, x + 4, z + s * (d / 2 + 26)], [base + 110, 20, 62, x + 4, z + s * (d / 2 + 26)]], 0.26);
    for (const q of SIDES) m.tube(IRON, [x + q * 34, base + 60, z + s * (d / 2)], [x + q * 34, base + 122, z + s * (d / 2 + 26)], 3, 3, 6);
  }
}

function shed(a: Art, b: Solid): void {
  const { x, y, z, w, h, d } = dimensions(b), m = a.steel, along = w > d, long = Math.max(w, d), base = b.piece === 'lintel' ? 0 : 34;
  m.box(TEAL, x, y, z, w - 4, h, d - (along ? 4 : 0));
  if (base) a.plaster.box(CONCRETE, x, base / 2, z, w + 2, base, d + (along ? 2 : 0));
  for (let i = 0, n = Math.round(long / 14); i < n; i++) {
    const u = ((i + 0.5) / n - 0.5) * long;
    for (const s of SIDES) m.box(i % 2 ? TEAL : TEAL_DARK, x + (along ? u : s * (w / 2 - 1.2)), b.miny + (h + base) / 2, z + (along ? s * (d / 2 - 1.2) : u), along ? 7 : 2.4, h - base, along ? 2.4 : 7);
  }
  if (b.piece === 'lintel') hazard(m, x, b.miny + 6, z, along ? long : w + 2, 11, along ? d + 2 : long);
  m.box(0xd7dcdb, x, b.maxy - 3, z, w + 5, 6, d + 5);
}

function roof(a: Art, b: Solid): void {
  const { x, z, w, h, d } = dimensions(b), m = a.steel;
  m.box(0x8b979d, x, b.miny + h / 2, z, w + 16, h, d, 1);
  for (let i = 0, n = Math.round(w / 26); i <= n; i++) m.box(0x9fabb0, x - w / 2 + i * w / n, b.maxy + 1.5, z, 6, 4, d);
  for (let i = 0, n = Math.max(1, Math.round(d / 95)); i <= n; i++) {
    const at = z - d / 2 + 6 + i * (d - 12) / n;
    m.box(IRON, x, b.miny - 7, at, w, 8, 6).box(IRON, x, b.miny - 34, at, w, 5, 5);
    for (let k = -4; k <= 4; k++) m.box(0x414e59, x + k * w / 9, b.miny - 20, at, 4, 34, 3, 0, 0, 0, k % 2 ? 0.7 : -0.7);
  }
}

function crane(a: Art, arena: Arena): void {
  const m = a.steel, yellow = 0xe2a21c;
  for (const b of arena.brushes) {
    const { x, y, z, w, h, d } = dimensions(b);
    if (b.piece === 'leg') {
      m.box(yellow, x, y, z, w - 6, h, d - 6, 2).box(IRON, x, 13, z, w + 8, 26, d + 22, 3);
      hazard(m, x, 40, z, w - 4, 26, d - 4);
      for (const s of SIDES) {
        for (let i = 0; i < 6; i++) m.box(0xc48a14, x + s * (w / 2 - 2), 95 + i * 62, z, 3, 5, d - 14, 0, i % 2 ? 0.7 : -0.7);
        m.tube(0x1b2229, [x + s * 25, 9, z - 24], [x + s * 25, 9, z + 24], 9, 9, 12);
      }
    } else if (b.piece === 'girder') {
      m.box(yellow, x, y, z, w, h, d, 2);
      const along = w > d;
      for (let i = 0, long = Math.max(w, d), n = Math.round(long / 34); i < n; i++) {
        const u = ((i + 0.5) / n - 0.5) * long;
        for (const s of SIDES) m.box(0xc48a14, x + (along ? u : s * (w / 2 + 0.6)), y, z + (along ? s * (d / 2 + 0.6) : u), along ? 4 : 2, h + 6, along ? 2 : 4, 0, along ? 0 : i % 2 ? 0.75 : -0.75, 0, along ? i % 2 ? 0.75 : -0.75 : 0);
      }
    } else if (b.piece === 'perch') {
      // A cargo platform slung from the trolley.
      m.box(0x4b5862, x, y, z, w, h, d, 2).box(0x8f7a4a, x, b.maxy - 0.4, z, w - 10, 1.4, d - 10);
      for (let i = -3; i <= 3; i++) m.box(0x6f5d36, x + i * 22, b.maxy + 0.4, z, 2, 0.6, d - 12);
      for (const s of SIDES) {
        hazard(m, x, y, z + s * (d / 2 + 0.6), w, h - 4, 2);
        hazard(m, x + s * (w / 2 + 0.6), y, z, 2, h - 4, d);
        for (const q of SIDES) a.trim.tube(0x1c2329, [x + s * (w / 2 - 6), b.maxy, z + q * (d / 2 - 6)], [x + s * 16, 498, z + q * 16], 1.8, 1.8, 5);
      }
      m.box(IRON, x, 512, z, 78, 34, 78, 4).box(0xf0c13d, x, 540, z, 96, 14, 290, 2);
      a.label('SWL 40T', x, 540, z + 146, 62, '#1d252c');
      a.label('SWL 40T', x, 540, z - 146, 62, '#1d252c', '', Math.PI);
    }
  }
  // The boom reaching out over the ship, and the driver's cab.
  for (const s of SIDES) {
    m.box(yellow, -330, 574, s * 58, 1060, 26, 20, 2);
    for (let i = 0; i < 13; i++) m.box(0xc48a14, -820 + i * 82, 574, 0, 6, 8, 116);
    m.tube(IRON, [-140, 590, s * 58], [-140, 760, 0], 6, 5, 6).tube(0x1c2329, [-140, 758, 0], [-830, 588, s * 58], 2.4, 2.4, 5).tube(0x1c2329, [-140, 758, 0], [290, 560, s * 100], 2.4, 2.4, 5);
  }
  m.box(WHITE, -212, 524, 84, 66, 58, 60, 5).box(0x1b3b50, -238, 522, 84, 18, 38, 52, 2).box(IRON, 180, 588, 0, 170, 60, 130, 5);
  a.lamps.box(0xff5142, -140, 768, 0, 8, 8, 8).box(0xff5142, -856, 592, 0, 8, 8, 8);
  for (const s of SIDES) a.lamps.box(0xffe3ad, -140, 556, s * 118, 26, 3, 12).box(0xffe3ad, 300, 556, s * 118, 26, 3, 12);
}

function truck(a: Art, b: Solid): void {
  const { x, z, w, h, d } = dimensions(b), m = a.steel, face = Math.sign(z), cab = z - face * (d / 2 - 40);
  m.box(b.color, x, 74, cab, w - 6, 88, 76, 9).box(0x17303f, x, 88, cab - face * 37, w - 18, 34, 5, 2).box(WHITE, x, 116, cab + face * 6, w - 22, 6, 52, 2);
  for (const s of SIDES) m.box(0x17303f, x + s * (w / 2 - 3), 90, cab - face * 8, 4, 28, 34, 1).box(IRON, x + s * 34, 34, cab - face * 39, 18, 12, 6, 2);
  a.lamps.box(0xffe9b8, x - 34, 34, cab - face * 42.5, 12, 7, 1).box(0xffe9b8, x + 34, 34, cab - face * 42.5, 12, 7, 1);
  m.box(IRON, x, 28, z, w - 30, 12, d - 8, 2);
  const load = z + face * 40;
  m.box(0xd9dcd8, x, 78, load, w, h - 38, d - 86, 2).box(0xa9b2b4, x, h - 1, load, w + 2, 4, d - 84);
  for (const s of SIDES) {
    a.label('GOLD CO', x + s * (w / 2 + 0.7), 82, load, 128, '#c98f12', '', s * HALF_PI);
    for (const q of [-96, 62, 96]) m.tube(0x14181c, [x + s * (w / 2 - 20), 19, z + face * q], [x + s * (w / 2), 19, z + face * q], 19, 19, 14).tube(GREY, [x + s * (w / 2), 19, z + face * q], [x + s * (w / 2 + 1), 19, z + face * q], 9, 9, 10);
  }
}

function office(a: Art, b: Solid): void {
  const { x, z, w, h, d } = dimensions(b), t = a.trim;
  a.plaster.box(BRICK, x, h / 2, z, w, h, d);
  t.box(0xe9dcc3, x, 102, z, w + 5, 9, d + 5).box(0xe9dcc3, x, h - 3, z, w + 12, 12, d + 12).box(0x6f6a62, x, 12, z, w + 4, 24, d + 4);
  for (const s of SIDES) {
    for (let i = -1; i <= 1; i++) for (const y of [58, 150]) {
      t.box(0xe9dcc3, x + i * 74, y, z + s * (d / 2 + 1), 50, 56, 3).box(0x1f3f53, x + i * 74, y, z + s * (d / 2 + 2.4), 42, 48, 2).box(0xe9dcc3, x + i * 74, y, z + s * (d / 2 + 3.4), 3, 48, 1.4);
    }
    for (let i = -1; i <= 1; i += 2) for (const y of [58, 150]) {
      t.box(0xe9dcc3, x + s * (w / 2 + 1), y, z + i * 46, 3, 56, 46).box(0x1f3f53, x + s * (w / 2 + 2.4), y, z + i * 46, 2, 48, 38);
    }
  }
  a.steel.box(PALE, x - 52, h + 22, z, 70, 34, 56, 3).box(IRON, x - 52, h + 40, z, 50, 3, 40).tube(GREY, [x + 60, h, z + 30], [x + 60, h + 74, z + 30], 9, 9, 10);
}

export function harbour(a: Art, arena: Arena): void {
  const names = ['LIQD LINE', 'GOLD CO', 'NORTHWAY', 'BLOCK & SONS', 'LIQD LINE', 'MARGIN BAY'];
  let n = 0;
  for (const b of arena.brushes) {
    const { x, y, z, w, h, d } = dimensions(b);
    switch (b.piece) {
      case 'perimeter': {
        const along = w > d, long = Math.max(w, d);
        a.plaster.box(CONCRETE, x, 32, z, w, 64, d);
        a.steel.box(0x9aa5aa, x, 64 + (h - 64) / 2, z, along ? w : 10, h - 64, along ? 10 : d).box(0x5d6b75, x, h, z, along ? w : 14, 6, along ? 14 : d);
        for (let i = 0, k = Math.round(long / 13); i < k; i++) {
          const u = ((i + 0.5) / k - 0.5) * long;
          a.steel.box(i % 2 ? 0x8e9a9f : 0xa7b1b4, x + (along ? u : 0), 64 + (h - 64) / 2, z + (along ? 0 : u), along ? 7 : 12.5, h - 66, along ? 12.5 : 7);
        }
        for (let i = 0, k = Math.round(long / 160); i <= k; i++) {
          const u = (i / k - 0.5) * (long - 14);
          a.steel.box(IRON, x + (along ? u : 0), h / 2 + 8, z + (along ? 0 : u), 14, h + 16, 14, 2);
        }
        break;
      }
      case 'hull': ship(a, b); break;
      case 'bulwark': a.steel.box(NAVY, x, y - 10, z, w, h + 20, d).box(WHITE, x, h - 3, z, w + 3, 8, d); break;
      case 'bridgehouse': bridgehouse(a, b); break;
      case 'hatch':
        a.steel.box(b.color, x, y, z, w, h, d, 3).box(IRON, x, b.miny + 6, z, w + 4, 12, d + 4, 1);
        for (let i = -1; i <= 1; i++) a.steel.box(PALE, x, b.maxy + 1, z + i * d * 0.3, w - 8, 3, 6);
        break;
      case 'shed': case 'lintel': shed(a, b); break;
      case 'shedroof': roof(a, b); break;
      case 'mezzanine':
        a.steel.box(0x55626d, x, y, z, w, h, d).box(0x707e8a, x, b.maxy - 0.6, z, w, 1.4, d);
        hazard(a.steel, x - w / 2 - 0.6, y, z, 2, h - 2, d);
        for (let i = -5; i <= 5; i++) a.steel.box(IRON, x, b.miny - 4, z + i * 52, w, 8, 6);
        break;
      case 'post': a.steel.box(YELLOW, x, y, z, w - 3, h, d - 3).box(IRON, x, 6, z, w + 6, 12, d + 6, 1); break;
      case 'railing': railing(a.steel, b); break;
      case 'rack': {
        const goods = [0xb98149, 0x3f7f86, 0xa63c3a, 0xd9c79b, 0x7f8c96];
        for (const s of SIDES) for (let i = 0; i <= 3; i++) a.steel.box(0x2c5a8c, x + s * (w / 2 - 3), y, z + (i / 3 - 0.5) * (d - 6), 6, h, 6);
        for (let k = 0; k < 3; k++) {
          const at = 4 + k * 52;
          a.steel.box(b.color, x, at + 3, z, w, 7, d);
          for (let i = 0; i < 4; i++) {
            const tall = 30 + (i * 7 + k * 5) % 13;
            a.trim.box(goods[(i + k * 2) % 5]!, x, at + 7 + tall / 2, z + (i - 1.5) * (d / 4), w - 9, tall, d / 4 - 7, 1);
          }
        }
        break;
      }
      case 'stairs': tread(a, b, w < d); break;
      case 'container': container(a, b, names[n++ % names.length]!, b.color === 0xd9a531 || b.color === 0xc4ced4 ? '#25323c' : '#fff3dc'); break;
      case 'crate': crate(a, b); break;
      case 'office': office(a, b); break;
      case 'truck': truck(a, b); break;
      case 'barrier':
        a.plaster.loft(0xd9d2c4, [[0, w, d], [h * 0.3, w, d], [h, w * (w > d ? 1 : 0.5), d * (w > d ? 0.5 : 1)]].map(([q, bw, bd]) => [q!, bw!, bd!, x, z]), 0.02);
        hazard(a.steel, x, h * 0.12, z, w + 1, 7, d + 1);
        break;
    }
  }
  crane(a, arena);
  // Names, numbers and lanes. Vector paint, so it stays sharp at any distance.
  const line = (x: number, z: number, w: number, d: number, color = 0xf2ead6) => a.trim.box(color, x, 0.12, z, w, 0.36, d);
  for (const s of SIDES) {
    line(-866, s * 640, 5, 1240, YELLOW);
    for (const x of [-140, 300]) a.steel.box(0x5a5148, x, 0.6, s * 260, 9, 1.4, 440).box(0x3a342e, x, 0.4, s * 260, 24, 0.7, 440);
    for (let i = 0; i < 9; i++) line(-30 + i * 74, s * 640, 40, 5);
    for (let i = 0; i < 5; i++) line(730, s * (400 + i * 130), 5, 70);
    for (let i = 0; i < 8; i++) line(740, s * (18 + i * 0) + (i - 3.5) * 22, 78, 11);
    a.label(s > 0 ? 'QUAY 1' : 'QUAY 2', -770, 0, s * 700, 150, '#f2ead6', '', HALF_PI, true);
    a.label(s > 0 ? 'B' : 'A', 560, 0, s * 560, 360, '#f2ead6', '', s > 0 ? 0 : Math.PI, true);
    a.label('GOLD HARBOUR', 798.5, 222, s * 175, 164, '#f4c22c', '', -HALF_PI);
    a.label('KEEP CLEAR', 798.5, 146, s * 520, 104, '#fff3dc', '#8e2c26', -HALF_PI);
    a.label('OFFICE', 953, 186, s * 900, 96, '#25323c', '#e9dcc3', -HALF_PI);
    for (const [x, z, yaw] of [[-560, 60, HALF_PI], [180, 860, Math.PI], [-60, 420, 0], [620, 700, -HALF_PI], [-820, 380, HALF_PI]] as const) lamp(a, x, s * z, 236, s > 0 ? yaw : Math.PI - yaw);
    for (const [x, z] of [[-735, 150], [-712, 176], [-740, 196], [905, 340], [930, 356], [470, 600], [1230, 420]] as const) {
      const red = (x + z) % 3 === 0;
      a.steel.tube(red ? RED : 0x2c5a8c, [x, 0, s * z], [x, 36, s * z], 12, 12, 14).tube(0x1d252c, [x, 11, s * z], [x, 13, s * z], 12.5, 12.5, 14).tube(0x1d252c, [x, 24, s * z], [x, 26, s * z], 12.5, 12.5, 14);
    }
    // Pallets of the harbour's namesake, stacked by the double-damage spot.
    a.trim.box(0x8a5a31, 1065, 5, s * 62, 66, 10, 52);
    for (let i = 0; i < 4; i++) for (let k = 0; k < 4 - (i >> 1); k++) for (let r = 0; r < 3; r++) {
      a.steel.loft(i % 2 ? 0xf0bf3c : 0xd99f1c, [[10 + i * 6, 14, 20, 1041 + k * 16 + (i >> 1) * 8, s * 62 + (r - 1) * 16], [15.6 + i * 6, 11, 17, 1041 + k * 16 + (i >> 1) * 8, s * 62 + (r - 1) * 16]], 0.03);
    }
    for (let i = 0; i < 3; i++) a.lamps.box(0xffe8bd, 1030, 242, s * (100 + i * 190), 120, 3, 14);
  }
  a.floor(arena, [-880, -1280, 1280, 1280], concrete(), 230, contact(arena, 1024, c => {
    const rng = randomSequence(41);
    c.fillStyle = '#5a504012';
    for (let i = 0; i < 70; i++) { c.beginPath(); c.ellipse(rng() * 2100 - 850, rng() * 2500 - 1250, rng() * 90 + 12, rng() * 50 + 8, rng() * 3, 0, 7); c.fill(); }
    c.strokeStyle = '#2b26201f';
    c.lineWidth = 15;
    for (const x of [664, 706, 500, 542]) { c.beginPath(); c.moveTo(x, -1250); c.bezierCurveTo(x - 60, -500, x + 80, 300, x - 20, 1250); c.stroke(); }
    c.fillStyle = '#00000021';
    c.fillRect(812, -600, 456, 1200);
  }), new THREE.MeshLambertMaterial());
  a.plaster.box(0x8f887b, -874, -24, 0, 14, 47, 2560);
  a.trim.box(0x6d675d, -876, -1, 0, 18, 3, 2560);
}
