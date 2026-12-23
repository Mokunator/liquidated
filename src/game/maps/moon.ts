import * as THREE from 'three';
import { HALF_PI, SIDES, type Facets } from '../engine/geometry.ts';
import { sceneTime } from '../engine/sceneTime.ts';
import type { Arena, Solid } from './map.ts';
import { canvas, contact, dimensions, grit, randomSequence, type Art } from './materials.ts';
import { hazard } from './props.ts';

const WHITE = 0xe9edf0, PANEL = 0xc9d1d8, GREY = 0x87929c, DARK = 0x2a333d, ORANGE = 0xf0822a, GOLD = 0xe9ac22, CYAN = 0x5fe3ff, ROCK = 0x8d8e93, ROCK_DARK = 0x6e6f76;

function regolith(): HTMLCanvasElement {
  return canvas(512, 512, c => {
    const rng = randomSequence(1969);
    c.fillStyle = '#a3a4a8';
    c.fillRect(0, 0, 512, 512);
    const pit = (x: number, y: number, r: number) => {
      // Wrapped at the edges, or the repeat would show.
      for (const dx of [-512, 0, 512]) for (const dy of [-512, 0, 512]) {
        if (x + dx < -r * 2 || x + dx > 512 + r * 2 || y + dy < -r * 2 || y + dy > 512 + r * 2) continue;
        c.fillStyle = '#ffffff30';
        c.beginPath(); c.arc(x + dx + r * 0.14, y + dy - r * 0.14, r * 1.18, 0, 7); c.fill();
        c.fillStyle = '#4e4f5633';
        c.beginPath(); c.arc(x + dx, y + dy, r, 0, 7); c.fill();
        c.fillStyle = '#3b3c4430';
        c.beginPath(); c.arc(x + dx - r * 0.24, y + dy + r * 0.24, r * 0.68, 0, 7); c.fill();
      }
    };
    for (let i = 0; i < 150; i++) pit(rng() * 512, rng() * 512, 1.5 + rng() ** 5 * 34);
    for (let i = 0; i < 420; i++) { c.fillStyle = i % 2 ? '#ffffff26' : '#33343c30'; c.fillRect(rng() * 512, rng() * 512, 1 + rng() * 3, 1 + rng() * 2); }
    grit(c, 21);
  });
}

/** An irregular lump: a few squashed rings with every corner pushed about. */
function rock(f: Facets, x: number, y: number, z: number, w: number, h: number, d: number, seed: number, color = ROCK): void {
  const rng = randomSequence(seed), n = 9, rings = [[0, 1.06], [0.34, 1.02], [0.7, 0.8], [0.94, 0.46], [1, 0.2]] as const;
  const at = rings.map(([v, k]) => Array.from({ length: n }, (_, i): [number, number, number] => {
    const t = i / n * Math.PI * 2 + v * 0.3, wobble = v > 0.98 ? 1 : 0.84 + rng() * 0.3;
    return [x + Math.cos(t) * w / 2 * k * wobble, y + h * Math.min(1, v * (0.93 + rng() * 0.12)), z + Math.sin(t) * d / 2 * k * wobble];
  }));
  for (let r = 1; r < at.length; r++) for (let i = 0; i < n; i++) {
    const j = (i + 1) % n, lo = at[r - 1]!, hi = at[r]!, tone = (i + r) % 3 === 0 ? ROCK_DARK : color;
    f.panel(tone, lo[i]!, hi[i]!, hi[j]!, lo[j]!);
  }
  const top = at.at(-1)!;
  for (let i = 1; i < n - 1; i++) f.panel(color, top[0]!, top[i + 1]!, top[i]!);
}

function panels(m: Facets, x: number, y: number, z: number, w: number, h: number, d: number, color = WHITE): void {
  m.box(GREY, x, y, z, w - 3, h - 2, d - 3, 2);
  const nx = Math.max(1, Math.round(w / 62)), nz = Math.max(1, Math.round(d / 62)), ny = h > 70 ? 2 : 1;
  for (let j = 0; j < ny; j++) {
    const cy = y - h / 2 + (j + 0.5) * h / ny, ph = h / ny - 3;
    for (const s of SIDES) {
      for (let i = 0; i < nx; i++) m.box((i + j) % 4 === 1 ? PANEL : color, x + ((i + 0.5) / nx - 0.5) * w, cy, z + s * (d / 2 - 1.2), w / nx - 2.6, ph, 3, 1);
      for (let i = 0; i < nz; i++) m.box((i + j) % 4 === 2 ? PANEL : color, x + s * (w / 2 - 1.2), cy, z + ((i + 0.5) / nz - 0.5) * d, 3, ph, d / nz - 2.6, 1);
    }
  }
  m.box(0xb4bdc6, x, y + h / 2 - 1.2, z, w, 2.6, d);
}

function porthole(a: Art, x: number, y: number, z: number, axis: 'x' | 'z', s: number, r = 13): void {
  const to = (out: number): [number, number, number] => axis === 'x' ? [x + s * out, y, z] : [x, y, z + s * out];
  a.steel.tube(DARK, to(-2), to(1.4), r + 4, r + 4, 18).tube(ORANGE, to(1.4), to(2), r + 2.4, r + 2.4, 18).tube(0x123246, to(2), to(2.6), r, r, 18);
  a.lamps.tube(0xffe2ad, to(2.6), to(2.7), r * 0.8, r * 0.8, 18);
}

function reactor(a: Art, b: Solid): void {
  const { x, z, w, h, d } = dimensions(b), m = a.steel;
  panels(m, x, h / 2, z, w, h, d, 0xd9dfe4);
  m.box(DARK, x, 7, z, w + 6, 14, d + 6, 2);
  for (const s of SIDES) {
    hazard(m, x, h + 0.2, z + s * (d / 2 - 5), w, 0.8, 10);
    hazard(m, x + s * (w / 2 - 5), h + 0.2, z, 10, 0.8, d);
    for (const q of [-104, 104]) {
      m.box(DARK, x + q, h * 0.5, z + s * (d / 2 + 1), 62, 58, 5, 2).box(DARK, x + s * (w / 2 + 1), h * 0.5, z + q, 5, 58, 62, 2);
      for (let i = -2; i <= 2; i++) {
        a.lamps.box(CYAN, x + q, h * 0.5 + i * 10, z + s * (d / 2 + 4), 50, 3, 1).box(CYAN, x + s * (w / 2 + 4), h * 0.5 + i * 10, z + q, 1, 3, 50);
      }
    }
    a.label('REACTOR 1', x, h * 0.5, z + s * (d / 2 + 1.4), 118, '#27323d', '', s > 0 ? 0 : Math.PI);
    a.label('REACTOR 1', x + s * (w / 2 + 1.4), h * 0.5, z, 118, '#27323d', '', s * HALF_PI);
  }
}

/** The bright thing in the middle: a stack of coils around a column of light. */
function core(a: Art, b: Solid): void {
  const { x, z, w, h } = dimensions(b), m = a.steel, y = b.miny;
  m.box(DARK, x, y + 9, z, w, 18, w, 4).box(WHITE, x, y + h - 9, z, w, 18, w, 4);
  hazard(m, x, y + h + 0.2, z + w / 2 - 4, w, 0.8, 8); hazard(m, x, y + h + 0.2, z - w / 2 + 4, w, 0.8, 8);
  for (const s of SIDES) for (const q of SIDES) m.box(PANEL, x + s * (w / 2 - 8), y + h / 2, z + q * (w / 2 - 8), 15, h - 20, 15, 3).box(ORANGE, x + s * (w / 2 - 8), y + h * 0.72, z + q * (w / 2 - 8), 16, 9, 16, 2);
  for (let i = 0; i < 5; i++) m.tube(i % 2 ? GOLD : 0xc6742a, [x, y + 32 + i * 34, z], [x, y + 43 + i * 34, z], 37, 37, 24);
  a.lamps.tube(0xdffaff, [x, y + 18, z], [x, y + h - 18, z], 17, 17, 18);
  const glow = new THREE.Mesh(new THREE.CylinderGeometry(33, 33, h - 36, 28, 1, true), new THREE.ShaderMaterial({
    uniforms: { t: sceneTime }, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
    vertexShader: 'varying vec2 v; varying float rim; void main() { v = uv; vec3 n = normalize(normalMatrix * normal); vec4 p = modelViewMatrix * vec4(position, 1.); rim = abs(dot(n, normalize(-p.xyz))); gl_Position = projectionMatrix * p; }',
    fragmentShader: `varying vec2 v; varying float rim; uniform float t;
      void main() {
        float pulse = pow(.5 + .5 * sin(v.y * 22. - t * 5.), 6.) * .7 + .35;
        float a = rim * rim * pulse * .75;
        gl_FragColor = vec4(vec3(.3, .85, 1.) * a, a);
      }`,
  }));
  glow.position.set(x, y + h / 2, z);
  glow.renderOrder = 4;
  a.root.add(glow);
}

function dome(a: Art, solids: Solid[]): void {
  const [base, mid, top] = [...solids].sort((p, q) => p.miny - q.miny) as [Solid, Solid, Solid];
  const { x, z } = dimensions(base), m = a.steel;
  for (const [b, color] of [[base, WHITE], [mid, 0xdbe2e8], [top, WHITE]] as const) panels(m, x, (b.miny + b.maxy) / 2, z, b.maxx - b.minx, b.maxy - b.miny, b.maxz - b.minz, color);
  m.box(DARK, x, 6, z, base.maxx - base.minx + 6, 12, base.maxz - base.minz + 6, 2);
  for (const s of SIDES) {
    const r = (base.maxx - base.minx) / 2, q = (mid.maxx - mid.minx) / 2;
    for (const u of [-92, 0, 92]) { porthole(a, x + s * r, 38, z + u, 'x', s, 15); porthole(a, x + u, 38, z + s * r, 'z', s, 15); }
    m.box(0x1c4a63, x + s * (q + 0.4), mid.miny + 30, z, 3, 26, q * 1.5, 1).box(0x1c4a63, x, mid.miny + 30, z + s * (q + 0.4), q * 1.5, 26, 3, 1);
    a.lamps.box(0xbff0ff, x + s * (q + 2), mid.miny + 30, z, 0.6, 3, q * 1.4).box(0xbff0ff, x, mid.miny + 30, z + s * (q + 2), q * 1.4, 3, 0.6);
    m.box(ORANGE, x + s * (r + 0.6), base.maxy - 6, z, 2, 8, r * 1.96).box(ORANGE, x, base.maxy - 6, z + s * (r + 0.6), r * 1.96, 8, 2);
  }
  m.tube(PANEL, [x + 44, top.maxy, z + 44], [x + 44, top.maxy + 84, z + 44], 3, 1.6, 8);
  a.lamps.box(0xff5142, x + 44, top.maxy + 87, z + 44, 5, 5, 5);
}

function solar(a: Art, b: Solid): void {
  const { x, z, w, h, d } = dimensions(b), along = w > d, long = Math.max(w, d), m = a.steel;
  m.box(DARK, x, 4, z, along ? w * 0.8 : d, 8, along ? d : d * 0.8, 1).box(GREY, x, h * 0.5, z, along ? w : 8, h - 2, along ? 8 : d);
  const lean = along ? 0.3 : 0;
  m.box(WHITE, x, h * 0.55, z, along ? w : 15, h * 0.86, along ? 15 : d, 1.5, lean, 0, along ? 0 : 0.3);
  for (const s of SIDES) for (let i = 0; i < 5; i++) for (let j = 0; j < 2; j++) {
    const u = ((i + 0.5) / 5 - 0.5) * (long - 10), v = h * 0.55 + (j - 0.5) * h * 0.4, out = s * 8 + (along ? -Math.sin(0.3) * (v - h * 0.55) * -1 : -Math.sin(0.3) * (v - h * 0.55));
    m.box((i + j) % 2 ? 0x1b4f9a : 0x2462b4, x + (along ? u : out), v, z + (along ? out : u), along ? long / 5 - 4 : 1.4, h * 0.37, along ? 1.4 : long / 5 - 4, 0, lean, 0, along ? 0 : 0.3);
  }
}

function rover(a: Art, b: Solid): void {
  const { x, z, w, h, d } = dimensions(b), m = a.steel, s = Math.sign(z);
  m.box(WHITE, x, h * 0.62, z, w - 12, h * 0.42, d - 24, 6).box(0x16384c, x + s * w * 0.3, h * 0.8, z, w * 0.24, h * 0.3, d - 32, 4).box(ORANGE, x, h * 0.44, z, w - 8, 5, d - 20, 1).box(GOLD, x - s * w * 0.22, h * 0.94, z, w * 0.36, h * 0.16, d - 34, 2);
  for (const q of SIDES) for (const u of [-0.36, 0, 0.36]) {
    m.tube(DARK, [x + u * w, 16, z + q * (d / 2 - 15)], [x + u * w, 16, z + q * d / 2], 16, 16, 16).tube(PANEL, [x + u * w, 16, z + q * d / 2], [x + u * w, 16, z + q * (d / 2 + 1)], 8, 8, 10);
  }
  a.lamps.box(0xfff0cf, x + s * (w / 2 - 4), h * 0.55, z - 14, 2, 5, 9).box(0xfff0cf, x + s * (w / 2 - 4), h * 0.55, z + 14, 2, 5, 9);
  m.tube(PANEL, [x - s * 34, h, z], [x - s * 34, h + 30, z], 2, 2, 6).tube(WHITE, [x - s * 34, h + 30, z], [x - s * 28, h + 38, z], 3, 17, 14);
}

function landing(a: Art, b: Solid): void {
  const { x, z, w, h, d } = dimensions(b), m = a.steel, s = Math.sign(z);
  m.box(0x5b6670, x, h / 2, z, w, h, d, 2).box(0x3d4751, x, h - 0.2, z, w - 14, 1, d - 14);
  for (const q of SIDES) { hazard(m, x, h + 0.2, z + q * (d / 2 - 4), w, 0.8, 7); hazard(m, x + q * (w / 2 - 4), h + 0.2, z, 7, 0.8, d); }
  for (let i = 0; i < 28; i++) { const t = i / 28 * Math.PI * 2; a.trim.box(0xf1f4f6, x + Math.cos(t) * 62, h + 0.5, z + Math.sin(t) * 62, 5, 0.6, 14.5, 0, 0, -t); }
  a.label(s > 0 ? 'L2' : 'L1', x, h + 0.6, z, 150, '#f1f4f6', '', s > 0 ? 0 : Math.PI, true);
  for (const q of SIDES) for (const r of SIDES) { m.box(DARK, x + q * (w / 2 - 6), h + 4, z + r * (d / 2 - 6), 9, 8, 9, 1); a.lamps.box(0xffb340, x + q * (w / 2 - 6), h + 9, z + r * (d / 2 - 6), 6, 3, 6); }
}

export function moon(a: Art, arena: Arena): void {
  const m = a.steel, domes = arena.brushes.filter(b => b.piece === 'dome'), rng = randomSequence(204);
  for (const s of SIDES) dome(a, domes.filter(b => Math.sign(b.minx + b.maxx) === s));
  for (const b of arena.brushes) {
    const { x, y, z, w, h, d } = dimensions(b);
    switch (b.piece) {
      case 'perimeter': {
        // The rim of the crater. The wall itself is hidden inside the rocks.
        const along = w > d, long = Math.max(w, d), side = Math.sign(along ? z : x);
        a.trim.box(0x77787e, x, h / 2 - 8, z, w, h - 16, d);
        for (let u = -long / 2 - 20; u < long / 2 + 20; u += 64) {
          const size = 92 + rng() * 62, tall = 128 + rng() * 100, off = side * (12 + rng() * 26);
          rock(a.trim, x + (along ? u + rng() * 22 : off), -8, z + (along ? off : u + rng() * 22), along ? size * 1.2 : 74 + rng() * 26, tall, along ? 74 + rng() * 26 : size * 1.2, Math.floor(rng() * 1e6), rng() > 0.5 ? ROCK : 0x9b9ca1);
        }
        break;
      }
      case 'reactor': reactor(a, b); break;
      case 'core': core(a, b); break;
      case 'module': {
        panels(m, x, y, z, w, h, d, h > 80 ? WHITE : 0xdfe5ea);
        m.box(DARK, x, 6, z, w + 5, 12, d + 5, 2).box(ORANGE, x, h - 9, z, w + 1, 7, d + 1);
        if (h < 80) { m.box(DARK, x, h + 0.4, z, w - 30, 1, d - 30); break; }
        for (const q of SIDES) for (const u of [-122, -41, 41, 122]) porthole(a, x + u, 54, z + q * d / 2, 'z', q, 14);
        a.label('LIQD BASE', x, 79, z + d / 2 + 1.2, 150, '#27323d');
        a.label('LIQD BASE', x, 79, z - d / 2 - 1.2, 150, '#27323d', '', Math.PI);
        for (const u of [-110, 30]) m.box(PANEL, x + u, h + 1.5, z, 74, 3, d - 34, 1);
        break;
      }
      case 'tube':
        panels(m, x, y, z, w + 1, h, d, PANEL);
        for (let i = -1; i <= 1; i++) for (const q of SIDES) porthole(a, x + q * w / 2, 66, z + i * 122, 'x', q, 17);
        break;
      case 'tuberoof':
        m.box(WHITE, x, y, z, w + 6, h, d + 4, 2);
        for (let i = -4; i <= 4; i++) m.box(i % 2 ? PANEL : ORANGE, x, b.maxy + 0.2, z + i * 42, w + 2, 1, 7);
        for (let i = -1; i <= 1; i++) a.lamps.box(0xd9f6ff, x, b.miny - 1, z + i * 118, 78, 2, 12);
        for (const q of SIDES) { hazard(m, x, b.miny - 4, z + q * (d / 2), w, 10, 3); a.lamps.box(CYAN, x, b.miny - 11, z + q * (d / 2), 120, 2, 2); }
        break;
      case 'solar': solar(a, b); break;
      case 'boulder': rock(a.trim, x, -3, z, w * 1.16, h + 4, d * 1.16, Math.round(x * 7 + z * 3 + 9000)); break;
      case 'rover': rover(a, b); break;
      case 'landing': landing(a, b); break;
    }
  }
  for (const s of SIDES) {
    // Loose stones, a flag, tanks and lights along the paths.
    for (let i = 0; i < 26; i++) {
      const x = (rng() * 2 - 1) * 820, z = s * rng() * 820, r = 6 + rng() * 15;
      if (arena.brushes.some(b => b.piece !== 'floor' && x > b.minx - 24 && x < b.maxx + 24 && z > b.minz - 24 && z < b.maxz + 24)) continue;
      rock(a.trim, x, -1, z, r * 1.7, r * 0.72, r * 1.5, i * 97 + 5);
    }
    const fx = s * -150, fz = s * 770;
    m.tube(PANEL, [fx, 0, fz], [fx, 118, fz], 2, 1.6, 8).tube(PANEL, [fx, 114, fz], [fx + 62, 114, fz], 1.2, 1.2, 6);
    for (let i = 0; i < 6; i++) for (const q of SIDES) {
      const u0 = fx + i * 10.4, u1 = u0 + 10.4, w0 = Math.sin(i * 1.1) * 2.6, w1 = Math.sin((i + 1) * 1.1) * 2.6, p: [number, number, number][] = [[u0, 74, fz + w0], [u1, 74, fz + w1], [u1, 113, fz + w1], [u0, 113, fz + w0]];
      a.trim.panel(i === 2 || i === 3 ? 0x14181e : GOLD, ...(q > 0 ? p : [...p].reverse()) as [typeof p[0], typeof p[0], typeof p[0], typeof p[0]]);
    }
    for (let i = 0; i < 3; i++) m.tube(i === 1 ? ORANGE : WHITE, [s * (640 + i * 34), 0, s * 236], [s * (640 + i * 34), 58, s * 236], 15, 15, 16).tube(GREY, [s * (640 + i * 34), 58, s * 236], [s * (640 + i * 34), 65, s * 236], 15, 6, 16);
    for (const [x, z] of [[-60, 420], [-250, 500], [260, 520], [560, 90], [-420, 120], [120, 620]] as const) {
      m.tube(DARK, [s * x, 0, s * z], [s * x, 22, s * z], 4, 3, 8);
      a.lamps.tube(CYAN, [s * x, 22, s * z], [s * x, 27, s * z], 4, 3.4, 10);
    }
  }
  a.floor(arena, [-900, -900, 900, 900], regolith(), 330, contact(arena, 1024, c => {
    const crater = (x: number, z: number, r: number) => {
      const g = c.createRadialGradient(x, z, r * 0.1, x, z, r * 1.25);
      g.addColorStop(0, '#5557604d'); g.addColorStop(0.7, '#62646c40'); g.addColorStop(0.8, '#ffffff00'); g.addColorStop(1, '#ffffff00');
      c.fillStyle = g;
      c.beginPath(); c.arc(x, z, r * 1.25, 0, 7); c.fill();
    };
    for (const [x, z, r] of [[-120, -430, 90], [340, -640, 70], [-560, -620, 110], [600, 260, 84], [-300, 330, 60], [90, 470, 100], [520, 700, 80], [-560, 610, 72], [240, -200, 60]] as const) crater(x, z, r);
    // Rover tracks between the pads and the base.
    c.strokeStyle = '#2f313a40';
    c.setLineDash([5, 4]);
    c.lineWidth = 9;
    for (const s of [-1, 1]) for (const off of [-17, 17]) { c.beginPath(); c.moveTo(s * 30 + off, s * 680); c.bezierCurveTo(s * 40 + off, s * 520, s * 250 + off, s * 560, s * 235 + off, s * 210); c.stroke(); }
    c.setLineDash([]);
  }), new THREE.MeshLambertMaterial());
}
