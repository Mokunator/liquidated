import * as THREE from 'three';
import { HALF_PI, SIDES, type Facets } from '../engine/geometry.ts';
import type { Arena, Solid } from './map.ts';
import { canvas, contact, dimensions, grit, randomSequence, type Art } from './materials.ts';
import { tread } from './props.ts';

const MARBLE = 0xe9e0d0, CREAM = 0xd9cbb2, BROWN = 0x5a3d28, BRASS = 0xd9a63a, DARK_BRASS = 0x9a6f22, STEEL = 0x9aa6af, IRON = 0x323b44, GREEN = 0x1f4a3c;
const GOLD = 0xf0b92c, PALE_GOLD = 0xffd968;

/** One bar, lying along x or z. */
function bar(m: Facets, x: number, y: number, z: number, along: 'x' | 'z', color: number, s = 1): void {
  const l = 22 * s, w = 9 * s, h = 6 * s, ax = along === 'x';
  m.loft(color, [[y, ax ? l : w, ax ? w : l, x, z], [y + h, (ax ? l : w) - 3 * s, (ax ? w : l) - 3 * s, x, z]], 0.03);
}

function marble(): HTMLCanvasElement {
  return canvas(1024, 1024, c => {
    const rng = randomSequence(1907);
    const vein = (x0: number, y0: number, size: number, dark: boolean) => {
      c.save();
      c.beginPath(); c.rect(x0, y0, size, size); c.clip();
      const base = c.createLinearGradient(x0, y0, x0 + size, y0 + size);
      base.addColorStop(0, dark ? '#33433c' : '#f1e8d9');
      base.addColorStop(1, dark ? '#24332d' : '#e2d5c0');
      c.fillStyle = base;
      c.fillRect(x0, y0, size, size);
      for (let i = 0; i < 9; i++) {
        c.strokeStyle = dark ? `rgba(196, 214, 196, ${0.05 + rng() * 0.13})` : `rgba(126, 98, 66, ${0.05 + rng() * 0.12})`;
        c.lineWidth = 0.6 + rng() * 2.6;
        c.beginPath();
        let x = x0 + rng() * size, y = y0 - 10;
        c.moveTo(x, y);
        while (y < y0 + size + 10) c.lineTo(x += rng() * 56 - 24, y += 12 + rng() * 30);
        c.stroke();
      }
      c.restore();
      c.strokeStyle = dark ? '#111a16' : '#b7a684';
      c.lineWidth = 2;
      c.strokeRect(x0, y0, size, size);
    };
    for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) vein(i * 256, j * 256, 256, (i + j) % 2 > 0);
    grit(c, 5);
  });
}

/** A wall of numbered boxes, some with their little doors left open. */
function boxes(a: Art, x: number, y: number, z: number, w: number, h: number, yaw: number, seed: number): void {
  const rng = randomSequence(seed), cos = Math.cos(yaw), sin = Math.sin(yaw), cols = Math.max(2, Math.round(w / 21)), rows = Math.max(2, Math.round(h / 17));
  const cw = w / cols, ch = h / rows, m = a.steel;
  const put = (color: number, u: number, v: number, out: number, bw: number, bh: number, bd: number, turn = 0) =>
    m.box(color, x + u * cos + out * sin, v, z - u * sin + out * cos, bw, bh, bd, 0, 0, yaw + turn);
  for (let i = 0; i < cols; i++) for (let j = 0; j < rows; j++) {
    const u = (i + 0.5) * cw - w / 2, v = y - h / 2 + (j + 0.5) * ch, roll = rng();
    if (roll < 0.035) {
      put(0x15191d, u, v, 0.3, cw - 2, ch - 2, 1);
      put(BRASS, u - cw / 2 + 1, v, cw * 0.4, 1.4, ch - 3, cw * 0.8, 0.3);
      continue;
    }
    put(roll < 0.5 ? 0xc79a3f : roll < 0.8 ? 0xb98d36 : 0xd6ab50, u, v, 1, cw - 1.8, ch - 1.8, 2);
    put(0x4b3a1c, u + cw * 0.26, v, 2.2, 3, 3, 0.8);
    put(0xf2dc9c, u - cw * 0.12, v + ch * 0.12, 2.2, cw * 0.36, 2.2, 0.6);
  }
}

function shell(a: Art, b: Solid): void {
  const { x, z, w, h, d } = dimensions(b), along = w > d, long = Math.max(w, d), inner = Math.sign(along ? z : x);
  a.plaster.box(CREAM, x, h / 2, z, w, h, d);
  const face = (along ? z : x) - inner * 12, yaw = along ? (inner > 0 ? Math.PI : 0) : inner > 0 ? -HALF_PI : HALF_PI;
  const put = (f: Facets, color: number, u: number, y: number, out: number, l: number, t: number, k: number) =>
    f.box(color, along ? u : face - inner * out, y, along ? face - inner * out : u, along ? l : k, t, along ? k : l);
  put(a.trim, BROWN, 0, 14, 3, long, 28, 6);
  put(a.trim, BROWN, 0, 172, 3, long, 7, 6);
  put(a.steel, BRASS, 0, 29.5, 3.6, long, 3, 7);
  put(a.steel, BRASS, 0, 177, 3.6, long, 3, 7);
  put(a.trim, MARBLE, 0, h - 10, 6, long, 20, 12);
  put(a.steel, BRASS, 0, h - 22, 5, long, 4, 10);
  const bays = 5, step = (long - 60) / bays;
  for (let i = 0; i <= bays; i++) {
    const u = -long / 2 + 30 + i * step;
    put(a.trim, MARBLE, u, h / 2, 5, 26, h, 10);
    put(a.steel, BRASS, u, 202, 6, 30, 5, 12);
    put(a.steel, BRASS, u, 32, 6, 30, 5, 12);
    if (i === bays) break;
    const mid = u + step / 2, wide = step - 34;
    boxes(a, along ? mid : face - inner * 1, 101, along ? face - inner * 1 : mid, wide, 134, yaw, 31 + i * 7 + Math.round(x + z * 3));
    put(a.trim, GREEN, mid, 213, 2.5, wide, 62, 5);
    put(a.steel, BRASS, mid, 213, 5.4, wide - 14, 1.6, 0.8);
  }
}

/** Round, a metre thick, and standing open just enough to show off. */
function door(a: Art, b: Solid): void {
  const { x, z, w, h, d } = dimensions(b), m = a.steel, s = -Math.sign(z), r = Math.min(w, h) / 2 - 2, front = z + s * d / 2;
  m.box(IRON, x, h / 2, z, w, h, d - 10, 3);
  const disc = (color: number, radius: number, from: number, to: number, sides = 40) => m.tube(color, [x, h / 2, front + s * from], [x, h / 2, front + s * to], radius, radius, sides);
  disc(STEEL, r, -8, -1); disc(BRASS, r - 6, -1, 0.6); disc(0xb7c1c8, r - 10, 0.6, 1.8); disc(DARK_BRASS, 23, 1.8, 3.4, 24); disc(0xcdd5da, 18, 3.4, 5, 24);
  for (let i = 0; i < 16; i++) {
    const t = i / 16 * Math.PI * 2;
    m.tube(0xdfe5e8, [x + Math.cos(t) * (r - 3), h / 2 + Math.sin(t) * (r - 3), front - s * 2], [x + Math.cos(t) * (r - 3), h / 2 + Math.sin(t) * (r - 3), front + s * 2.4], 3, 3, 8);
    if (i % 2 === 0) m.box(STEEL, x + Math.cos(t) * (r - 24), h / 2 + Math.sin(t) * (r - 24), front + s * 2.6, 26, 5, 2, 0, 0, 0, t);
  }
  for (let i = 0; i < 5; i++) {
    const t = i / 5 * Math.PI * 2 + 0.3;
    m.tube(BRASS, [x, h / 2, front + s * 6], [x + Math.cos(t) * 21, h / 2 + Math.sin(t) * 21, front + s * 6], 1.7, 1.7, 6).tube(PALE_GOLD, [x + Math.cos(t) * 21, h / 2 + Math.sin(t) * 21, front + s * 4], [x + Math.cos(t) * 21, h / 2 + Math.sin(t) * 21, front + s * 8], 3.2, 3.2, 8);
  }
  for (const q of SIDES) for (const y of [34, 100]) m.box(STEEL, x + q * (w / 2 - 4), y, front - s * 2, 14, 22, 12, 3);
}

function column(a: Art, b: Solid): void {
  const { x, z, w, h } = dimensions(b), t = a.trim, m = a.steel;
  t.tube(MARBLE, [x, 0, z], [x, h, z], w / 2 - 3, w / 2 - 5, 20).box(BROWN, x, 9, z, w + 8, 18, w + 8, 2).tube(MARBLE, [x, 18, z], [x, 28, z], w / 2 + 3, w / 2 - 1, 20).box(MARBLE, x, h - 7, z, w + 16, 14, w + 16, 2);
  for (const y of [30, 140, h - 24]) m.tube(BRASS, [x, y, z], [x, y + 5, z], w / 2, w / 2, 20);
  for (let i = 0; i < 12; i++) {
    const u = i / 12 * Math.PI * 2;
    t.box(CREAM, x + Math.cos(u) * (w / 2 - 3.6), h / 2, z + Math.sin(u) * (w / 2 - 3.6), 2.4, h - 76, 2.4, 0, 0, -u);
  }
}

export function vault(a: Art, arena: Arena): void {
  const m = a.steel;
  for (const b of arena.brushes) {
    const { x, y, z, w, h, d } = dimensions(b);
    switch (b.piece) {
      case 'perimeter': shell(a, b); break;
      case 'ceiling': {
        a.plaster.box(0xe6dcc8, x, y, z, w, h, d);
        const along = w > d;
        for (let i = 0, n = along ? 6 : 2; i < n; i++) for (const q of SIDES) {
          const u = ((i + 0.5) / n - 0.5) * (along ? w - 20 : d), v = q * (along ? d : w) / 4.2, cx = x + (along ? u : v), cz = z + (along ? v : u);
          a.trim.box(BROWN, cx, b.miny - 1, cz, 110, 3, 104).box(0xf3ead8, cx, b.miny - 2.4, cz, 96, 2, 90);
          m.tube(BRASS, [cx, b.miny - 3, cz], [cx, b.miny - 8, cz], 17, 13, 16);
          a.lamps.tube(0xffe6b0, [cx, b.miny - 8, cz], [cx, b.miny - 9.4, cz], 11, 10, 16);
        }
        break;
      }
      case 'dais':
        a.trim.box(h > 20 ? MARBLE : CREAM, x, h / 2, z, w, h, d, 1);
        for (const s of SIDES) m.box(BRASS, x, h - 2, z + s * w / 2, w + 1.4, 3, 1.6).box(BRASS, x + s * w / 2, h - 2, z, 1.6, 3, d + 1.4);
        break;
      case 'gold': {
        // A solid block to hide behind: bars, laid crosswise layer by layer.
        for (let k = 0; k < 7; k++) {
          const ax = k % 2 ? 'x' as const : 'z' as const;
          for (let i = 0; i < 2; i++) for (let j = 0; j < 4; j++) {
            const u = (i - 0.5) * 23, v = (j - 1.5) * 11.3;
            bar(m, x + (ax === 'x' ? u : v), b.miny + k * 6.3, z + (ax === 'x' ? v : u), ax, (i + j + k) % 3 ? GOLD : PALE_GOLD, 1);
          }
        }
        break;
      }
      case 'boxes': {
        const along = w > d;
        m.box(0x6b4c20, x, y - 1, z, w - 4, h - 2, d - 4, 1).box(BROWN, x, 7, z, w + 2, 14, d + 2, 1).box(BRASS, x, h - 2, z, w + 2, 4, d + 2, 1);
        for (const s of SIDES) boxes(a, x + (along ? 0 : s * (w / 2 - 1.6)), 14 + (h - 18) / 2, z + (along ? s * (d / 2 - 1.6) : 0), Math.max(w, d) - 8, h - 20, along ? (s > 0 ? 0 : Math.PI) : s * HALF_PI, 91 + Math.round(x * 3 + z) + s);
        break;
      }
      case 'pillar': column(a, b); break;
      case 'balcony':
        a.trim.box(MARBLE, x, y, z, w, h, d).box(BROWN, x, b.miny + 2, z, w + 2, 4, d + 2);
        m.box(BRASS, x, b.maxy - 1.6, z, w + 1.6, 3, d + 1.6);
        a.trim.box(0x7c2a2c, x, b.maxy + 0.3, z, w - 26, 0.8, d - 10);
        for (const q of SIDES) for (let i = -1; i <= 1; i++) a.trim.box(CREAM, x - Math.sign(x) * (w / 2 - 8), b.miny - 11, z + i * 90, 12, 22, 10, 2, 0, 0, q * 0);
        break;
      case 'railing': {
        const n = 10;
        m.box(BRASS, x, b.maxy - 2, z, 7, 4, d, 1).box(BRASS, x, b.miny + 3, z, 4, 3, d);
        for (let i = 0; i <= n; i++) m.tube(i % 5 ? DARK_BRASS : BRASS, [x, b.miny, z + (i / n - 0.5) * (d - 6)], [x, b.maxy - 3, z + (i / n - 0.5) * (d - 6)], i % 5 ? 1.7 : 3.4, i % 5 ? 1.7 : 3.4, 8);
        break;
      }
      case 'stairs': tread(a, b, w < d, 0xcdbd9f, BRASS, 0xe4d8c2); break;
      case 'door': door(a, b); break;
      case 'cash': {
        // Bricks of notes, shrink-wrapped, on a pallet.
        a.trim.box(0x8a5a31, x, b.miny + 4, z, w, 8, d);
        const nx = Math.round(w / 15), nz = Math.round(d / 13);
        for (let k = 0; k < 4; k++) for (let i = 0; i < nx; i++) for (let j = 0; j < nz; j++) {
          const cx = x + ((i + 0.5) / nx - 0.5) * (w - 3), cz = z + ((j + 0.5) / nz - 0.5) * (d - 3), cy = b.miny + 8 + (k + 0.5) * 9.5;
          a.trim.box((i + j * 2 + k) % 4 ? 0x5f8f6a : 0x79a883, cx, cy, cz, w / nx - 1, 8.8, d / nz - 1).box(0xe9e2cc, cx, cy, cz, (w / nx - 1) * 0.3, 9.1, d / nz - 0.6);
        }
        break;
      }
    }
  }
  // Skylight: a brass frame, glass, and the sun coming through it in sheets.
  for (const s of SIDES) {
    m.box(BRASS, 0, 268, s * 149, 304, 10, 8).box(BRASS, s * 149, 268, 0, 8, 10, 304).box(MARBLE, 0, 281, s * 146, 300, 20, 8).box(MARBLE, s * 146, 281, 0, 8, 20, 300);
    for (let i = -2; i <= 2; i++) m.box(DARK_BRASS, i * 52, 292, 0, 5, 7, 296).box(DARK_BRASS, 0, 292, i * 52, 296, 7, 5);
  }
  a.glass.box(0xd8f0ff, 0, 296, 0, 296, 1.5, 296);
  const shafts = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending,
    vertexShader: 'attribute float low; varying float v; varying vec3 at; void main() { v = low; at = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }',
    fragmentShader: `varying float v; varying vec3 at;
      void main() { float dust = .75 + .25 * sin(at.y * .09 + at.x * .05) * sin(at.z * .06); float a = (1. - v) * (1. - v) * .085 * dust; gl_FragColor = vec4(vec3(1., .86, .58) * a, a); }`,
  }));
  const points: number[] = [], low: number[] = [];
  for (let i = -2; i <= 2; i++) {
    // Down and away from the sun, in vertical slices.
    const top = [[-140, 290, i * 52], [140, 290, i * 52]] as const, fall = [-62, 0, 45] as const;
    const quad = [...top, [140 + fall[0], 0, i * 52 + fall[2]], [-140 + fall[0], 0, i * 52 + fall[2]]];
    for (const k of [0, 1, 2, 0, 2, 3]) { points.push(...quad[k]!); low.push(k > 1 ? 1 : 0); }
  }
  shafts.geometry.setAttribute('position', new THREE.Float32BufferAttribute(points, 3));
  shafts.geometry.setAttribute('low', new THREE.Float32BufferAttribute(low, 1));
  shafts.renderOrder = 5;
  a.root.add(shafts);
  for (const s of SIDES) {
    a.label(s > 0 ? 'NO WITHDRAWALS' : 'MEMBERS ONLY', 0, 158, s * 347, 150, '#f4d489', '#3a2618', s > 0 ? Math.PI : 0);
    a.label('VAULT', s * 184.4, 86, 0, 92, '#f4d489', '#3a2618', s * -HALF_PI);
    // Loose bars nobody picked up.
    for (const [x, z, r] of [[96, 134, 0], [116, 122, 1], [-150, 262, 0], [262, 262, 1]] as const) bar(m, s * x, 0, s * z, r ? 'x' : 'z', GOLD);
    for (const q of SIDES) {
      m.tube(BRASS, [s * 396, 190, q * 190], [s * 380, 190, q * 190], 2.4, 2.4, 8).tube(BRASS, [s * 378, 182, q * 190], [s * 378, 204, q * 190], 4, 9, 12);
      a.lamps.tube(0xffdf9e, [s * 378, 204, q * 190], [s * 378, 212, q * 190], 8, 6, 12);
    }
  }
  a.floor(arena, [-420, -420, 420, 420], marble(), 280, contact(arena, 1024, c => {
    c.strokeStyle = '#6d5a3a';
    c.lineWidth = 5;
    c.globalAlpha = 0.5;
    c.strokeRect(-262, -262, 524, 524);
    c.globalAlpha = 1;
  }, 12), new THREE.MeshStandardMaterial({ roughness: 0.3, metalness: 0.08 }));
  // An inlaid seal around the pad on each side.
  for (const s of SIDES) for (let i = 0; i < 24; i++) {
    const t = i / 24 * Math.PI * 2;
    m.box(BRASS, Math.sin(t) * 40, 0.15, s * 314 + Math.cos(t) * 40, 10.4, 0.4, 2.4, 0, 0, t);
  }
}
