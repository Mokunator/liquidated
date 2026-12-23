import type { ArenaId } from './map.ts';

type Lit = [color: number, intensity: number];
export interface Air {
  fog: [color: number, near: number, far: number];
  sun: Lit;
  /** Where the sun stands, for a map 32 m across. Larger maps move it out. */
  from: [x: number, y: number, z: number];
  ambient: Lit;
  hemi: [sky: number, ground: number, intensity: number];
  fill: number;
  back: number;
  /** Higher under a steep sun, which only grazes the walls. */
  bias?: number;
}

const NOON: Air['from'] = [1010, 1040, -610];
export const AIR: Record<ArenaId, Air> = {
  mirage: { fog: [0xffe5cf, 770, 2900], sun: [0xffdda5, 3.56], from: NOON, ambient: [0xfff4de, 0.24], hemi: [0xa6caff, 0xe2b691, 1.39], fill: 0.55, back: 0.36 },
  apex: { fog: [0xc2d9f1, 580, 3080], sun: [0xffdda5, 3.56], from: NOON, ambient: [0xfff4de, 0.24], hemi: [0xa6caff, 0xe2b691, 1.39], fill: 0.55, back: 0.36 },
  harbour: { fog: [0xf3d9b8, 1150, 5200], sun: [0xffcf8f, 3.75], from: [1060, 760, -700], ambient: [0xffeed8, 0.26], hemi: [0xb3d0f2, 0xcfae90, 1.42], fill: 0.6, back: 0.4 },
  vault: { fog: [0x2a2017, 700, 2600], sun: [0xffe2b0, 4.6], from: [330, 1500, -240], ambient: [0xffe6c2, 0.62], hemi: [0xffedd0, 0xa67c48, 1.75], fill: 0.42, back: 0.34, bias: 1.7 },
  moon: { fog: [0x05070d, 2400, 6200], sun: [0xfff6e8, 4.3], from: [1120, 830, -520], ambient: [0xbcd2ff, 0.2], hemi: [0x9fbdf2, 0x6b6c74, 0.82], fill: 0.62, back: 0.3, bias: 0.9 },
};
