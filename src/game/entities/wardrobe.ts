import * as THREE from 'three';
import { DYES, TONES, type Outfit } from '../cosmetics/catalog.ts';
import { ARMOR, CLOTH, Fabric, Facets, joint, LEATHER, METAL, RUBBER, SIDES, SKIN, type Section } from '../engine/geometry.ts';
import { dressArm, shade, type Arm, type ArmStyle, type Glove } from './arms.ts';
import {
  belt, combatBoot, greave, headJoint, helmet, kitFor, legJoints, plates, type Headgear, type Kit, type Leg, type PlateFinish,
} from './armor.ts';

/** Everybody is the same height and has the same hitboxes. Only the look changes. */
export interface Wearer {
  outfit: Outfit;
  body: THREE.Material;
  emission: THREE.Material;
}

const GOLD = 0xe5ac22, PALE = 0xf7d262, INK = 0x14181e, WHITE = 0xefece4, STEEL = 0x8f9eab;
const at = <T>(list: readonly T[], i: number): T => list[i] ?? list[0]!;
/** Tone -1 is the shop's faceless mannequin. */
export const MANNEQUIN = -1;
const skinOf = (outfit: Outfit): number => outfit.tone === MANNEQUIN ? 0x66737f : at(TONES, outfit.tone);

type Point = [x: number, y: number, z: number];

/** The outside of a loft at a height and a bearing: 0 is the front, a quarter turn is +X. */
function surface(sections: Section[], turn: number, y: number, out: number, cut: number): Point {
  let i = 1;
  while (i < sections.length - 1 && y > sections[i]![0]) i++;
  const lo = sections[i - 1]!, hi = sections[i]!, t = Math.max(0, Math.min(1, (y - lo[0]) / (hi[0] - lo[0])));
  const mix = (k: 1 | 2 | 3 | 4) => (lo[k] ?? 0) * (1 - t) + (hi[k] ?? 0) * t;
  const s = Math.sin(turn), c = Math.cos(turn), a = Math.abs(s) * 2 / mix(1), b = Math.abs(c) * 2 / mix(2);
  const r = Math.min(1 / a, 1 / b, (2 - 2 * cut) / (a + b)) + out;
  return [mix(3) + s * r, y, mix(4) + c * r];
}

/** A strap laid over a loft along [bearing, height] points. It bends round every
 * edge of the body, where a straight piece would float in front or cut through. */
function ribbon(f: Fabric, color: number, sections: Section[], path: [turn: number, y: number][], width: number, out = 0.006, cut = 0.23): Fabric {
  const walk: [number, number][] = [];
  for (let i = 1; i < path.length; i++) {
    const [t0, y0] = path[i - 1]!, [t1, y1] = path[i]!, n = Math.max(2, Math.ceil(Math.abs(t1 - t0) / 0.2), Math.ceil(Math.abs(y1 - y0) / 0.035));
    for (let j = i > 1 ? 1 : 0; j <= n; j++) walk.push([t0 + (t1 - t0) * j / n, y0 + (y1 - y0) * j / n]);
  }
  const on = ([turn, y]: [number, number]): THREE.Vector3 => new THREE.Vector3(...surface(sections, turn, y, out, cut));
  const rows = walk.map((here, i): Point[] => {
    const p = on(here), along = on(walk[Math.min(i + 1, walk.length - 1)]!).sub(on(walk[Math.max(i - 1, 0)]!));
    const face = on([here[0] + 0.03, here[1]]).sub(on([here[0] - 0.03, here[1]])).cross(on([here[0], here[1] + 0.004]).sub(on([here[0], here[1] - 0.004])));
    const side = face.cross(along).setLength(width / 2);
    return [-1, -0.33, 0.33, 1].map(q => {
      const e = p.clone().addScaledVector(side, q), [, , , x = 0, z = 0] = sections[Math.floor(sections.length / 2)]!;
      return surface(sections, Math.atan2(e.x - x, e.z - z), e.y, out, cut);
    });
  });
  for (let i = 1; i < rows.length; i++) for (let j = 1; j < 4; j++) f.panel(color, rows[i - 1]![j - 1]!, rows[i]![j - 1]!, rows[i]![j]!, rows[i - 1]![j]!);
  return f;
}

// --- Head ----------------------------------------------------------------
// The head joint sits at the top of the neck, with +Z toward the face.

const SKULL: Section[] = [
  [0.016, 0.082, 0.082, 0, 0.044], [0.046, 0.132, 0.152, 0, 0.021], [0.098, 0.17, 0.192, 0, 0.005],
  [0.165, 0.186, 0.206, 0, -0.002], [0.228, 0.186, 0.21, 0, -0.006], [0.276, 0.16, 0.184, 0, -0.01], [0.306, 0.098, 0.12, 0, -0.012],
];
/** The head with its hair cut short, for anything strapped around it. */
const SHORN: Section[] = [[0.09, 0.19, 0.212, 0, -0.012], [0.16, 0.202, 0.228, 0, -0.012], [0.232, 0.206, 0.23, 0, -0.01], [0.29, 0.18, 0.2, 0, -0.01]];

function skull(f: Fabric, skin: number, dye: number, blank: boolean): void {
  const dark = shade(skin, 0.82);
  f.as(SKIN).loft(skin, SKULL, 0.2);
  if (blank) return;
  f.box(shade(skin, 1.06), 0, 0.137, 0.105, 0.025, 0.05, 0.02, 0.007, -0.2)
    .box(shade(skin, 0.68), 0, 0.083, 0.0995, 0.05, 0.007, 0.006);
  for (const s of SIDES) {
    f.box(dark, s * 0.094, 0.152, -0.008, 0.017, 0.052, 0.034, 0.006, 0, s * 0.24)
      .as(RUBBER).box(0xf6f3ec, s * 0.038, 0.1655, 0.1, 0.034, 0.018, 0.006)
      .box(0x2a2320, s * 0.0365, 0.165, 0.1022, 0.0145, 0.018, 0.0055)
      .as(SKIN).box(dark, s * 0.038, 0.1765, 0.1005, 0.038, 0.005, 0.008)
      .as(CLOTH).box(shade(dye, 0.8), s * 0.0395, 0.192, 0.102, 0.045, 0.011, 0.01, 0.002, 0, 0, s * 0.1);
  }
}

type Hair = (f: Fabric, dye: number, light: number) => void;
/** Sides and back only. It stops short of the brow, so it sits under any hat. */
const fade: Hair = (f, dye) => f.loft(shade(dye, 0.8), [
  [0.108, 0.186, 0.176, 0, -0.026], [0.15, 0.196, 0.19, 0, -0.026], [0.206, 0.199, 0.204, 0, -0.022], [0.228, 0.198, 0.208, 0, -0.018],
], 0.2);
const curtains: Hair = (f, dye, light) => {
  f.loft(dye, [[-0.13, 0.12, 0.04, 0, -0.1], [-0.05, 0.19, 0.058, 0, -0.105], [0.1, 0.206, 0.07, 0, -0.096], [0.23, 0.2, 0.12, 0, -0.062]], 0.22);
  for (const s of SIDES) f.box(dye, s * 0.101, 0.085, -0.022, 0.026, 0.27, 0.1, 0.01, 0, 0, s * 0.05)
    .box(light, s * 0.106, 0.1, 0.034, 0.022, 0.23, 0.034, 0.009, -0.05, 0, s * 0.06);
};
const HAIR: Record<string, { top: Hair; under: Hair }> = {
  crop: {
    under: fade,
    top(f, dye, light) {
      fade(f, dye, light);
      f.loft(dye, [[0.226, 0.204, 0.222, 0, -0.004], [0.268, 0.2, 0.222, 0, -0.002], [0.304, 0.158, 0.182, 0, 0], [0.319, 0.1, 0.12]], 0.2);
      // Choppy locks, all swept the same way.
      for (let i = 0; i < 6; i++) {
        const x = -0.074 + i * 0.026, tone = i % 2 ? light : dye;
        f.tube(tone, [x, 0.292, 0.062], [x + 0.03, 0.234 + (i % 3) * 0.007, 0.118 - Math.abs(i - 2.5) * 0.005], 0.029, 0.009, 4);
      }
      for (let i = 0; i < 9; i++) {
        const x = (i % 3 - 1) * 0.044 - 0.006, z = (Math.floor(i / 3) - 1) * 0.048 - 0.012;
        f.tube(i % 2 ? dye : light, [x - 0.012, 0.284, z - 0.012], [x + 0.022, 0.338 - Math.abs(x) * 0.3 - Math.abs(z) * 0.12, z + 0.034], 0.034, 0.013, 4);
      }
    },
  },
  buzz: {
    under: fade,
    top: (f, dye) => f.loft(shade(dye, 0.92), [
      [0.112, 0.186, 0.176, 0, -0.026], [0.19, 0.196, 0.202, 0, -0.022], [0.235, 0.194, 0.214, 0, -0.008], [0.28, 0.167, 0.19, 0, -0.01], [0.313, 0.1, 0.122, 0, -0.012],
    ], 0.2),
  },
  spikes: {
    under: fade,
    top(f, dye, light) {
      fade(f, dye, light);
      f.loft(dye, [[0.224, 0.202, 0.222, 0, -0.006], [0.27, 0.19, 0.21, 0, -0.006], [0.306, 0.12, 0.14, 0, -0.008]], 0.2);
      const spots: [number, number][] = [[-0.07, 0.07], [0, 0.092], [0.07, 0.07], [-0.082, 0], [0.082, 0], [-0.04, 0.04], [0.042, 0.034], [0, -0.01], [-0.066, -0.07], [0.066, -0.07], [0, -0.09]];
      spots.forEach(([x, z], i) => f.tube(i % 3 ? dye : light, [x * 0.8, 0.25, z * 0.86], [x * 1.42, 0.37 - Math.hypot(x, z) * 0.32, z * 1.3 + 0.014], 0.034, 0.003, 5));
    },
  },
  long: {
    under: curtains,
    top(f, dye, light) {
      curtains(f, dye, light);
      f.loft(dye, [[0.218, 0.21, 0.222, 0, -0.01], [0.27, 0.198, 0.214, 0, -0.008], [0.308, 0.136, 0.156, 0, -0.01], [0.322, 0.07, 0.1, 0, -0.012]], 0.2);
      for (const s of SIDES) f.tube(light, [s * 0.008, 0.302, 0.07], [s * 0.088, 0.222, 0.092], 0.024, 0.022, 6)
        .tube(dye, [s * 0.086, 0.226, 0.09], [s * 0.102, 0.12, 0.07], 0.022, 0.014, 6);
    },
  },
  bun: {
    under: fade,
    top(f, dye, light) {
      f.loft(dye, [[0.11, 0.187, 0.178, 0, -0.026], [0.19, 0.199, 0.206, 0, -0.022], [0.236, 0.198, 0.22, 0, -0.008], [0.284, 0.162, 0.186, 0, -0.012], [0.315, 0.09, 0.11, 0, -0.016]], 0.2)
        .loft(light, [[0.296, 0.05, 0.05, 0, -0.062], [0.318, 0.086, 0.086, 0, -0.07], [0.354, 0.09, 0.09, 0, -0.074], [0.384, 0.046, 0.046, 0, -0.076]], 0.26)
        .tube(GOLD, [0, 0.3, -0.06], [0, 0.312, -0.063], 0.036, 0.036, 10);
    },
  },
  mohawk: {
    under: fade,
    top(f, dye, light) {
      f.loft(shade(dye, 0.55), [[0.12, 0.186, 0.178, 0, -0.026], [0.2, 0.193, 0.202, 0, -0.02], [0.236, 0.192, 0.211, 0, -0.008], [0.278, 0.163, 0.187, 0, -0.01], [0.309, 0.1, 0.122, 0, -0.012]], 0.2);
      for (let i = 0; i < 7; i++) {
        const a = -0.62 + i * 0.36, y = 0.2 + Math.cos(a) * 0.105, z = -0.012 - Math.sin(a) * 0.108;
        f.tube(i % 2 ? dye : light, [0, y, z], [0, y + Math.cos(a) * 0.115, z - Math.sin(a) * 0.1 - 0.012], 0.033, 0.012, 4);
      }
    },
  },
  afro: {
    under(f, dye, light) {
      fade(f, dye, light);
      for (const s of SIDES) f.box(dye, s * 0.115, 0.135, -0.03, 0.07, 0.13, 0.14, 0.028);
      f.box(dye, 0, 0.12, -0.12, 0.2, 0.15, 0.07, 0.028);
    },
    top: (f, dye) => f.loft(dye, [
      [0.07, 0.21, 0.15, 0, -0.062], [0.12, 0.3, 0.24, 0, -0.052], [0.2, 0.36, 0.27, 0, -0.05], [0.238, 0.372, 0.33, 0, -0.03],
      [0.32, 0.356, 0.336, 0, -0.022], [0.392, 0.27, 0.262, 0, -0.018], [0.43, 0.14, 0.14, 0, -0.016],
    ], 0.27),
  },
};

// --- Hats ----------------------------------------------------------------

interface Hat {
  /** none sits on the hair, open smooths it down, top hides it, full hides the whole head. */
  cover: 'none' | 'open' | 'top' | 'full';
  make?: (f: Fabric, glow: Facets) => void;
  led?: number;
}
const ring = (f: Facets, color: number, y: number, r: number, thick: number, z = -0.01, sides = 20): void => {
  for (let i = 0; i < sides; i++) {
    const a = i / sides * Math.PI * 2, b = (i + 1.04) / sides * Math.PI * 2;
    f.tube(color, [Math.sin(a) * r, y, Math.cos(a) * r + z], [Math.sin(b) * r, y, Math.cos(b) * r + z], thick, thick, 6);
  }
};

/** A brim that curls up at the sides, in one piece. */
function brim(f: Fabric, color: number, y: number, inner: [number, number], outer: [number, number], curl: number, dip: number): void {
  const N = 24, THICK = 0.007;
  const p = (i: number, [w, d]: [number, number], far: boolean, up: number): Point => {
    const a = i / N * Math.PI * 2, s = Math.sin(a), c = Math.cos(a);
    return [s * w, y + up + (far ? curl * s * s - dip * c * c : 0), c * d - 0.008];
  };
  for (let i = 0; i < N; i++) {
    const [a, b, c, d] = [p(i, inner, false, THICK), p(i, outer, true, THICK), p(i + 1, outer, true, THICK), p(i + 1, inner, false, THICK)];
    const [e, g, h, k] = [p(i, inner, false, 0), p(i, outer, true, 0), p(i + 1, outer, true, 0), p(i + 1, inner, false, 0)];
    f.panel(color, a, b, c, d).panel(shade(color, 0.62), k, h, g, e).panel(shade(color, 1.18), g, h, c, b);
  }
}

const HATS: Record<string, Hat> = {
  snapback: {
    cover: 'top',
    make(f) {
      f.loft(0x20262e, [[0.192, 0.21, 0.226, 0, -0.012], [0.246, 0.213, 0.232, 0, -0.012], [0.296, 0.176, 0.192, 0, -0.014], [0.323, 0.1, 0.11, 0, -0.016]], 0.22)
        .loft(0x2d353f, [[0.196, 0.16, 0.04, 0, 0.088], [0.246, 0.16, 0.036, 0, 0.09], [0.286, 0.13, 0.03, 0, 0.07]], 0.2)
        .tube(GOLD, [0, 0.32, -0.016], [0, 0.331, -0.016], 0.012, 0.009);
      f.box(GOLD, 0, 0.199, 0.156, 0.112, 0.012, 0.124, 0.004, 0.1);
      for (const s of SIDES) f.box(GOLD, s * 0.072, 0.194, 0.146, 0.05, 0.012, 0.108, 0.004, 0.1, 0, -s * 0.24);
      // The studio's pistol, stitched on the front.
      f.box(PALE, 0.004, 0.252, 0.1105, 0.052, 0.014, 0.005, 0, -0.14).box(PALE, 0.02, 0.238, 0.1115, 0.014, 0.024, 0.005, 0, -0.1, 0, 0.2);
    },
  },
  beanie: {
    cover: 'top',
    make(f) {
      f.loft(0x2f6b70, [[0.18, 0.212, 0.228, 0, -0.012], [0.24, 0.217, 0.234, 0, -0.012], [0.296, 0.19, 0.206, 0, -0.014], [0.336, 0.12, 0.134, 0, -0.016], [0.354, 0.05, 0.056, 0, -0.017]], 0.24)
        .loft(0x3b8187, [[0.166, 0.219, 0.234, 0, -0.012], [0.178, 0.229, 0.244, 0, -0.012], [0.218, 0.229, 0.245, 0, -0.012], [0.228, 0.22, 0.236, 0, -0.012]], 0.24);
      for (let i = 0; i < 22; i++) {
        const a = i / 22 * Math.PI * 2;
        f.box(0x2a6166, Math.sin(a) * 0.11, 0.198, Math.cos(a) * 0.118 - 0.012, 0.007, 0.044, 0.012, 0, 0, a);
      }
    },
  },
  bucket: {
    cover: 'top',
    make(f) {
      f.loft(0x8b915f, [[0.218, 0.214, 0.23, 0, -0.01], [0.306, 0.188, 0.202, 0, -0.012], [0.322, 0.164, 0.178, 0, -0.012]], 0.25)
        .loft(0x7a8053, [[0.187, 0.326, 0.344, 0, -0.006], [0.193, 0.33, 0.348, 0, -0.006], [0.228, 0.218, 0.234, 0, -0.01]], 0.25)
        .loft(0x6b7147, [[0.219, 0.219, 0.235, 0, -0.01], [0.232, 0.217, 0.233, 0, -0.01]], 0.25);
    },
  },
  headset: {
    cover: 'none',
    make(f, glow) {
      f.as(RUBBER);
      let from: [number, number, number] = [-0.116, 0.17, -0.012];
      for (let i = 1; i <= 8; i++) {
        const a = Math.PI * i / 8, to: [number, number, number] = [-0.116 * Math.cos(a), 0.17 + Math.sin(a) * 0.176, -0.012];
        f.tube(i % 8 < 2 ? STEEL : INK, from, to, 0.013, 0.013, 6);
        from = to;
      }
      for (const s of SIDES) {
        f.tube(0x262d36, [s * 0.092, 0.154, -0.008], [s * 0.13, 0.154, -0.008], 0.046, 0.04, 12)
          .tube(GOLD, [s * 0.13, 0.154, -0.008], [s * 0.134, 0.154, -0.008], 0.03, 0.027, 12);
        glow.tube(0xffd35a, [s * 0.134, 0.154, -0.008], [s * 0.1355, 0.154, -0.008], 0.012, 0.012, 10);
      }
      f.tube(INK, [-0.122, 0.128, 0.018], [-0.098, 0.082, 0.098], 0.006, 0.005).tube(INK, [-0.098, 0.082, 0.098], [-0.046, 0.074, 0.122], 0.005, 0.005)
        .box(0x2b333d, -0.04, 0.074, 0.122, 0.022, 0.016, 0.016, 0.005);
    },
  },
  outlaw: {
    cover: 'top',
    make(f) {
      const hide = 0x7c4f2c;
      f.as(LEATHER).loft(hide, [[0.206, 0.206, 0.226, 0, -0.01], [0.27, 0.194, 0.212, 0, -0.01], [0.332, 0.166, 0.186, 0, -0.012], [0.35, 0.14, 0.16, 0, -0.012]], 0.24)
        .box(shade(hide, 0.62), 0, 0.35, -0.012, 0.026, 0.012, 0.136, 0.004)
        .loft(0x2a1c12, [[0.205, 0.212, 0.232, 0, -0.01], [0.232, 0.209, 0.229, 0, -0.01]], 0.24);
      brim(f, shade(hide, 0.9), 0.199, [0.098, 0.108], [0.186, 0.212], 0.058, 0.01);
      f.as(METAL).box(GOLD, 0, 0.219, 0.107, 0.034, 0.022, 0.006, 0.002);
    },
  },
  tophat: {
    cover: 'top',
    make(f) {
      f.as(LEATHER).loft(0x15181f, [[0.2, 0.298, 0.318, 0, -0.008], [0.211, 0.302, 0.322, 0, -0.008]], 0.26)
        .loft(0x1b1f28, [[0.21, 0.214, 0.236, 0, -0.01], [0.3, 0.204, 0.224, 0, -0.012], [0.4, 0.224, 0.244, 0, -0.014], [0.408, 0.214, 0.234, 0, -0.014]], 0.22)
        .loft(0x7a45c9, [[0.21, 0.222, 0.244, 0, -0.01], [0.254, 0.215, 0.236, 0, -0.011]], 0.22)
        .as(METAL).box(GOLD, 0.083, 0.236, 0.087, 0.03, 0.03, 0.007, 0.002, 0, 0.83);
    },
  },
  horns: {
    cover: 'none',
    make(f) {
      f.as(LEATHER).loft(0x3a2c22, [[0.2, 0.206, 0.224, 0, -0.012], [0.226, 0.209, 0.228, 0, -0.012]], 0.22);
      for (const s of SIDES) {
        const path: [number, number, number, number][] = [[0.09, 0.225, 0, 0.037], [0.155, 0.242, 0.012, 0.032], [0.2, 0.292, 0.036, 0.024], [0.206, 0.352, 0.066, 0.014], [0.19, 0.396, 0.088, 0.002]];
        for (let i = 0; i < 4; i++) {
          const [x, y, z, r] = path[i]!, [x2, y2, z2, r2] = path[i + 1]!;
          f.as(RUBBER).tube([0xe9dcc2, 0xd9c8a6, 0x9c8463, 0x3f3227][i]!, [s * x, y, z], [s * x2, y2, z2], r, r2, 8);
        }
        f.as(METAL).tube(GOLD, [s * 0.094, 0.226, 0.001], [s * 0.116, 0.232, 0.005], 0.041, 0.04, 8);
      }
    },
  },
  bear: {
    cover: 'top',
    make(f) {
      const fur = 0x7a5236, deep = 0x5f3e28;
      f.loft(fur, [[0.176, 0.226, 0.24, 0, -0.014], [0.206, 0.24, 0.256, 0, -0.012], [0.27, 0.238, 0.254, 0, -0.012], [0.324, 0.186, 0.2, 0, -0.014], [0.348, 0.1, 0.11, 0, -0.016]], 0.25)
        .loft(deep, [[0.17, 0.228, 0.236, 0, -0.016], [0.186, 0.236, 0.247, 0, -0.014]], 0.25)
        .box(0xc9a27a, 0, 0.228, 0.122, 0.084, 0.05, 0.05, 0.016).as(LEATHER).box(INK, 0, 0.243, 0.148, 0.032, 0.02, 0.014, 0.006);
      for (const s of SIDES) {
        f.as(CLOTH).tube(fur, [s * 0.09, 0.334, -0.034], [s * 0.09, 0.334, 0.004], 0.043, 0.043, 10).tube(0xc98f7a, [s * 0.09, 0.332, 0.004], [s * 0.09, 0.332, 0.008], 0.027, 0.025, 10)
          .as(LEATHER).box(INK, s * 0.045, 0.27, 0.115, 0.016, 0.02, 0.01, 0.004);
      }
    },
  },
  crown: {
    cover: 'open',
    make(f, glow) {
      f.as(METAL);
      const n = 10;
      for (let i = 0; i < n; i++) {
        const a = i / n * Math.PI * 2, x = Math.sin(a), z = Math.cos(a);
        f.box(GOLD, x * 0.107, 0.254, z * 0.115 - 0.012, 0.073, 0.046, 0.013, 0.002, 0, a)
          .box(PALE, x * 0.11, 0.234, z * 0.118 - 0.012, 0.075, 0.011, 0.014, 0, 0, a);
        const tall = i % 2 === 0;
        f.tube(GOLD, [x * 0.108, 0.27, z * 0.116 - 0.012], [x * 0.121, tall ? 0.346 : 0.314, z * 0.129 - 0.012], 0.026, 0.004, 4)
          .tube(PALE, [x * 0.121, tall ? 0.34 : 0.308, z * 0.129 - 0.012], [x * 0.121, tall ? 0.356 : 0.32, z * 0.129 - 0.012], 0.009, 0.009, 6);
        glow.box(tall ? 0xff4766 : 0x4cc3ff, x * 0.1145, 0.257, z * 0.1225 - 0.012, 0.014, 0.018, 0.006, 0, 0, a);
      }
    },
  },
  halo: {
    cover: 'none',
    make(_, glow) {
      ring(glow, 0xffe89a, 0.41, 0.128, 0.012, -0.012, 24);
      ring(glow, 0xfffdf0, 0.41, 0.128, 0.0065, -0.012, 24);
    },
  },
  helmet: { cover: 'full', led: 0xefb50e }, hood: { cover: 'full', led: 0xff5a4a }, cyber: { cover: 'full', led: 0x5ad0ff },
};

// --- Faces ---------------------------------------------------------------

type Make = (f: Fabric, glow: Facets) => void;
const FACES: Record<string, Make> = {
  shades(f) {
    f.as(0.8);
    for (const s of SIDES) f.box(0x0c0e12, s * 0.0395, 0.166, 0.1055, 0.056, 0.032, 0.012, 0.005, 0, s * 0.1)
      .box(0x3a4452, s * 0.03, 0.173, 0.1125, 0.018, 0.005, 0.002, 0, 0, s * 0.1, 0.5)
      .box(0x1a1e25, s * 0.081, 0.175, 0.099, 0.044, 0.012, 0.009, 0.003, 0, s * 0.32).box(0x1a1e25, s * 0.1015, 0.174, 0.04, 0.007, 0.011, 0.108, 0.002);
    f.box(0x1a1e25, 0, 0.176, 0.108, 0.026, 0.007, 0.01);
  },
  bandana(f) {
    const red = 0xb5302b;
    f.loft(red, [[-0.012, 0.1, 0.1, 0, 0.044], [0.04, 0.15, 0.172, 0, 0.022], [0.096, 0.187, 0.208, 0, 0.006], [0.136, 0.195, 0.216, 0, 0]], 0.2)
      .loft(shade(red, 0.75), [[0.129, 0.198, 0.219, 0, 0], [0.141, 0.198, 0.219, 0, 0]], 0.2)
      .box(red, 0, 0.126, 0.111, 0.04, 0.046, 0.024, 0.009, -0.14); // pulled up over the nose
    for (let i = -2; i <= 2; i++) f.box(WHITE, i * 0.024, 0.107 - (i & 1) * 0.022, 0.1105 - (i & 1) * 0.0035, 0.008, 0.008, 0.003, 0, -0.1, 0, 0.785);
    f.box(red, 0, 0.112, -0.114, 0.05, 0.034, 0.028, 0.01).box(red, -0.03, 0.074, -0.122, 0.026, 0.074, 0.012, 0.003, 0.2, 0, 0.3)
      .box(shade(red, 0.8), 0.028, 0.068, -0.124, 0.026, 0.08, 0.012, 0.003, 0.24, 0, -0.26);
  },
  patch(f) {
    f.as(LEATHER).box(INK, -0.039, 0.166, 0.1065, 0.052, 0.044, 0.011, 0.008, 0, -0.08);
    ribbon(f, INK, SHORN, Array.from({ length: 13 }, (_, i): [number, number] => { const a = i / 12 * Math.PI * 2; return [a, 0.193 + Math.sin(a) * 0.028]; }), 0.011, 0.002, 0.2);
  },
  gasmask(f, glow) {
    const hide = 0x353b32;
    f.as(RUBBER).loft(hide, [[0.004, 0.102, 0.1, 0, 0.056], [0.05, 0.152, 0.176, 0, 0.032], [0.108, 0.186, 0.206, 0, 0.014], [0.19, 0.198, 0.22, 0, 0.002], [0.214, 0.196, 0.214, 0, 0]], 0.2)
      .tube(0x22271f, [0, 0.072, 0.11], [0, 0.066, 0.146], 0.03, 0.026, 10).tube(STEEL, [0, 0.066, 0.146], [0, 0.0655, 0.149], 0.019, 0.019, 10)
      .box(hide, 0, 0.134, 0.113, 0.046, 0.074, 0.032, 0.011, -0.16);
    ribbon(f, 0x22271f, SHORN, [[1.1, 0.196], [Math.PI, 0.206], [Math.PI * 2 - 1.1, 0.196]], 0.018, 0.004, 0.2);
    for (const s of SIDES) {
      f.tube(0x1c201a, [s * 0.043, 0.166, 0.104], [s * 0.046, 0.167, 0.12], 0.034, 0.031, 12)
        .as(ARMOR).tube(0x5a6455, [s * 0.058, 0.056, 0.094], [s * 0.094, 0.032, 0.136], 0.032, 0.03, 10).tube(0x2a2f28, [s * 0.094, 0.032, 0.136], [s * 0.1, 0.028, 0.143], 0.033, 0.033, 10).as(RUBBER);
      glow.tube(0xd8a83a, [s * 0.046, 0.167, 0.12], [s * 0.0463, 0.1671, 0.1215], 0.0255, 0.0255, 12);
    }
  },
  laser(f, glow) {
    f.as(ARMOR).box(0x171c23, 0, 0.17, 0.092, 0.178, 0.046, 0.036, 0.012);
    glow.box(0xff2f55, 0, 0.17, 0.1102, 0.142, 0.01, 0.004);
    for (const s of SIDES) {
      f.box(0x171c23, s * 0.096, 0.17, 0.042, 0.02, 0.04, 0.116, 0.006).box(0x39434f, s * 0.104, 0.17, 0.0, 0.01, 0.03, 0.05, 0.004);
      glow.box(0xff2f55, s * 0.0825, 0.17, 0.097, 0.018, 0.01, 0.004, 0, 0, s * 0.9).box(0xff2f55, s * 0.106, 0.17, 0.05, 0.003, 0.008, 0.07);
    }
  },
  pixel(f) {
    const u = 0.0118, px = (color: number, x: number, y: number, w: number, h: number, z = 0.11) =>
      f.box(color, x * u, 0.187 - y * u, z, w * u, h * u, 0.011);
    f.as(RUBBER);
    px(INK, 0, 0, 16, 1);
    for (const s of SIDES) {
      px(INK, s * 4.4, 1, 6, 1); px(INK, s * 4.4, 2, 6, 1); px(INK, s * 4.4, 3, 4, 1);
      f.box(INK, s * 0.096, 0.187, 0.045, 0.008, u, 0.12);
    }
    for (const x of [-6, 2.8]) { px(WHITE, x, 1, 1, 1, 0.1115); px(WHITE, x + 1, 2, 1, 1, 0.1115); px(WHITE, x + 2, 1, 1, 1, 0.1115); }
  },
  kitsune(f) {
    const red = 0xc73a2e;
    f.as(LEATHER).loft(WHITE, [[0.012, 0.07, 0.09, 0, 0.076], [0.05, 0.122, 0.17, 0, 0.044], [0.11, 0.178, 0.212, 0, 0.018], [0.19, 0.2, 0.22, 0, 0.006], [0.236, 0.188, 0.204, 0, 0.004]], 0.22)
      .loft(WHITE, [[0.05, 0.05, 0.05, 0, 0.13], [0.088, 0.062, 0.062, 0, 0.12], [0.118, 0.05, 0.03, 0, 0.114]], 0.24)
      .box(INK, 0, 0.095, 0.151, 0.022, 0.014, 0.01, 0.004).box(red, 0, 0.205, 0.1145, 0.016, 0.05, 0.004, 0, -0.06)
      .box(GOLD, 0, 0.205, 0.1165, 0.006, 0.03, 0.004, 0, -0.06);
    for (const s of SIDES) {
      f.box(INK, s * 0.045, 0.166, 0.1155, 0.046, 0.011, 0.005, 0, 0, 0, s * 0.32).box(red, s * 0.05, 0.185, 0.115, 0.05, 0.007, 0.004, 0, 0, 0, s * 0.36);
      for (let i = 0; i < 2; i++) f.box(red, s * (0.058 + i * 0.006), 0.112 - i * 0.02, 0.112 - i * 0.004, 0.036, 0.006, 0.004, 0, 0, s * 0.2, -s * 0.16);
      f.tube(WHITE, [s * 0.066, 0.222, 0.05], [s * 0.087, 0.33, 0.036], 0.036, 0.003, 4).tube(red, [s * 0.066, 0.232, 0.069], [s * 0.084, 0.304, 0.05], 0.017, 0.002, 4);
    }
  },
};

/** A little larger than life, so faces and hats read across a map. Still well
 * inside the head's hitbox, which no outfit changes. */
const HEAD_SCALE = 1.13;

export function dressHead(torso: THREE.Group, { outfit, body, emission }: Wearer): THREE.Group {
  const head = headJoint(torso), hat = HATS[outfit.hat];
  const skin = skinOf(outfit), dye = at(DYES, outfit.dye), light = shade(dye, 1.32);
  if (hat?.cover === 'full') {
    helmet(head, kitFor(outfit.hat === 'cyber' ? 'carbon' : 'obsidian', outfit.hat as Headgear, hat.led!, body, emission));
    return head;
  }
  head.scale.setScalar(HEAD_SCALE);
  const f = new Fabric(SKIN), glow = new Facets();
  skull(f, skin, dye, outfit.tone === MANNEQUIN);
  f.as(CLOTH);
  const hair = HAIR[outfit.hair];
  if (hair) (hat?.cover === 'top' || hat?.cover === 'open' ? hair.under : hair.top)(f, dye, light);
  if (hair && hat?.cover === 'open') f.loft(dye, [[0.224, 0.2, 0.217, 0, -0.008], [0.268, 0.191, 0.208, 0, -0.008], [0.304, 0.15, 0.168, 0, -0.008], [0.319, 0.088, 0.106, 0, -0.008]], 0.2);
  f.as(CLOTH);
  FACES[outfit.face]?.(f, glow);
  f.as(CLOTH);
  hat?.make?.(f, glow);
  f.attach(head, body);
  if (!glow.empty) glow.attach(head, emission, 'visor');
  return head;
}

// --- Tops ----------------------------------------------------------------
// Torso space starts at the hips. Shoulders are at 0.54 and the neck at 0.6.

const TORSO: Section[] = [
  // The hem hangs clear of the hips and thighs, in any stance and however the waist twists.
  [-0.07, 0.466, 0.332], [-0.012, 0.442, 0.312], [0.07, 0.38, 0.256], [0.16, 0.364, 0.242], [0.33, 0.41, 0.25], [0.45, 0.442, 0.244], [0.538, 0.408, 0.208], [0.594, 0.236, 0.166],
];
const grown = (sections: Section[], w: number, d: number, dz = 0): Section[] => sections.map(([y, a, b, x = 0, z = 0]) => [y, a + w, b + d, x, z + dz]);
/** The torso's width and depth at a height, for placing trim flush on it. */
function profile(y: number, sections: Section[]): [w: number, d: number] {
  for (let i = 1; i < sections.length; i++) {
    const [y0, w0, d0] = sections[i - 1]!, [y1, w1, d1] = sections[i]!;
    if (y > y1 && i < sections.length - 1) continue;
    const t = Math.max(0, Math.min(1, (y - y0) / (y1 - y0)));
    return [w0 + (w1 - w0) * t, d0 + (d1 - d0) * t];
  }
  return [0.4, 0.24];
}

/** A band around the torso that follows its shape, `out` proud of the cloth. */
const band = (f: Fabric, color: number, from: number, to: number, out: number, sections = TORSO): Fabric =>
  f.loft(color, [from, to].map(y => { const [w, d] = profile(y, sections); return [y, w + out, d + out]; }), 0.235);

type Flat = [x: number, y: number];
const clip = (shape: Flat[], y: number, keep: 1 | -1): Flat[] => shape.flatMap(([x0, y0], i) => {
  const [x1, y1] = shape[(i + 1) % shape.length]!, a = (y0 - y) * keep, b = (y1 - y) * keep, kept: Flat[] = a >= 0 ? [[x0, y0]] : [];
  if (a * b < 0) kept.push([x0 + (x1 - x0) * a / (a - b), y]);
  return kept;
});
/** A convex piece of cloth lying on the front of a loft, or on its back. It
 * bends where the body does, rather than standing off it like a board. */
function patch(f: Fabric, color: number, sections: Section[], shape: Flat[], out: number, face: 1 | -1 = 1): Fabric {
  const area = shape.reduce((sum, [x, y], i) => { const [x1, y1] = shape[(i + 1) % shape.length]!; return sum + x * y1 - x1 * y; }, 0);
  const outline = area * face > 0 ? shape : [...shape].reverse();
  for (let i = 1; i < sections.length; i++) {
    const lo = sections[i - 1]!, hi = sections[i]!, piece = clip(clip(outline, lo[0], 1), hi[0], -1);
    const at = ([x, y]: Flat): Point => {
      const t = (y - lo[0]) / (hi[0] - lo[0]);
      return [x, y, (lo[4] ?? 0) * (1 - t) + (hi[4] ?? 0) * t + face * ((lo[2] * (1 - t) + hi[2] * t) / 2 + out)];
    };
    for (let j = 2; j < piece.length; j++) f.panel(color, at(piece[0]!), at(piece[j - 1]!), at(piece[j]!));
  }
  return f;
}
const strip = (from: number, to: number, width: number): Flat[] => [[-width / 2, from], [width / 2, from], [width / 2, to], [-width / 2, to]];

const SUIT: Section[] = [[-0.108, 0.474, 0.358], [-0.05, 0.446, 0.328], [0.1, 0.366, 0.256], [0.26, 0.38, 0.256], [0.43, 0.452, 0.262], [0.542, 0.44, 0.226], [0.592, 0.28, 0.182]];
const BOMBER: Section[] = [[-0.034, 0.462, 0.334], [-0.004, 0.484, 0.35], ...grown(TORSO, 0.044, 0.046).slice(2)];
const PUFFER_COLLAR: Section[] = [[0.55, 0.27, 0.22], [0.578, 0.25, 0.214], [0.64, 0.23, 0.206], [0.655, 0.2, 0.18]];

// Seven-segment numerals, for shirts.
const SEGMENTS = [0b1110111, 0b0010010, 0b1011101, 0b1011011, 0b0111010, 0b1101011, 0b1101111, 0b1010010, 0b1111111, 0b1111011];
function numeral(f: Facets, color: number, n: number, x: number, y: number, z: number, h: number, mirror: number): void {
  const w = h * 0.52, t = h * 0.17, on = SEGMENTS[n]!;
  const bar = (bit: number, dx: number, dy: number, bw: number, bh: number) => { if (on >> bit & 1) f.box(color, x + mirror * dx, y + dy, z, bw, bh, 0.006); };
  bar(6, 0, h / 2, w + t, t); bar(5, -w / 2, h / 4, t, h / 2); bar(4, w / 2, h / 4, t, h / 2); bar(3, 0, 0, w + t, t);
  bar(2, -w / 2, -h / 4, t, h / 2); bar(1, w / 2, -h / 4, t, h / 2); bar(0, 0, -h / 2, w + t, t);
}

interface Top {
  sleeve: ArmStyle['sleeve'];
  cloth: number;
  shade?: number;
  cuff?: number;
  plate?: PlateFinish;
  /** Its outside, for anything worn over it. */
  shape?: Section[];
  make?: Make;
}
/** Around a chest plate, its pouches and the pack behind it. */
const PLATED: Section[] = [[-0.02, 0.36, 0.26], [0.14, 0.4, 0.44], [0.3, 0.46, 0.474], [0.47, 0.476, 0.46], [0.54, 0.43, 0.38], [0.61, 0.35, 0.27], [0.66, 0.3, 0.22]];
const collar = (f: Fabric, color: number, w = 0.2, d = 0.17): Fabric => f.loft(color, [[0.578, w * 1.12, d * 1.1, 0, 0.004], [0.606, w, d, 0, 0.004]], 0.24);

const TOPS: Record<string, Top> = {
  tee: {
    sleeve: 'short', cloth: 0xe6e1d6,
    make(f) {
      band(f.loft(0xe6e1d6, TORSO, 0.23), 0xcfc9bc, -0.071, -0.05, 0.006);
      collar(f, 0xcfc9bc, 0.168, 0.146);
      // The studio mark, over the heart.
      f.box(GOLD, 0.092, 0.41, 0.1255, 0.04, 0.011, 0.005).box(GOLD, 0.103, 0.399, 0.1255, 0.011, 0.018, 0.005, 0, 0, 0, 0.2);
    },
  },
  hoodie: {
    sleeve: 'long', cloth: 0x323a45, cuff: 0x252b34, shape: grown(TORSO, 0.03, 0.034),
    make(f) {
      const main = 0x323a45, dark = 0x252b34, body = grown(TORSO, 0.03, 0.034);
      f.loft(main, body.slice(1), 0.24).loft(dark, [[-0.086, 0.446, 0.32], [-0.076, 0.456, 0.33], [-0.014, 0.462, 0.334]], 0.24)
        .loft(0x2b323c, [[0.02, 0.23, 0.02, 0, 0.136], [0.09, 0.22, 0.026, 0, 0.138], [0.15, 0.15, 0.02, 0, 0.134]], 0.2)
        // Hood, resting on the shoulders.
        .loft(main, [[0.47, 0.2, 0.07, 0, -0.138], [0.53, 0.3, 0.13, 0, -0.125], [0.6, 0.31, 0.16, 0, -0.092], [0.64, 0.25, 0.13, 0, -0.082], [0.652, 0.17, 0.07, 0, -0.082]], 0.26);
      for (const s of SIDES) f.tube(main, [s * 0.115, 0.612, -0.036], [s * 0.022, 0.525, 0.122], 0.036, 0.026, 7)
        .tube(GOLD, [s * 0.03, 0.525, 0.143], [s * 0.034, 0.405, 0.147], 0.0052, 0.0052, 5).tube(PALE, [s * 0.034, 0.405, 0.147], [s * 0.034, 0.383, 0.147], 0.0066, 0.0066, 5);
    },
  },
  jersey: {
    sleeve: 'short', cloth: 0x4c3a9c, shade: 0xf1ede2,
    make(f) {
      const main = 0x4c3a9c;
      band(f.loft(main, TORSO, 0.23), WHITE, -0.071, -0.048, 0.006);
      collar(f, WHITE, 0.172, 0.15);
      for (const s of SIDES) seam(f, WHITE, TORSO.slice(0, 6), s, 0.05);
      numeral(f, WHITE, 0, -0.045, 0.31, 0.1265, 0.1, 1); numeral(f, GOLD, 7, 0.045, 0.31, 0.1265, 0.1, 1);
      numeral(f, WHITE, 0, 0.068, 0.29, -0.1265, 0.18, -1); numeral(f, GOLD, 7, -0.068, 0.29, -0.1265, 0.18, -1);
    },
  },
  bomber: {
    sleeve: 'long', cloth: 0x5a6640, cuff: 0x2e3524, shape: BOMBER,
    make(f) {
      const main = 0x5a6640, rib = 0x2e3524;
      f.as(0.24).loft(main, BOMBER, 0.25)
        .as(CLOTH).loft(rib, [[-0.088, 0.45, 0.332], [-0.078, 0.46, 0.34], [-0.03, 0.464, 0.34]], 0.24)
        .loft(rib, [[0.572, 0.24, 0.19, 0, 0.002], [0.624, 0.19, 0.166, 0, 0.004], [0.63, 0.17, 0.146, 0, 0.004]], 0.24)
        .loft(0xd36a2c, [[0.6, 0.156, 0.134, 0, 0.014], [0.634, 0.158, 0.136, 0, 0.014]], 0.24)
        .as(METAL);
      patch(f, STEEL, BOMBER, strip(-0.03, 0.574, 0.01), 0.003).box(PALE, 0, 0.47, 0.146, 0.014, 0.024, 0.01, 0.003).as(0.24);
      for (const s of SIDES) f.box(rib, s * 0.116, 0.115, 0.138, 0.013, 0.12, 0.008, 0.002, 0, 0, s * 0.42)
        .box(shade(main, 0.84), s * 0.09, 0.4, 0.144, 0.09, 0.008, 0.005);
    },
  },
  flannel: {
    sleeve: 'long', cloth: 0xa5352c, shade: 0x2a1a1a, cuff: 0x7c2620, shape: grown(TORSO, 0.022, 0.026),
    make(f) {
      f.loft(WHITE, grown(TORSO, -0.004, -0.004), 0.23);
      const shirt = grown(TORSO, 0.022, 0.026);
      for (let i = 0; i < 14; i++) {
        const y = -0.085 + i * 0.047, [w0, d0] = profile(y, shirt), [w1, d1] = profile(y + 0.047, shirt);
        f.loft(i % 3 === 1 ? 0x2f1c1b : i % 3 ? 0xa5352c : 0x8b2a23, [[y, w0, d0], [y + 0.047, w1, d1]], 0.24);
        if (i > 12) continue;
        const z = profile(y + 0.024, shirt)[1] / 2 + 0.001;
        for (const x of [-0.088, 0.088]) for (const q of SIDES) f.box(0x2f1c1b, x, y + 0.0235, q * z, 0.018, 0.047, 0.003);
        f.box(0xd98a4e, 0.105, y + 0.0235, z, 0.004, 0.047, 0.0035);
      }
      // Worn open over a white tee.
      f.loft(WHITE, [[-0.076, 0.084, 0.024, 0, 0.152], [0.02, 0.084, 0.024, 0, 0.143], [0.14, 0.088, 0.022, 0, 0.128], [0.33, 0.094, 0.02, 0, 0.132], [0.45, 0.1, 0.02, 0, 0.132], [0.56, 0.1, 0.02, 0, 0.11]], 0.2);
      for (const s of SIDES) f.box(0x8b2a23, s * 0.062, 0.556, 0.108, 0.05, 0.09, 0.012, 0.004, -0.36, 0, s * 0.5);
    },
  },
  puffer: {
    sleeve: 'puffy', cloth: 0xd8662c, shade: 0xb9501f, cuff: 0x20262e, shape: grown(TORSO, 0.074, 0.086),
    make(f) {
      f.as(0.2);
      for (let i = 0; i < 7; i++) {
        const y = -0.08 + i * 0.092, [w, d] = profile(y + 0.045, TORSO), a = i % 2 ? 0xb9501f : 0xd8662c;
        f.loft(a, [[y, w + 0.02, d + 0.03], [y + 0.024, w + 0.072, d + 0.082], [y + 0.068, w + 0.072, d + 0.082], [y + 0.092, w + 0.02, d + 0.03]], 0.26);
      }
      f.loft(0xd8662c, PUFFER_COLLAR, 0.25).as(METAL);
      patch(f, 0x20262e, grown(TORSO, 0.072, 0.084), strip(-0.07, 0.562, 0.014), 0.003);
      patch(f, 0x20262e, PUFFER_COLLAR, strip(0.556, 0.65, 0.014), 0.003).box(PALE, 0, 0.625, 0.108, 0.012, 0.03, 0.012, 0.003)
        .as(CLOTH).box(0x20262e, 0.1, 0.4, 0.166, 0.05, 0.022, 0.006, 0.002);
    },
  },
  suit: {
    sleeve: 'long', cloth: 0x222a38, shade: 0x1a212d, cuff: 0xf1efe8, shape: SUIT,
    make(f) {
      const main = 0x222a38, dark = 0x161c27;
      f.as(0.12).loft(main, SUIT, 0.23).as(CLOTH);
      patch(f, 0xf4f2ec, SUIT, [[-0.058, 0.59], [0.058, 0.59], [0.004, 0.27], [-0.004, 0.27]], 0.002)
        .loft(0xf4f2ec, [[0.576, 0.2, 0.17, 0, 0.004], [0.618, 0.168, 0.15, 0, 0.006]], 0.24).as(LEATHER);
      patch(f, 0xc9931b, SUIT, [[-0.015, 0.56], [0.015, 0.56], [0.021, 0.345], [0, 0.318], [-0.021, 0.345]], 0.005);
      patch(f, GOLD, SUIT, [[-0.018, 0.59], [0.018, 0.59], [0.012, 0.548], [-0.012, 0.548]], 0.009).as(0.2);
      for (const s of SIDES) {
        // Collar and lapel, with the notch between them.
        patch(f, dark, SUIT, [[s * 0.05, 0.592], [s * 0.108, 0.506], [s * 0.076, 0.478], [s * 0.034, 0.478]], 0.007);
        patch(f, dark, SUIT, [[s * 0.034, 0.479], [s * 0.074, 0.479], [s * 0.092, 0.456], [s * 0.004, 0.262]], 0.008);
        patch(f, dark, SUIT, [[s * 0.042, 0.032], [s * 0.106, 0.04], [s * 0.106, 0.056], [s * 0.042, 0.048]], 0.003);
      }
      patch(f, WHITE, SUIT, [[0.082, 0.41], [0.12, 0.414], [0.12, 0.432], [0.082, 0.428]], 0.004);
      patch(f, dark, SUIT, strip(-0.106, 0.05, 0.006), 0.002, -1).as(METAL);
      for (const y of [0.215, 0.135]) f.tube(PALE, [0.012, y, 0.127], [0.012, y, 0.1325], 0.0085, 0.0085, 8);
    },
  },
  obsidian: { sleeve: 'plate', cloth: 0, plate: 'obsidian', shape: PLATED },
  carbon: { sleeve: 'plate', cloth: 0, plate: 'carbon', shape: PLATED },
  desert: { sleeve: 'plate', cloth: 0, plate: 'desert', shape: PLATED },
  arctic: { sleeve: 'plate', cloth: 0, plate: 'arctic', shape: PLATED },
  gilded: { sleeve: 'plate', cloth: 0, plate: 'gilded', shape: PLATED },
};

export function armStyle(outfit: Outfit): ArmStyle {
  const top = TOPS[outfit.top] ?? TOPS.tee!, skin = skinOf(outfit), glove = (outfit.gloves in GLOVES ? outfit.gloves : 'none') as Glove;
  if (top.plate) {
    const kit = plateKit(top.plate);
    return { sleeve: 'plate', cloth: kit.suit, shade: kit.suit, cuff: kit.suit, shell: kit.shell, trim: kit.trim, finish: top.plate === 'gilded' ? 0.95 : ARMOR, skin, glove };
  }
  return { sleeve: top.sleeve, cloth: top.cloth, shade: top.shade ?? shade(top.cloth, 0.85), cuff: top.cuff ?? shade(top.cloth, 0.8), shell: 0, trim: 0, finish: CLOTH, skin, glove };
}
const GLOVES = { fingerless: 1, tactical: 1, neon: 1, midas: 1 };
const plateKit = (finish: PlateFinish, body?: THREE.Material, emission?: THREE.Material): Kit =>
  kitFor(finish, 'helmet', finish === 'arctic' ? 0x5ad0ff : finish === 'desert' ? 0xffa03c : 0xefb50e, body!, emission!);

export function dressTorso(torso: THREE.Group, { outfit, body, emission }: Wearer): void {
  const top = TOPS[outfit.top] ?? TOPS.tee!, skin = skinOf(outfit);
  const f = new Fabric(SKIN).tube(skin, [0, 0.545, -0.006], [0, 0.668, 0.008], 0.061, 0.053, 8), glow = new Facets();
  if (top.plate) plates(torso, plateKit(top.plate, body, emission));
  else {
    const wide = top.sleeve === 'puffy' ? 0.09 : top.sleeve === 'long' ? 0.077 : 0.071;
    // Slope from the neck out to the sleeves, so no pose opens a gap at the shoulder.
    for (const s of SIDES) f.as(CLOTH).tube(top.cloth, [s * 0.066, 0.556, -0.004], [s * 0.236, 0.53, -0.002], wide * 0.96, wide, 8);
    top.make!(f.as(CLOTH), glow);
  }
  f.attach(torso, body);
  if (!glow.empty) glow.attach(torso, emission);
}

// --- Bottoms -------------------------------------------------------------

interface Bottoms {
  plate?: PlateFinish;
  cloth: number;
  /** Bare from here down, for shorts. */
  bare?: boolean;
  /** Gathered at the ankle, so a high shoe goes over it. */
  cuffed?: boolean;
  hips(f: Fabric): void;
  thigh(f: Fabric, s: number): void;
  /** `boot` means the leg goes down inside a tall boot. */
  shin(f: Fabric, s: number, boot: boolean): void;
}
const HIPS: Section[] = [[-0.13, 0.34, 0.214], [-0.06, 0.386, 0.246], [0.02, 0.37, 0.24], [0.066, 0.352, 0.23]];
const THIGH: Section[] = [[-0.436, 0.138, 0.152], [-0.3, 0.158, 0.176], [-0.14, 0.182, 0.198], [-0.03, 0.178, 0.188], [0.02, 0.156, 0.166]];
const SHIN: Section[] = [[-0.392, 0.124, 0.142, 0, 0.004], [-0.34, 0.13, 0.148], [-0.19, 0.141, 0.158, 0, -0.004], [-0.05, 0.14, 0.154], [0.034, 0.124, 0.14]];
const strap = (f: Fabric, color: number): Fabric => f.as(LEATHER).loft(color, [[0.028, 0.378, 0.248], [0.062, 0.372, 0.244]], 0.24)
  .as(METAL).box(PALE, 0, 0.045, 0.124, 0.042, 0.03, 0.008, 0.003).box(INK, 0, 0.045, 0.1275, 0.024, 0.015, 0.006).as(CLOTH);
const slim = (sections: Section[], k: number): Section[] => sections.map(([y, w, d, x = 0, z = 0]) => [y, w * k, d * k, x, z]);
const JOG: [thigh: Section[], shin: Section[]] = [slim(THIGH, 0.98), [[-0.352, 0.112, 0.122], [-0.32, 0.128, 0.14], [-0.19, 0.136, 0.15, 0, -0.004], [-0.05, 0.138, 0.152], [0.034, 0.122, 0.138]]];
const SLACK: [thigh: Section[], shin: Section[]] = [slim(THIGH, 0.96), [[-0.398, 0.122, 0.15, 0, 0.006], [-0.2, 0.128, 0.148], [-0.05, 0.132, 0.147], [0.034, 0.118, 0.135]]];
const tucked = (sections: Section[], boot: boolean): Section[] => !boot ? sections
  : sections.map(([y, w, d, x = 0, z = 0]) => y < -0.25 ? [y, Math.min(w, 0.1), Math.min(d, 0.112), x, z] : [y, w, d, x, z]);
/** Stitching or a stripe that lies on the cloth all the way down, however it
 * tapers. `s` is the side of the leg; 0 runs down the front. */
function seam(f: Fabric, color: number, sections: Section[], s: number, width: number): Fabric {
  const edge = ([y, w, d, x = 0, z = 0]: Section, e: number): Point =>
    s ? [x + s * (w / 2 + 0.002), y, z + s * e * width / 2] : [x - e * width / 2, y, z + d / 2 + 0.002];
  for (let i = 1; i < sections.length; i++) {
    const lo = sections[i - 1]!, hi = sections[i]!;
    f.panel(color, edge(lo, 1), edge(lo, -1), edge(hi, -1), edge(hi, 1));
  }
  return f;
}

const BOTTOMS: Record<string, Bottoms> = {
  trousers: {
    cloth: 0x2d3644,
    hips(f) { strap(f.loft(0x2d3644, HIPS, 0.24), 0x3a2a1d); },
    thigh(f, s) { seam(f.loft(0x2d3644, THIGH, 0.25), 0x1e2632, THIGH, s, 0.009); },
    shin(f, s, boot) {
      const leg = tucked(SHIN, boot);
      seam(f.loft(0x2d3644, leg, 0.25), 0x1e2632, leg, s, 0.009);
      if (!boot) f.loft(0x232b37, [[-0.4, 0.13, 0.15, 0, 0.004], [-0.372, 0.133, 0.152, 0, 0.004]], 0.25);
    },
  },
  joggers: {
    cloth: 0x4a525d, cuffed: true,
    hips(f) {
      f.loft(0x4a525d, HIPS, 0.24).loft(0x3b424c, [[0.026, 0.376, 0.246], [0.068, 0.37, 0.242]], 0.24);
      for (const s of SIDES) f.tube(WHITE, [s * 0.014, 0.04, 0.123], [s * 0.022, -0.036, 0.128], 0.0045, 0.0045, 5);
    },
    thigh(f, s) { seam(f.loft(0x4a525d, JOG[0], 0.26), WHITE, JOG[0], s, 0.027); },
    shin(f, s, boot) { const leg = tucked(JOG[1], boot); seam(f.loft(0x4a525d, leg, 0.26), WHITE, leg, s, 0.027).loft(0x3b424c, [[-0.396, 0.094, 0.102, 0, -0.002], [-0.346, 0.104, 0.112, 0, -0.002]], 0.26); },
  },
  shorts: {
    cloth: 0xb9a27c, bare: true,
    hips(f) { strap(f.loft(0xb9a27c, HIPS, 0.24), 0x4a3423); },
    thigh(f, s) {
      f.loft(0xb9a27c, [[-0.352, 0.19, 0.206], [-0.2, 0.19, 0.208], [-0.03, 0.184, 0.194], [0.02, 0.16, 0.172]], 0.25)
        .loft(0xa38e6b, [[-0.36, 0.194, 0.21], [-0.338, 0.194, 0.21]], 0.25).box(0xa38e6b, s * 0.096, -0.17, 0.02, 0.012, 0.09, 0.1, 0.004);
    },
    shin: () => {},
  },
  cargos: {
    cloth: 0x6a6349,
    hips(f) { strap(f.loft(0x6a6349, HIPS, 0.24), 0x2c2a22); },
    thigh(f, s) {
      f.loft(0x6a6349, grown(THIGH, 0.008, 0.01), 0.25).box(0x5b553e, s * 0.103, -0.235, 0.006, 0.034, 0.13, 0.124, 0.01).box(0x757050, s * 0.107, -0.186, 0.006, 0.034, 0.038, 0.13, 0.008)
        .as(METAL).tube(PALE, [s * 0.123, -0.19, 0.006], [s * 0.127, -0.19, 0.006], 0.007, 0.007, 6);
    },
    shin(f, s, boot) {
      f.loft(0x6a6349, tucked([[-0.35, 0.128, 0.146], [-0.31, 0.146, 0.164], [-0.17, 0.148, 0.166], [-0.05, 0.144, 0.16], [0.034, 0.126, 0.142]], boot), 0.25)
        .loft(0x5b553e, tucked([[-0.392, 0.112, 0.128], [-0.346, 0.13, 0.148]], boot), 0.25).box(0x5b553e, s * 0.076, -0.16, 0, 0.022, 0.1, 0.09, 0.007);
    },
  },
  slacks: {
    cloth: 0x222a38,
    hips(f) { strap(f.loft(0x222a38, HIPS, 0.23), INK); },
    thigh(f) { seam(f.as(0.12).loft(0x222a38, SLACK[0], 0.23), 0x313c50, SLACK[0], 0, 0.006); },
    shin(f, _, boot) { const leg = tucked(SLACK[1], boot); seam(f.as(0.12).loft(0x222a38, leg, 0.23), 0x313c50, leg, 0, 0.006); },
  },
  greaves: { cloth: 0, plate: 'obsidian', hips: () => {}, thigh: () => {}, shin: () => {} },
  gildedlegs: { cloth: 0, plate: 'gilded', hips: () => {}, thigh: () => {}, shin: () => {} },
};

// --- Shoes ---------------------------------------------------------------
// The sole touches the ground at -0.104.

/** `tall` shoes and socks only stand up where no trouser leg comes down over them. */
type Shoe = (f: Fabric, glow: Facets, s: number, tall: boolean) => void;
function trainer(f: Fabric, main: number, sole: number, accent: number, finish: number, cap = shade(main, 0.86), tall = false): void {
  f.as(RUBBER).loft(sole, [[-0.104, 0.098, 0.268, 0, 0.048], [-0.095, 0.112, 0.286, 0, 0.05], [-0.068, 0.112, 0.282, 0, 0.05]], 0.22)
    .loft(shade(sole, 0.8), [[-0.105, 0.1, 0.272, 0, 0.048], [-0.098, 0.106, 0.279, 0, 0.049]], 0.22)
    .as(finish).loft(main, [[-0.07, 0.103, 0.268, 0, 0.047], [-0.04, 0.103, 0.236, 0, 0.034], [-0.008, 0.096, 0.17, 0, 0.012], [0.03, 0.1, 0.136, 0, -0.004], ...tall ? [[0.105, 0.11, 0.134, 0, -0.008] as Section] : []], 0.22)
    .loft(cap, [[-0.071, 0.1, 0.07, 0, 0.15], [-0.05, 0.094, 0.066, 0, 0.142], [-0.036, 0.074, 0.044, 0, 0.132]], 0.24)
    .box(accent, 0, 0.012 + (tall ? 0.05 : 0), 0.062 - (tall ? 0.01 : 0), 0.052, 0.06, 0.02, 0.006, -0.5);
  for (let i = 0; i < (tall ? 5 : 3); i++) f.as(CLOTH).box(WHITE, 0, -0.016 + i * 0.023, 0.1 - i * 0.018, 0.07, 0.008, 0.012, 0.002, 0.7);
  // Two slanted stripes, both on the flat of the shoe.
  f.as(finish);
  for (const s of SIDES) f.box(accent, s * 0.0515, -0.042, 0.052, 0.004, 0.014, 0.084, 0, -0.26).box(accent, s * 0.0505, -0.022, 0.02, 0.004, 0.012, 0.054, 0, -0.26);
}

const SHOES: Record<string, Shoe> = {
  sneakers: f => trainer(f, 0xf0ede5, 0xffffff, GOLD, 0.2),
  hightops: (f, _, __, tall) => trainer(f, 0xb7332e, 0xf0ede5, INK, 0.24, 0xf0ede5, tall),
  goldkicks: f => trainer(f, GOLD, 0xf4efe0, PALE, METAL),
  sliders(f, _, __, tall) {
    f.as(CLOTH).loft(0xf2efe8, [[-0.086, 0.088, 0.232, 0, 0.038], [-0.05, 0.09, 0.2, 0, 0.026], [-0.01, 0.084, 0.13, 0, 0.004], [0.04, 0.082, 0.104, 0, -0.004], ...tall ? [[0.15, 0.09, 0.106, 0, -0.004] as Section] : []], 0.25);
    if (tall) f.loft(0xc63a34, [[0.12, 0.0925, 0.108, 0, -0.004], [0.132, 0.093, 0.109, 0, -0.004]], 0.25);
    f.as(RUBBER).loft(INK, [[-0.104, 0.108, 0.282, 0, 0.044], [-0.074, 0.114, 0.29, 0, 0.044]], 0.23)
      .loft(0x20262e, [[-0.076, 0.116, 0.096, 0, 0.086], [-0.044, 0.104, 0.09, 0, 0.08], [-0.024, 0.08, 0.078, 0, 0.074]], 0.2).box(GOLD, 0, -0.026, 0.084, 0.044, 0.006, 0.05, 0.002, 0.3);
  },
  polished(f) {
    f.as(0.86).loft(0x15171c, [[-0.09, 0.09, 0.27, 0, 0.054], [-0.062, 0.096, 0.268, 0, 0.05], [-0.034, 0.09, 0.22, 0, 0.034], [0, 0.088, 0.142, 0, 0.004], [0.022, 0.092, 0.126, 0, -0.006]], 0.24)
      .as(LEATHER).loft(0x0c0d10, [[-0.104, 0.092, 0.27, 0, 0.056], [-0.088, 0.1, 0.286, 0, 0.056]], 0.24).box(0x0c0d10, 0, -0.092, -0.052, 0.09, 0.026, 0.07, 0.004)
      .box(0x262a31, 0, -0.018, 0.07, 0.056, 0.008, 0.05, 0.002, 0.42);
  },
  rockets(f, glow) {
    f.as(ARMOR).loft(0x39424d, [[-0.092, 0.118, 0.29, 0, 0.05], [-0.056, 0.13, 0.3, 0, 0.05], [-0.01, 0.122, 0.22, 0, 0.02], [0.05, 0.128, 0.162, 0, -0.004], [0.13, 0.14, 0.166, 0, -0.006]], 0.23)
      .loft(0x222830, [[-0.104, 0.122, 0.292, 0, 0.05], [-0.086, 0.132, 0.304, 0, 0.05]], 0.23).box(GOLD, 0, 0.022, 0.102, 0.094, 0.014, 0.05, 0.004, 0.86).box(0x222830, 0, 0.09, -0.003, 0.144, 0.02, 0.172, 0.005);
    for (const s of SIDES) {
      f.tube(0x556170, [s * 0.05, 0.07, -0.092], [s * 0.05, -0.062, -0.108], 0.03, 0.026, 10).tube(0x1b2027, [s * 0.05, -0.062, -0.108], [s * 0.05, -0.088, -0.112], 0.024, 0.033, 10);
      glow.tube(0x4cc9ff, [s * 0.05, -0.086, -0.1118], [s * 0.05, -0.092, -0.1125], 0.024, 0.018, 10).box(0x4cc9ff, s * 0.068, 0.02, 0.02, 0.004, 0.012, 0.09);
    }
  },
};

export function dressLegs(hips: THREE.Group, { outfit, body, emission }: Wearer): [left: Leg, right: Leg] {
  const wear = BOTTOMS[outfit.bottoms] ?? BOTTOMS.trousers!, skin = skinOf(outfit);
  const kit = wear.plate && plateKit(wear.plate, body, emission);
  const plated = !!TOPS[outfit.top]?.plate;
  if (kit) belt(hips, kit, plated ? 1 : 1.13);
  else {
    // Only body armour stops high enough to show a belt. Everything else hangs over it.
    const f = new Fabric(CLOTH);
    if (plated) wear.hips(f);
    else f.loft(wear.cloth, [HIPS[0]!, HIPS[1]!, [-0.024, 0.35, 0.22]], 0.24);
    f.attach(hips, body);
  }
  return SIDES.map(q => {
    const s = -q, limb = legJoints(hips, s);
    if (kit) greave(limb, s, kit);
    else {
      const thigh = new Fabric(CLOTH), shin = new Fabric(CLOTH);
      wear.thigh(thigh, s);
      wear.shin(shin, s, outfit.shoes === 'combat' || outfit.shoes === 'rockets');
      if (wear.bare) {
        thigh.as(SKIN).loft(skin, [[-0.442, 0.108, 0.116], [-0.36, 0.13, 0.138], [-0.3, 0.14, 0.15]], 0.26);
        shin.as(SKIN).loft(skin, [[-0.4, 0.07, 0.08], [-0.28, 0.092, 0.106, 0, -0.01], [-0.14, 0.108, 0.124, 0, -0.016], [-0.04, 0.104, 0.116], [0.034, 0.098, 0.108]], 0.26)
          .as(CLOTH).loft(WHITE, [[-0.4, 0.079, 0.09], [-0.3, 0.095, 0.108, 0, -0.008]], 0.26);
      }
      thigh.attach(limb.hip, body);
      shin.attach(limb.knee, body);
    }
    const make = SHOES[outfit.shoes];
    if (!make) combatBoot(limb, plateKit('obsidian', body, emission));
    else {
      const f = new Fabric(CLOTH), glow = new Facets();
      make(f, glow, s, !!(kit || wear.bare || wear.cuffed));
      f.attach(limb.ankle, body);
      if (!glow.empty) glow.attach(limb.ankle, emission);
    }
    return limb;
  }) as [Leg, Leg];
}

// --- Back ----------------------------------------------------------------

/** Over both shoulders, down the chest and back under the arms, on whatever is worn beneath. */
function straps(f: Fabric, color: number, body: Section[], clip = 0): void {
  const top = body.at(-1)![0] - 0.008;
  for (const s of SIDES) ribbon(f, color, body,
    ([[2.45, top - 0.12], [2.05, top - 0.04], [1.57, top], [1.05, top - 0.03], [0.8, top - 0.1], [0.76, 0.36], [0.98, 0.25], [1.57, 0.17], [2.4, 0.13]] as [number, number][]).map(([t, y]) => [t * s, y]), 0.044);
  if (clip && body !== PLATED) ribbon(f, clip, body, [[-0.76, 0.4], [0.76, 0.4]], 0.016, 0.004).as(METAL).box(PALE, 0, 0.4, surface(body, 0, 0.4, 0.008, 0.23)[2], 0.03, 0.022, 0.01, 0.003);
}

const BACKS: Record<string, (f: Fabric, glow: Facets, z: number, body: Section[], torso: THREE.Group, w: Wearer) => THREE.Group | void> = {
  backpack(f, _, z, body) {
    const main = 0x3f5a63, dark = 0x2e434a;
    f.as(0.1).loft(main, [[0.06, 0.24, 0.12, 0, z - 0.06], [0.1, 0.27, 0.15, 0, z - 0.07], [0.36, 0.27, 0.15, 0, z - 0.07], [0.48, 0.22, 0.12, 0, z - 0.06], [0.51, 0.13, 0.07, 0, z - 0.05]], 0.22)
      .loft(dark, [[0.09, 0.2, 0.05, 0, z - 0.155], [0.11, 0.21, 0.066, 0, z - 0.158], [0.23, 0.21, 0.066, 0, z - 0.158], [0.26, 0.18, 0.05, 0, z - 0.15]], 0.22)
      .box(0xe0ddd2, 0, 0.235, z - 0.193, 0.18, 0.007, 0.006).box(GOLD, 0.07, 0.226, z - 0.197, 0.01, 0.026, 0.006, 0.002)
      .loft(0xb7793a, [[0.5, 0.25, 0.11, 0, z - 0.066], [0.52, 0.3, 0.13, 0, z - 0.066], [0.56, 0.3, 0.13, 0, z - 0.066], [0.58, 0.25, 0.11, 0, z - 0.066]], 0.27)
      .box(dark, -0.08, 0.54, z - 0.066, 0.018, 0.09, 0.14, 0.004).box(dark, 0.08, 0.54, z - 0.066, 0.018, 0.09, 0.14, 0.004);
    straps(f, dark, body, 0x22343a);
  },
  blades(f, glow, z, body) {
    for (const s of SIDES) {
      const depth = z - 0.03 - (s > 0 ? 0.034 : 0);
      f.as(LEATHER).tube(0x1c222a, [-s * 0.215, 0.02, depth], [s * 0.148, 0.575, depth], 0.021, 0.023, 6).tube(GOLD, [s * 0.136, 0.556, depth], [s * 0.15, 0.578, depth], 0.042, 0.042, 8)
        .tube(0x7c2430, [s * 0.15, 0.578, depth], [s * 0.232, 0.704, depth], 0.0165, 0.0165, 8).tube(GOLD, [s * 0.232, 0.704, depth], [s * 0.242, 0.72, depth], 0.02, 0.018, 8)
        .tube(GOLD, [-s * 0.215, 0.02, depth], [-s * 0.224, 0.006, depth], 0.024, 0.018, 6);
      for (let i = 0; i < 3; i++) f.tube(GOLD, [s * (-0.1 + i * 0.09), 0.196 + i * 0.1376, depth], [s * (-0.094 + i * 0.09), 0.205 + i * 0.1376, depth], 0.026, 0.026, 6);
      glow.tube(0xffd35a, [s * 0.15, 0.578, depth], [s * 0.1515, 0.5803, depth], 0.024, 0.024, 8);
    }
    straps(f.as(LEATHER), 0x1c222a, body);
  },
  jetpack(f, glow, z, body) {
    f.as(ARMOR).box(0x2a323c, 0, 0.32, z - 0.05, 0.12, 0.34, 0.09, 0.02).box(GOLD, 0, 0.43, z - 0.1, 0.07, 0.05, 0.014, 0.005).box(0x1b2027, 0, 0.27, z - 0.1, 0.06, 0.13, 0.012, 0.004);
    for (const s of SIDES) {
      const x = s * 0.106, c = z - 0.084;
      f.tube(0xd7dde2, [x, 0.17, c], [x, 0.48, c], 0.072, 0.072, 12).tube(0xc63a34, [x, 0.48, c], [x, 0.555, c], 0.072, 0.018, 12).tube(0x4c5866, [x, 0.17, c], [x, 0.135, c], 0.072, 0.048, 12)
        .tube(0x1b2027, [x, 0.137, c], [x, 0.074, c], 0.04, 0.066, 12).tube(0x4c5866, [x, 0.3, c], [x, 0.322, c], 0.0755, 0.0755, 12).tube(GOLD, [x, 0.424, c], [x, 0.436, c], 0.0755, 0.0755, 12);
      f.panel(0xc63a34, [x + s * 0.06, 0.16, c], [x + s * 0.06, 0.3, c], [x + s * 0.13, 0.12, c]).panel(0xc63a34, [x + s * 0.06, 0.3, c], [x + s * 0.06, 0.16, c], [x + s * 0.13, 0.12, c]);
      glow.tube(0x4cc9ff, [x, 0.08, c], [x, 0.076, c], 0.052, 0.052, 12).tube(0xe8fbff, [x, 0.076, c], [x, 0.073, c], 0.028, 0.028, 10);
    }
    glow.box(0xff4d3d, 0, 0.35, z - 0.107, 0.014, 0.014, 0.006);
    straps(f, 0x2a323c, body, 0x1b2027);
  },
  loot(f, _, z, body) {
    const sack = 0x8d6a42;
    f.as(CLOTH).loft(sack, [[0.03, 0.2, 0.14, 0.02, z - 0.08], [0.09, 0.31, 0.21, 0.02, z - 0.115], [0.22, 0.34, 0.23, 0.02, z - 0.12], [0.34, 0.27, 0.19, 0.03, z - 0.105], [0.42, 0.13, 0.11, 0.04, z - 0.085]], 0.26)
      .loft(shade(sack, 1.12), [[0.44, 0.11, 0.1, 0.045, z - 0.085], [0.5, 0.2, 0.16, 0.055, z - 0.09]], 0.27).tube(0xd9c79b, [0.036, 0.415, z - 0.085], [0.042, 0.443, z - 0.085], 0.071, 0.068, 10)
      .box(0x6f5232, -0.06, 0.16, z - 0.232, 0.09, 0.075, 0.01, 0.003, 0, 0, 0.12);
    numeral(f, WHITE, 7, 0.07, 0.24, z - 0.238, 0.075, -1);
    f.as(METAL);
    for (const [x, y, dz, r] of [[0.02, 0.515, -0.05, 0.3], [0.085, 0.522, -0.11, -0.4], [0.05, 0.528, -0.075, 0.1], [0.1, 0.508, -0.06, 0.6]] as const) f.tube(GOLD, [x - 0.004, y - 0.004, z + dz], [x + 0.004 + r * 0.004, y + 0.006, z + dz], 0.028, 0.028, 10);
    const top = body.at(-1)![0] - 0.008;
    ribbon(f.as(LEATHER), 0x7d5f3c, body, [[2.5, top - 0.09], [1.57, top], [0.95, top - 0.06], [0.45, 0.43], [-0.1, 0.35], [-0.75, 0.25], [-1.57, 0.16], [-2.4, 0.12]], 0.03);
  },
  cape(_, __, z, body, torso, w) {
    const cloak = joint(torso, 'cloak', 0, body.at(-1)![0] - 0.028, z + 0.03), red = 0x9c2230, f = new Fabric(CLOTH);
    const COLS = 6, ROWS = 6, LENGTH = 0.92;
    const p = (c: number, r: number): [number, number, number] => {
      const u = c / COLS * 2 - 1, v = r / ROWS, half = 0.185 + v * 0.105;
      return [u * half, -v * LENGTH, -0.028 - v * 0.05 + (1 - u * u) * -0.026 + Math.sin(c * 2.2) * 0.012 * v];
    };
    for (let r = 0; r < ROWS; r++) for (let c = 0; c < COLS; c++) {
      const a = p(c, r), b = p(c + 1, r), d = p(c + 1, r + 1), e = p(c, r + 1);
      const outer = r === ROWS - 1 ? GOLD : c % 2 ? red : shade(red, 0.88);
      f.panel(outer, b, a, e, d).panel(shade(red, 0.55), a, b, d, e);
    }
    for (const s of SIDES) f.as(METAL).tube(GOLD, [s * 0.15, 0.012, 0.02], [s * 0.15, 0.03, 0.06], 0.03, 0.026, 8);
    f.attach(cloak, w.body);
    return cloak;
  },
  wings(f, glow, z, body) {
    f.as(ARMOR).box(0x222933, 0, 0.36, z - 0.03, 0.1, 0.22, 0.05, 0.016);
    for (const s of SIDES) {
      f.tube(0x39434f, [s * 0.03, 0.42, z - 0.04], [s * 0.2, 0.56, z - 0.1], 0.02, 0.014, 6).tube(0x39434f, [s * 0.2, 0.56, z - 0.1], [s * 0.4, 0.66, z - 0.13], 0.014, 0.008, 6);
      for (let i = 0; i < 7; i++) {
        const t = i / 6, x = 0.09 + t * 0.32, y = 0.47 + t * 0.19, reach = 0.4 - t * 0.17, lean = 0.1 + t * 0.55, c = i % 2 ? 0x37e6ff : 0x8f7bff, q = z - 0.06 - t * 0.075;
        const tip: [number, number, number] = [s * (x + Math.sin(lean) * reach), y - Math.cos(lean) * reach, q - 0.02], w = 0.026;
        const a: [number, number, number] = [s * (x - w), y, q], b: [number, number, number] = [s * (x + w), y + 0.012, q];
        glow.panel(c, a, b, tip).panel(c, b, a, tip);
      }
    }
    straps(f.as(LEATHER), 0x222933, body);
  },
};

/** Returns the joint of anything that should swing as its owner runs. */
export function dressBack(torso: THREE.Group, w: Wearer): THREE.Group | undefined {
  const make = BACKS[w.outfit.back];
  if (!make) return undefined;
  const top = TOPS[w.outfit.top], bulk = top?.plate ? 0.1 : top?.sleeve === 'puffy' ? 0.045 : top?.sleeve === 'long' ? 0.022 : 0;
  const f = new Fabric(CLOTH), glow = new Facets();
  const cloak = make(f, glow, -0.118 - bulk * 1.2, top?.shape ?? TORSO, torso, w);
  if (!f.empty) f.attach(torso, w.body);
  if (!glow.empty) glow.attach(torso, w.emission);
  return cloak ?? undefined;
}

export function dressArms(torso: THREE.Group, w: Wearer): [left: Arm, right: Arm] {
  const style = armStyle(w.outfit);
  return [dressArm(torso, -1, style, w.body, w.emission), dressArm(torso, 1, style, w.body, w.emission)];
}

/** Every id this file can draw, so a test can hold it to the catalogue. */
export const DRAWN = {
  hair: Object.keys(HAIR), hat: Object.keys(HATS), face: Object.keys(FACES), top: Object.keys(TOPS), bottoms: Object.keys(BOTTOMS),
  shoes: [...Object.keys(SHOES), 'combat'], back: Object.keys(BACKS), gloves: Object.keys(GLOVES),
};
