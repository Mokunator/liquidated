import { HALF_PI, SIDES } from '../engine/geometry.ts';
import type { Arena, Solid } from './map.ts';
import { Art, canvas, dimensions } from './materials.ts';

const NAVY = 0x213243, FRAME = 0x3e5264, ICE = 0xc9d9e8, GOLD = 0xf6a627;
const PANEL = 0x819aab, GLASS = 0x317898, CYAN = 0x71ddff;

function helipad(a: Art): void {
  a.paint(0, 0, 0, 445, 445, Math.PI, canvas(1024, 1024, c => {
    c.translate(512, 512);
    function disc(r: number, color: string): void {
      c.beginPath(); c.arc(0, 0, r, 0, 2 * Math.PI); c.fillStyle = color; c.fill();
    }
    disc(510, '#303f4c'); disc(489, '#faaa19'); disc(468, '#354857');
    disc(423, '#dae5ed'); disc(412, '#445966');
    c.save();
    c.beginPath(); c.arc(0, 0, 410, 0, 2 * Math.PI); c.clip();
    c.strokeStyle = '#263844'; c.lineWidth = 2;
    for (let i = -5; i <= 5; i++) {
      c.strokeRect(i * 114, -512, 1, 1024);
      c.strokeRect(-512, i * 114, 1024, 1);
    }
    c.restore();
    c.fillStyle = '#edf6f5';
    c.fillRect(-198, -246, 102, 493);
    c.fillRect(96, -246, 102, 493);
    c.fillRect(-102, -46, 204, 92);
    c.save();
    for (let i = 0; i < 120; i++) {
      c.rotate(Math.PI / 60);
      c.fillStyle = i % 10 ? '#a4b7c2' : '#ffb32a';
      c.fillRect(-3, 435, i % 10 ? 5 : 9, i % 10 ? 13 : 24);
    }
    c.restore();
    c.fillStyle = '#ffb234'; c.beginPath();
    c.moveTo(0, -394); c.lineTo(56, -330); c.lineTo(-56, -330); c.fill();
    c.fillStyle = '#fff'; c.textAlign = 'center'; c.font = 'bold 58px Arial'; c.fillText('07', 0, 348);
  }), true);
  for (let i = 0; i < 20; i++) {
    const x = Math.cos(i * Math.PI / 10) * 217, z = Math.sin(i * Math.PI / 10) * 217;
    a.steel.tube(NAVY, [x, 0, z], [x, 2.5, z], 5, 4);
    a.lamps.tube(0xffc044, [x, 2.5, z], [x, 3.3, z], 3.5);
  }
}

function railings(a: Art): void {
  for (const s of SIDES) {
    for (const y of [5, 19, 39]) {
      const h = y === 5 ? 10 : 3;
      const c = y === 39 ? GOLD : NAVY;
      a.steel.box(c, 0, y, s * 620, 1240, h, 5);
      a.steel.box(c, s * 620, y, 0, 5, h, 1240);
    }
    for (let i = -9; i <= 9; i++) {
      a.steel.box(FRAME, s * 620, 21, i * 68, 6, 42, 6);
      a.steel.box(FRAME, i * 68, 21, s * 620, 6, 42, 6);
      if (i % 3) continue;
      a.lamps.box(0xff8138, s * 620, 44, i * 68, 7, 4, 7);
      a.lamps.box(0xff8138, i * 68, 44, s * 620, 7, 4, 7);
    }
    const x = s * 652, z = -s * 561;
    a.steel.tube(ICE, [x, -24, z], [x, 318, z], 3.5, 1.7);
    for (let i = 0; i < 6; i++) {
      a.trim.tube(i % 2 ? 0xe75429 : 0xf9faf6, [x - i * 13, 304 - i * 4, z], [x - (i + 1) * 13, 300 - i * 4, z], 17 - i, 16 - i);
    }
  }
}

function hvac(a: Art, b: Solid): void {
  const { x, y, z, w, d, h } = dimensions(b);
  const m = a.steel;
  m.box(NAVY, x, y, z, w, h, d, 3)
    .box(b.color, x, y + 4, z, w + 1, h - 15, d + 1, 3)
    .box(PANEL, x, h - 3, z, w + 4, 6, d + 4, 1);
  for (const s of SIDES) {
    const face = z + s * (d / 2 + 1);
    m.box(NAVY, x - 10, y, face, w * 0.62, h - 30, 2);
    for (let i = -5; i <= 5; i++) {
      m.box(FRAME, x - 10, y + i * 6.2, face + s * 1.6, w * 0.6, 3.4, 3, 0, 0.29 * s);
    }
    m.box(GOLD, x + w * 0.32, y, face + s, 13, h - 23, 3)
      .box(NAVY, x + w * 0.32, y + 20, face + s * 3, 19, 22, 4);
    a.lamps.box(CYAN, x + w * 0.32, y + 23, face + s * 5.4, 13, 3, 1);
    for (let i = -2; i <= 2; i++) {
      m.box(PANEL, x + s * (w / 2 + 1.5), y, z + 20 * i, 3, 75, 4);
    }
    const cx = x + s * 31;
    m.tube(NAVY, [cx, h - 1, z], [cx, h + 1, z], 29, 29, 20);
    for (let i = 0; i < 8; i++) {
      const theta = i * Math.PI / 4;
      m.box(0x647a88, cx + 16 * Math.cos(theta), h + 1.6, z - 16 * Math.sin(theta), 21, 1.45, 10, 0, 0, theta + 0.36);
    }
    m.tube(ICE, [cx, h, z], [cx, h + 4, z], 6);
  }
}

function server(a: Art, b: Solid): void {
  const { x, y, z, w, d, h } = dimensions(b);
  const m = a.steel;
  m.box(b.color, x, y, z, w, h, d, 3).box(FRAME, x, 8, z, w + 3, 16, d + 3, 2)
    .box(ICE, x, h - 5, z, w + 5, 10, d + 5, 1);
  for (const s of SIDES) {
    const face = z + s * (d / 2 + 1.5);
    for (const q of SIDES) {
      m.box(ICE, x + q * (w / 2 - 5), y, face, 9, h - 5, 5);
      m.box(GLASS, x + q * w * 0.205, y, face, w * 0.37, h - 49, 3);
      m.box(FRAME, x + q * (w / 2 - 4), h - 45, z, 13, 7, d + 8);
    }
    m.box(NAVY, x, y - 11, face + s * 2, w - 26, h * 0.57, 2);
    for (let i = 0; i < 7; i++) {
      m.box(FRAME, x, 29 + i * 10, face + s * 4, w - 31, 7, 3);
      a.lamps.box(i % 3 ? CYAN : 0xffc03d, x + w * 0.22, 29 + i * 10, face + s * 5.7, 8, 1.8, 1);
    }
    for (let i = 0; i < 4; i++) {
      m.box(0x7294ae, x + s * w / 2, h - 31 - i * 22, z, 2, 15, d - 12);
    }
    a.sign(x < 0 ? 'SRV  02' : 'SRV  01', x, h - 19, face + s * 3.5, w * 0.58, '#e3f6ff', '#182d43', s > 0 ? 0 : Math.PI);
  }
}

function bridge(a: Art, b: Solid): void {
  const { x, y, z, w, h, d } = dimensions(b);
  a.plaster.box(PANEL, x, y, z, w, h, d);
  const m = a.steel;
  m.box(NAVY, x, h - 6, z, w + 4, 11, d + 0.1);
  for (const s of SIDES) {
    m.box(ICE, x + s * w / 2, y, z, 4, 25, d);
    a.lamps.box(CYAN, x + s * (w / 2 + 2.4), y, z, 1, 4, d);
    for (let i = -8; i <= 8; i++) {
      m.box(FRAME, x + s * (w / 2 + 2), y, i * 23, 4, 31, 4, 0, 0.4);
    }
    m.box(GOLD, x + s * 59, h + 0.11, z, 5, 0.18, d);
  }
}

function cover(a: Art, b: Solid): void {
  const { x, y, z, w, h, d } = dimensions(b);
  const m = a.steel;
  m.box(b.color, x, y, z, w, h, d, 3)
    .box(NAVY, x, h * 0.23, z, w + 1, h * 0.32, d + 1, 1);
  for (const s of SIDES) {
    m.box(FRAME, x + s * w * 0.36, y, z, 7, h + 2, d + 2, 1.2);
    for (let i = -2; i <= 2; i++) m.box(GOLD, x + w * 0.099 * i, h * 0.23, z + s * (d / 2 + 0.86), 5, 12, 0.97, 0, 0, 0, 0.46);
  }
}

export function apex(a: Art, arena: Arena): void {
  helipad(a);
  railings(a);
  for (const b of arena.brushes) {
    const { x, y, z, w, h, d } = dimensions(b);
    switch (b.piece) {
      case 'bridge': bridge(a, b); break;
      case 'stairs':
        a.plaster.box(PANEL, x, y, z, w, h, d);
        a.steel.box(NAVY, x, h - 2.2, z, w + 1, 4, d + 2)
          .box(GOLD, x, h - 1.6, z + Math.sign(z) * 12, w * 0.91, 3, 1.4);
        break;
      case 'beam':
        a.steel.box(FRAME, x, y, z, w, h, d).box(ICE, x, y, z, w + 1, h - 50, d + 1);
        a.lamps.box(CYAN, x, y + 31, z, w + 1.5, 6, d + 1.5);
        break;
      case 'roof':
        a.steel.box(NAVY, x, y, z, w, h, d, 3)
          .box(ICE, x, y + 4.4, z, w + 4, 10, d + 5, 2);
        for (const s of SIDES) {
          a.lamps.box(CYAN, x + s * 51, b.miny - 0.1, z, 7, 2, d - 12);
          a.steel.box(GOLD, x + s * (w / 2 - 5), y + 1, z, 17, 8, d + 2);
          a.sign(x > 0 ? 'WEST  /  A' : 'EAST  /  B', x, y, z + s * (d / 2 + 3), 118,
            '#effaff', '#233647', s > 0 ? 0 : Math.PI);
        }
        for (let i = -5; i <= 5; i++) a.steel.box(GLASS, x, b.maxy - 0.9, z + i * 37, w - 53, 2, 34);
        break;
      case 'barrier': cover(a, b); break;
      case 'server': server(a, b); break;
      case 'hvac': hvac(a, b); break;
    }
  }
  // Staggered towers directly behind the pad anchor the near skyline.
  for (const s of SIDES) {
    const x = s * 591, z = 965, h = s > 0 ? 476 : 337;
    a.steel.box(GLASS, x, (h - 450) / 2, z, 220, h + 450, 235, 12)
      .box(ICE, x, h, z, 247, 30, 254, 5);
    for (let i = 0; i < 12; i++) a.trim.box(FRAME, x, h - i * 45 - 25, z, 224, 5, 242);
    for (let i = -3; i <= 3; i++) {
      a.steel.box(ICE, x + i * 33, (h - 300) / 2, z - 119, 6, h + 300, 8);
    }
    a.sign('APEX', x, h - 59, z - 125, 175, '#f7fafc', '#21384c');
    a.steel.tube(FRAME, [x, h, z], [x, h + 199, z], 8, 2);
    a.lamps.box(0xff5142, x, h + 201, z, 5, 7, 5);
    for (const q of SIDES) {
      a.steel.box(ICE, s * 650, -45, q * 594, 124, 85, 80, 5)
        .box(NAVY, s * 691, 37, q * 594, 37, 160, 33, 4, 0, HALF_PI);
      a.lamps.box(0xff783e, s * 691, 124, q * 594, 24, 6, 21);
    }
  }
}
