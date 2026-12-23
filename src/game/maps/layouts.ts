import { GRAVITY, MAP_WALL } from '../constants.ts';
import type { BrushKind, JumpPad, Waypoint } from '../types.ts';
import type { MapPlan, Piece, PowerKind, PowerSpot, Solid } from './map.ts';

export function points(...spots: [x: number, z: number, y?: number][]): Waypoint[] {
  return spots.map(([x, z, y = 0]) => ({ x, y, z }));
}

export function powers(...spots: [kind: PowerKind, x: number, z: number, y?: number][]): PowerSpot[] {
  return spots.map(([kind, x, z, y = 0]) => ({ kind, x, y, z }));
}

/** Work backwards from the landing: rise to the apex, then fall onto the target. */
export function pad(x: number, z: number, y: number, tx: number, tz: number, ty: number, apex: number, gravity = 1, r = 24): JumpPad {
  const g = GRAVITY * gravity, vy = Math.sqrt(2 * g * (apex - y));
  return { x, y, z, r, tx, ty, tz, vy, time: vy / g + Math.sqrt(2 * (apex - ty) / g) };
}

/** Collision, sound, artwork and navigation all consume these same boxes. */
export class Plan {
  readonly solids: Solid[] = [];

  add(piece: Piece, kind: BrushKind, x: number, z: number, w: number, d: number, h: number, y = 0, color = 0): Solid {
    const solid: Solid = {
      piece, kind, color, minx: x - w / 2, maxx: x + w / 2, minz: z - d / 2, maxz: z + d / 2, miny: y, maxy: y + h,
    };
    this.solids.push(solid);
    return solid;
  }

  /** The first tread starts at `from` and the flight climbs toward `sign`. */
  stairs(axis: 'x' | 'z', x: number, z: number, width: number, sign: number, rise: number, steps: number, run = 24, base = 0): void {
    for (let i = 0; i < steps; i++) {
      const along = sign * (i + 0.5) * run, h = (i + 1) * rise;
      if (axis === 'z') this.add('stairs', 'ramp', x, z + along, width, run, h, base);
      else this.add('stairs', 'ramp', x + along, z, run, width, h, base);
    }
  }

  clip(x: number, z: number, w: number, d: number, h = 600, y = 0): void {
    this.add('clip', 'wall', x, z, w, d, h, y).clip = true;
  }

  shell(half: number, height: number, sides = height, west = true): void {
    const wall = half - MAP_WALL / 2;
    this.add('floor', 'floor', 0, 0, half * 2, half * 2, 24, -24);
    for (const s of [-1, 1]) {
      this.add('perimeter', 'wall', 0, s * wall, half * 2, MAP_WALL, height);
      if (s > 0 || west) this.add('perimeter', 'wall', s * wall, 0, MAP_WALL, (half - MAP_WALL) * 2, sides);
    }
  }
}

const mirrored = (spots: Waypoint[]): Waypoint[] => spots.map(p => ({ x: p.x, y: p.y, z: -p.z }));
const turned = (spots: Waypoint[]): Waypoint[] => spots.map(p => ({ x: -p.x, y: p.y, z: -p.z }));

const TEAL = 0x2f7f86, ORANGE = 0xd0682f, RED = 0xa63c3a, NAVY = 0x33567f, MUSTARD = 0xd9a531, PEARL = 0xc4ced4;

/** 64 m square. Mirrored across z = 0, so both teams get the same ship, crane
 * and warehouse. Three height levels, each worth holding for a different power-up. */
export function harbour(): MapPlan {
  const p = new Plan(), half = 1280;
  p.shell(half, 170, 170, false);
  p.add('bulwark', 'metal', -1268, 0, MAP_WALL, 1280, 146, 0, NAVY);
  // The ship is moored along the west quay, with open water off both ends.
  p.add('hull', 'siteA', -1068, 0, 376, 1280, 110, 0, NAVY);
  p.add('bridgehouse', 'wall', -1156, 0, 200, 300, 230, 110, PEARL);
  // East shed, open to the yard through three doors and a door at each end.
  for (const [z, d] of [[-175, 170], [175, 170]] as const) p.add('shed', 'wall', 810, z, 20, d, 280);
  for (const z of [-350, 0, 350]) p.add('lintel', 'wall', 810, z, 20, 180, 120, 160);
  for (const [z, d] of [[-190, 260], [190, 260]] as const) p.add('shedroof', 'metal', 1030, z, 460, d, 18, 280);
  p.add('mezzanine', 'siteA', 1193, 0, 126, 560, 14, 106);
  // Gantry crane over the middle, with a perch only the pads reach.
  p.add('perch', 'siteA', 80, 0, 170, 160, 16, 216);
  for (const x of [-140, 300]) p.add('girder', 'metal', x, 0, 40, 300, 40, 470);

  for (const x of [-185, 415]) p.add('barrier', 'metal', x, 0, 26, 96, 42, 0, 0xe6e2d8);

  for (const s of [-1, 1]) {
    const box = (x: number, z: number, along: 'x' | 'z', color: number, y = 0): void => {
      p.add('container', 'metal', x, s * z, along === 'x' ? 242 : 98, along === 'x' ? 98 : 242, 104, y, color);
    };
    p.clip(-1268, s * 949, MAP_WALL, 618, 700);
    p.clip(-886, s * 949, 12, 618);
    p.clip(-1068, s * 646, 376, 12, 700);
    p.stairs('x', -680, s * 470, 124, -1, 11, 10, 20);
    box(-1160, 400, 'z', RED, 110);
    p.add('hatch', 'metal', -975, s * 262, 96, 150, 44, 110, TEAL);
    p.add('hatch', 'metal', -960, s * 560, 60, 60, 52, 110, MUSTARD);

    p.add('shed', 'wall', 810, s * 520, 20, 160, 280);
    p.add('shed', 'wall', 890, s * 590, 140, 20, 280);
    p.add('shed', 'wall', 1173, s * 590, 166, 20, 280);
    p.add('lintel', 'wall', 1025, s * 590, 130, 20, 120, 160);
    p.add('shedroof', 'metal', 1030, s * 510, 460, 180, 18, 280);
    p.stairs('z', 1193, s * 520, 110, -s, 12, 10);
    p.add('railing', 'metal', 1133, s * 170, 6, 220, 36, 120);
    p.add('post', 'metal', 1138, s * 262, 14, 14, 106);
    p.add('post', 'metal', 1138, s * 88, 14, 14, 106);
    p.add('rack', 'metal', 960, s * 205, 64, 220, 158, 0, ORANGE);
    p.add('crate', 'crate', 1070, s * 420, 58, 58, 52);

    for (const x of [-140, 300]) p.add('leg', 'metal', x, s * 130, 40, 40, 470, 0, MUSTARD);
    p.add('girder', 'metal', 80, s * 130, 480, 34, 42, 512);
    p.add('railing', 'metal', 80, s * 77, 60, 6, 34, 232);

    box(-330, 200, 'z', TEAL);
    box(-490, 385, 'x', ORANGE);
    box(-490, 385, 'x', NAVY, 104);
    box(-200, 540, 'x', RED);
    box(395, 350, 'z', NAVY);
    box(395, 350, 'z', MUSTARD, 104);
    box(560, 150, 'x', ORANGE);
    box(640, 470, 'z', TEAL);
    box(90, 700, 'x', RED);
    box(90, 700, 'x', PEARL, 104);
    box(-500, 730, 'z', MUSTARD);
    box(480, 820, 'x', NAVY);
    box(-300, 940, 'x', TEAL);
    box(-760, 830, 'z', ORANGE);
    p.add('office', 'wall', 1080, s * 900, 250, 190, 210, 0, 0xb9694a);
    p.add('truck', 'metal', 770, s * 800, 100, 260, 118, 0, RED);
    p.add('crate', 'crate', -70, s * 330, 56, 56, 52);
    p.add('crate', 'crate', 190, s * 470, 60, 54, 54);
    p.add('crate', 'crate', 248, s * 470, 48, 50, 48);
    p.add('crate', 'crate', -640, s * 170, 62, 60, 56);
    p.add('crate', 'crate', 700, s * 270, 54, 54, 50);
    p.add('barrier', 'metal', 250, s * 960, 150, 26, 42, 0, 0xe6e2d8);
  }
  const north = points([-600, -1130], [-420, -1070], [-120, -1130], [90, -1070], [330, -1140], [620, -1080], [880, -1140]);
  return {
    solids: p.solids, half, gravity: 1, crowd: 12,
    pads: [pad(-730, 0, 0, -965, 0, 110, 210), pad(80, -270, 0, 80, -28, 232, 330), pad(80, 270, 0, 80, 28, 232, 330)],
    emerald: north, crimson: mirrored(north),
    solo: points([-620, -1050], [620, -1050], [-620, 1050], [620, 1050], [-960, -420, 110], [-960, 420, 110], [1193, -200, 120],
      [1193, 200, 120], [-420, -520], [-420, 520], [240, -620], [240, 620], [-700, 300], [-700, -300], [900, -480], [900, 480]),
    powers: powers(['rail', 80, 0, 232], ['double', 975, 0], ['armor', -970, 0, 110], ['speed', -90, 0],
      ['health', 1193, 0, 120], ['health', 250, -350], ['health', 250, 350]),
  };
}

/** 21 m square, for two. A sunlit dais in the middle, a balcony on each side,
 * and pads that throw you over the wall and straight into the fight. */
export function vault(): MapPlan {
  const p = new Plan(), half = 420, roof = 270;
  p.shell(half, roof);
  for (const s of [-1, 1]) {
    p.add('ceiling', 'trim', 0, s * 285, 840, 270, 20, roof);
    p.add('ceiling', 'trim', s * 285, 0, 270, 300, 20, roof);
  }
  p.add('dais', 'siteA', 0, 0, 232, 232, 16);
  p.add('dais', 'siteA', 0, 0, 176, 176, 32);
  for (const s of [-1, 1]) {
    p.add('boxes', 'metal', 0, s * 200, 170, 30, 144);
    p.add('boxes', 'metal', s * 200, 0, 30, 170, 100);
    p.add('gold', 'metal', s * -56, s * 56, 46, 46, 44, 32);
    p.add('pillar', 'wall', s * 200, s * 200, 44, 44, roof);
    p.add('pillar', 'wall', s * 200, s * -200, 44, 44, roof);
    p.add('balcony', 'siteA', s * 341, 0, 110, 224, 14, 82);
    p.stairs('z', s * 341, 304, 110, -1, 12, 8);
    p.stairs('z', s * 341, -304, 110, 1, 12, 8);
    p.add('railing', 'metal', s * 289, 0, 6, 150, 34, 96);
    p.add('door', 'metal', 0, s * 372, 130, 46, 130);
    p.add('cash', 'crate', s * 170, s * -330, 62, 52, 46);
    p.add('cash', 'crate', s * -120, s * -318, 48, 60, 46);
  }
  const west = points([-345, -350], [-240, -352], [-348, 350]);
  return {
    solids: p.solids, half, gravity: 1, crowd: 4,
    pads: [pad(0, -314, 0, 0, -66, 32, 196, 1, 19), pad(0, 314, 0, 0, 66, 32, 196, 1, 19)],
    emerald: west, crimson: turned(west),
    solo: points([-345, -350], [345, 350], [-345, 350], [345, -350], [-240, 352], [240, -352], [-341, 0, 96], [341, 0, 96]),
    powers: powers(['armor', 0, 0, 32], ['health', -341, 0], ['health', 341, 0]),
  };
}

/** 45 m square at under half of Earth's gravity. Everything is a jump away. */
export function moon(): MapPlan {
  const p = new Plan(), half = 900, gravity = 0.45;
  p.shell(half, 150);
  p.add('reactor', 'siteA', 0, 0, 320, 320, 96);
  p.add('core', 'metal', 0, 0, 96, 96, 210, 96).deck = true;
  for (const s of [-1, 1]) {
    p.add('dome', 'siteA', s * -430, s * 400, 270, 270, 70);
    p.add('dome', 'siteA', s * -430, s * 400, 206, 206, 56, 70);
    p.add('dome', 'siteA', s * -430, s * 400, 120, 120, 26, 126);
    p.add('module', 'siteA', s * 430, s * 420, 340, 132, 104);
    p.add('module', 'siteA', s * 540, s * 292, 120, 124, 60);
    for (const q of [-1, 1]) p.add('tube', 'wall', s * -640 + q * 74, s * -80, 16, 380, 112);
    p.add('tuberoof', 'siteA', s * -640, s * -80, 164, 380, 14, 112);
    p.add('solar', 'metal', s * 190, s * 330, 170, 30, 76);
    p.add('solar', 'metal', s * -150, s * 640, 170, 30, 76);
    p.add('solar', 'metal', s * 730, s * 560, 30, 170, 76);
    p.add('boulder', 'wall', s * 70, s * 520, 96, 84, 70);
    p.add('boulder', 'wall', s * -700, s * 330, 120, 110, 92);
    p.add('boulder', 'wall', s * 330, s * 90, 78, 90, 60);
    p.add('boulder', 'wall', s * -300, s * 170, 70, 66, 48);
    p.add('boulder', 'wall', s * -690, s * 720, 130, 120, 110);
    p.add('rover', 'metal', s * 290, s * 660, 136, 78, 58);
    p.add('landing', 'siteA', s * 30, s * 770, 230, 170, 16);
  }
  const north = points([-40, -770, 16], [-100, -800, 16], [40, -800, 16], [-330, -790], [250, -800], [460, -760], [-520, -770]);
  return {
    solids: p.solids, half, gravity, crowd: 8,
    pads: [pad(-300, 0, 0, 0, 0, 306, 400, gravity, 30), pad(300, 0, 0, 0, 0, 306, 400, gravity, 30),
      pad(-180, 560, 0, -430, 400, 152, 300, gravity, 30), pad(180, -560, 0, 430, -400, 152, 300, gravity, 30)],
    emerald: north, crimson: turned(north),
    solo: points([-330, -790], [330, 790], [-620, -560], [620, 560], [-780, 80], [780, -80], [-430, 420, 152], [430, -420, 152],
      [430, 420, 104], [-430, -420, 104], [130, -130, 96], [-130, 130, 96], [-60, 330], [60, -330]),
    powers: powers(['rail', 0, 0, 306], ['double', -640, 80], ['speed', 640, -80], ['armor', -120, 120, 96], ['health', 120, -120, 96],
      ['health', 520, 640], ['health', -520, -640]),
  };
}
