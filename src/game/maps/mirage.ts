import { HALF_PI, SIDES, type Point } from '../engine/geometry.ts';
import type { Arena, Solid } from './map.ts';
import { Art, canvas, dimensions, randomSequence } from './materials.ts';
import { palm } from './skyline.ts';

const IVORY = 0xffdfac, STONE = 0xd4a674, SHADE = 0x925e45, BLUE = 0x267878;
const WOOD = 0x744128, IRON = 0x334050, PLANK = 0xc38b50;

function crate(a: Art, b: Solid): void {
  const { x, y, z, w, h, d } = dimensions(b);
  const t = a.trim;
  t.box(WOOD, x, y, z, w - 3, h - 1, d - 3, 1);
  for (let i = 0; i < 6; i++) {
    t.box(i % 3 === 1 ? PLANK : i % 3 ? 0xac703d : 0xb97d47,
      x, b.miny + (i + 0.5) * h / 6, z, w - 2, h / 6 - 0.65, d - 2);
  }
  for (const s of SIDES) {
    for (const f of SIDES) {
      t.box(PLANK, x + s * (w / 2 - 2.5), y, z + f * (d / 2 - 2.5), 5.4, h, 5.4, 0.55);
      t.box(PLANK, x, y + f * (h / 2 - 2.6), z + s * (d / 2 - 1.6), w - 5, 5.05, 3.4);
      t.box(PLANK, x + s * (w / 2 - 1.6), y + f * (h / 2 - 2.6), z, 3.4, 5.05, d - 5);
      a.steel.box(IRON, x + s * (w / 2 - 2.6), y + f * (h / 2 - 2.5), z, 4.5, 5, d + 0.8);
    }
    const depth = Math.hypot(d - 10, h - 11), width = Math.hypot(w - 10, h - 11);
    t.box(0xd49c5e, x, y, z + s * (d / 2 - 1), width, 4, 2.6, 0, 0, 0, s * Math.atan2(h - 11, w - 10));
    t.box(0xbd874e, x + s * (w / 2 - 1), y, z, 2.6, 4, depth, 0, Math.atan2(h - 11, d - 10));
    t.box(0xd6a366, x, b.maxy - 0.7, z + s * d / 4, w - 5, 1.48, d / 2 - 0.7);
  }
  a.sign('MP', x - w * 0.19, y - 7, b.minz - 0.77, 12, '#2f251b', '#d9be7e');
}

function container(a: Art, b: Solid): void {
  const { x, y, z, w, h, d } = dimensions(b);
  const m = a.steel;
  m.box(b.color, x, y, z, w - 4, h, d - 4);
  for (const s of SIDES) {
    for (let i = 0; i < 15; i++) {
      m.box(b.color, x + (i - 7) * 9.7, y, z + s * (d / 2 - 2.1), 5.8, h - 6, 4.34, 0.91);
    }
    for (const q of SIDES) {
      m.box(IRON, x, y + q * (h / 2 - 2), z + s * (d / 2 - 1.1), w, 4.4, 4);
      m.box(IRON, x + q * (w / 2 - 2), y, z + s * (d / 2 - 2), 5, h, 5);
      m.box(b.color, x + s * (w / 2 - 1), y, z + q * d * 0.23, 2.7, h - 5, d * 0.44);
      m.tube(0xa6b5b3, [x + s * (w / 2 + 1), y - 35, z + q * 9], [x + s * (w / 2 + 1), y + 35, z + q * 9], 1.25);
      m.box(0xe6b84f, x + s * (w / 2 + 1), y + q * (h / 2 - 4), z, 3, 5, d - 12);
    }
    a.sign('MP   081', x, y + 4, z + s * (d / 2 + 0.54), 82, '#ffefd5', '#263b47', s > 0 ? 0 : Math.PI);
  }
}

function arch(a: Art, b: Solid): void {
  const { x, y, z, w, h, d } = dimensions(b);
  const r = w / 2, cy = b.miny - r;
  a.plaster.box(STONE, x, y, z, w, h, d);
  const cut = (i: number, radius: number): [number, number] => {
    const angle = i * Math.PI / 17;
    return [x + Math.cos(angle) * radius, cy + Math.sin(angle) * radius];
  };
  for (let i = 0; i < 17; i++) {
    const p = cut(i, r), q = cut(i + 1, r);
    if (i !== 8) a.plaster.plate(STONE, b.maxz, d, [p, q, [q[0], b.miny + 0.01], [p[0], b.miny + 0.01]]);
    const outer = r + (i === 8 ? 20 : 14);
    const color = i === 8 ? IVORY : i % 2 ? 0xecbb83 : 0xf7d29d;
    a.trim.plate(color, b.maxz + 2, d + 4, [cut(i + 0.03, r - 3), cut(i + 0.97, r - 3),
      cut(i + 0.97, outer), cut(i + 0.03, outer)]);
  }
  if (w < 150) return;
  a.trim.box(IVORY, x, b.maxy, z, w + 3, 9, d + 12)
    .box(0x8c4a32, x, b.maxy + 6, z, w + 8, 6, d + 19);
  for (const s of SIDES) {
    a.trim.box(IVORY, x + s * (r + 4), cy, z, 27, 10, d + 10);
    for (let i = 0; i < 5; i++) a.trim.box(i % 2 ? STONE : 0xdbaf81, x + s * (r + 5),
      (i + 0.5) * cy / 5, z, 17, cy / 5 - 0.4, d + 7);
  }
  for (let i = -7; i <= 7; i++) {
    a.trim.box(BLUE, x + i * 11, b.maxy - 13, b.minz - 0.8, 7, 7, 2, 0, 0, 0, Math.PI / 4);
  }
}

function shutter(a: Art, x: number, y: number, z: number, yaw: number, s: number): void {
  const t = a.trim;
  const dx = Math.cos(yaw), dz = Math.sin(yaw);
  const piece = (color: number, u: number, v: number, depth: number, w: number, h: number, d: number) =>
    t.box(color, x + u * dx + depth * dz, y + v, z - u * dz + depth * dx, w, h, d, 0, 0, yaw);
  piece(0x6b4031, 0, 0, 0.75, 36, 55, 2.2);
  piece(0x273641, 0, 0, 2, 31, 51, 2);
  piece(IVORY, 0, -28, 4, 45, 5, 12);
  piece(IVORY, 0, 28, 2, 40, 5, 7);
  piece(0x988260, 0, 0, 3.1, 2, 51, 1);
  for (const hand of SIDES) {
    const side = hand * 23;
    piece(s === 1 ? BLUE : 0x356679, side, 0, 2.5, 12, 52, 3.5);
    for (let i = -3; i <= 3; i++) piece(0x184557, side, i * 6, 4.7, 11, 1.8, 1);
  }
}

function house(a: Art, b: Solid): void {
  const { x, y, z, w, h, d } = dimensions(b);
  const t = a.trim;
  a.plaster.box(b.color, x, y, z, w, h, d);
  t.box(SHADE, x, 8, z, w + 2, 16, d + 2)
    .box(IVORY, x, 17, z, w + 3, 3, d + 3)
    .box(0xb57a4b, x, h - 14, z, w + 8, 6, d + 8)
    .box(IVORY, x, h - 7, z, w + 12, 9, d + 12)
    .box(0x99492e, x, h + 1, z, w + 18, 6, d + 18);
  for (let u = -w / 2; u < w / 2; u += 7) {
    t.tube(0xc06038, [x + u, h + 4, b.minz - 10], [x + u, h + 4, b.maxz + 10], 3.4, 3.4, 6);
  }
  for (const s of SIDES) {
    const yaw = s > 0 ? 0 : Math.PI;
    const side = z + s * d * 0.5;
    for (let i = 0; i < Math.floor(w / 65); i++) {
      const u = x + (i - Math.floor(w / 65) * 0.5 + 0.5) * 65;
      shutter(a, u, h - 62, side, yaw, s);
    }
    for (let i = 0; i < Math.floor(d / 75); i++) {
      shutter(a, x + s * w * 0.5, h - 65, z + (i - Math.floor(d / 75) * 0.5 + 0.5) * 75, s * HALF_PI, -s);
    }
    for (let i = 0; i < 9; i++) {
      t.box(i % 2 ? 0xdfac7c : 0xe3b887, x + s * (w / 2 - 5), 26 + i * 15, z, 12, 14, d + 1.7);
    }
  }
  if (b.minz < 0) return;
  // Overhanging balconies with blackened iron rails and clay planters.
  const deck = h - 97;
  t.box(WOOD, x, deck, b.minz - 8, w - 28, 6, 19)
    .box(IRON, x, deck + 25, b.minz - 16, w - 28, 3, 3);
  for (let i = -w / 2 + 15; i < w / 2 - 12; i += 9) {
    t.box(IRON, x + i, deck + 12, b.minz - 16, 1.7, 24, 1.7);
  }
  for (const s of SIDES) {
    const cx = x + s * (w * 0.26);
    t.tube(0xc96b45, [cx, deck + 3, b.minz - 9], [cx, deck + 14, b.minz - 9], 5, 8);
    for (let i = 0; i < 7; i++) {
      const u = cx + Math.cos(i * 1.19) * 7;
      t.tube(0x4d7636, [cx, deck + 10, b.minz - 8], [u, deck + 27 + i, b.minz - i * 2 - 3], 2.7, 1);
      t.box(i % 2 ? 0xe85172 : 0xfb8f65, u, deck + 26 + i, b.minz - i * 2 - 3, 4, 4, 4);
    }
  }
  // Recessed, barred shop doors on the ground floor.
  t.box(0x314453, x, 48, b.minz - 0.48, 62, 96, 1.8);
  for (let i = -3; i <= 3; i++) t.box(0x2b6368, x + i * 8, 46, b.minz - 1.58, 7, 92, 1.8);
  for (const s of SIDES) t.box(0x293d46, x, 45 + s * 28, b.minz - 3.05, 58, 4, 2);
}

function market(a: Art, b: Solid): void {
  const { x, y, z, w, h, d } = dimensions(b);
  const t = a.trim;
  t.box(WOOD, x, y, z, w, h, d);
  for (let i = 0; i < 13; i++) {
    t.box(i % 3 ? 0xa7663d : 0xbb8150, x + (i - 6) * 8, y, z, 7.6, h - 5, d + 2);
  }
  for (const s of SIDES) {
    t.box(0xbb8456, x, y + s * (y - 2), z, w + 5, 5, d + 5);
    for (const q of SIDES) t.box(WOOD, x + s * (w / 2 - 1), 82, z + q * (d / 2 - 1), 4, 108, 4);
  }
  const rng = randomSequence(x + 381);
  const produce = [0xffac20, 0xc93d23, 0x89aa41, 0xffd23b];
  for (let i = 0; i < 4; i++) {
    const u = x + i * 25 - 37.5;
    t.box(PLANK, u, h + 4, z - 11, 24, 8, 34);
    for (let j = 0; j < 15; j++) {
      const cx = u - 7 + j % 3 * 7.4, cz = z - 24 + Math.floor(j / 3) * 6.3;
      t.tube(produce[i]!, [cx, h + 6, cz], [cx, h + 12 + rng() * 2, cz], 4.5, 2.6, 6);
    }
  }
  const stripes = 13;
  for (let i = 0; i < stripes; i++) {
    const width = (w + 18) / stripes, u = x + width * (i - 6);
    const color = i % 2 ? 0xffe2b6 : b.color;
    for (const s of SIDES) {
      t.box(color, u, 134, z + s * 24, width, 3.2, 53, 0, s * 0.325)
        .box(color, u, 119, z + s * 48, width, 15, 3)
        .tube(color, [u, 112, z + s * 47], [u, 112, z + s * 49], width / 2, width / 2, 8);
    }
  }
  t.box(SHADE, x, 142, z, w + 23, 5, 6);
}

function pennants(a: Art, from: Point, to: Point, count: number): void {
  const t = a.trim;
  const p = (u: number, dy = 0): Point => [
    from[0] + (to[0] - from[0]) * u,
    from[1] + (to[1] - from[1]) * u - 41 * Math.sin(Math.PI * u) + dy,
    from[2] + (to[2] - from[2]) * u,
  ];
  const colors = [0xcd4334, 0xffc653, 0x378d9b, 0xffe7be];
  for (let i = 0; i < count; i++) {
    t.tube(0x523734, p(i / count), p((i + 1) / count), 0.69, 0.69, 4);
    const l = p((i + 0.1) / count), r = p((i + 0.84) / count), b = p((i + 0.5) / count, -22);
    const c = colors[i % colors.length]!;
    b[2] += i % 2 ? 4 : -2;
    t.panel(c, l, r, b).panel(c, r, l, b);
  }
}

export function mirage(a: Art, arena: Arena): void {
  for (const b of arena.brushes) {
    const { x, y, z, w, h, d } = dimensions(b);
    switch (b.piece) {
      case 'perimeter':
        a.plaster.box(STONE, x, y, z, w, h, d);
        a.trim.box(IVORY, x, h, z, w + 6, 8, d + 6)
          .box(SHADE, x, 12, z, w + 1, 24, d + 1);
        break;
      case 'building': house(a, b); break;
      case 'vault': arch(a, b); break;
      case 'terrace':
        a.plaster.box(0xdcaa74, x, y, z, w, h, d);
        a.trim.box(IVORY, x, h - 5, z, w + 3, 8, d + 3)
          .box(BLUE, x, h - 14, z, w + 2, 5, d + 2);
        break;
      case 'stairs':
        a.plaster.box(0xe1bc8b, x, y, z, w, h, d);
        a.trim.box(IVORY, x, h - 1, z, w + 1, 2.3, d + 0.35);
        break;
      case 'pier':
        a.plaster.box(0xdfb381, x, y, z, w, h, d);
        for (const height of [9, 83, 92, 161, 182]) {
          a.trim.box(height === 83 ? BLUE : IVORY, x, height, z, w + 6, height === 9 ? 18 : 6, d + 6);
        }
        break;
      case 'ceiling':
        a.plaster.box(0xc08859, x, y, z, w, h, d);
        for (let i = 0; i < 21; i++) a.trim.box(WOOD, x, b.miny - 3, b.minz + 14 + i * 25, w + 29, 8, 9);
        // The pad lands people up here, so the terrace is laid flush with the roof.
        a.trim.box(IVORY, x, b.maxy - 3.4, z, w + 15, 7, d + 18);
        for (let i = 0; i < 14; i++) for (let j = 0; j < 5; j++) {
          a.trim.box((i + j) % 2 ? 0xe3b98a : 0xd29a68, x + (j - 2) * 37, b.maxy, z + (i - 6.5) * 37, 35.4, 0.3, 35.4);
        }
        for (const s of SIDES) {
          a.trim.box(BLUE, x, b.maxy + 0.16, z + s * (d / 2 - 4), w - 8, 0.3, 4).box(BLUE, x + s * (w / 2 - 4), b.maxy + 0.16, z, 4, 0.3, d - 4);
          a.trim.box(0xa8362c, x + 8, b.maxy + 0.3, z + s * 168, 84, 0.5, 128).box(0xf0c27a, x + 8, b.maxy + 0.5, z + s * 168, 64, 0.4, 108).box(0x2f6f7a, x + 8, b.maxy + 0.66, z + s * 168, 38, 0.4, 82);
        }
        break;
      case 'crate': crate(a, b); break;
      case 'container': container(a, b); break;
      case 'stall': market(a, b); break;
    }
  }
  a.sign('A', 236, 79, -288.1, 86, '#ffedce');
  a.sign('B', -227, 69, -284.2, 79, '#185774');
  a.sign('PLAZA', 0, 208, 147.5, 73, '#ffe5ad', '#23535a');
  a.sign('A', 456, 58, 614.5, 70, '#b23d26');
  a.sign('B', -424, 59, 614.5, 66, '#215878');
  for (const s of SIDES) {
    const x = s > 0 ? 282 : -272, z = s > 0 ? -289 : -285;
    const c = s > 0 ? IVORY : 0x164e6a;
    for (const q of SIDES) a.trim.box(c, x, 69 + q * 8, z, 21, 5, 1, 0, 0, 0, -s * q * 0.81);
  }
  for (const [x, y, z, letter, color] of [[396, 72, 125, 'A', '#bb4627'], [-412, 0, 151, 'B', '#185774']] as const) {
    a.paint(x, y, z, 97, 97, Math.PI, canvas(256, 256, ctx => {
      ctx.strokeStyle = ctx.fillStyle = color;
      ctx.lineWidth = 11;
      ctx.beginPath(); ctx.arc(128, 128, 116, 0, Math.PI * 2); ctx.stroke();
      ctx.font = '900 170px Arial'; ctx.textAlign = 'center'; ctx.fillText(letter, 128, 184);
    }), true);
  }
  pennants(a, [175, 193, -237], [-183, 171, -226], 16);
  pennants(a, [-178, 172, -219], [183, 232, 153], 20);
  pennants(a, [198, 195, -204], [-189, 196, 161], 18);
  for (const [x, z, h, base] of [[212, -188, 155, 213], [-263, -186, 127, 189],
    [651, 278, 374, 0], [666, -411, 302, 0], [-663, 481, 409, 0], [-674, -289, 364, 0],
    [341, 662, 372, 0], [-288, 686, 342, 0], [-99, -688, 280, 0], [425, -699, 308, 0]] as const) {
    if (base) a.trim.tube(0xaa6546, [x, base - 4, z], [x, base + 16, z], 19, 25);
    palm(a.trim, x, z, h, base);
  }
}
