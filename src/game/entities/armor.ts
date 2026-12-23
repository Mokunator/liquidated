import type * as THREE from 'three';
import { ARMOR, Fabric, Facets, SIDES, joint } from '../engine/geometry.ts';
import type { EnemyKind } from '../types.ts';

export type PlateFinish = keyof typeof finishes;
export type Headgear = 'helmet' | 'hood' | 'cyber';
const finishes = {
  obsidian: [0x202937, 0x394758, 0x566577, 0x202832, 0x8a99a3],
  carbon:   [0x2e353b, 0x505963, 0x707b85, 0x343a42, 0xa2a9a5],
  desert:   [0x524537, 0xac9066, 0xd5bb91, 0x786048, 0xe3cba5],
  arctic:   [0x495561, 0xb4c7d3, 0xe2ebee, 0x647684, 0xf9ffff],
  gilded:   [0x2a2118, 0xd99b1c, 0xf6cd57, 0x2f2720, 0xffeeb0],
} as const;
const jointBlack = 0x111821, webbing = 0x252c34, graphite = 0x17202a, brass = 0xc89c55;

export interface Kit {
  suit: number;
  shell: number;
  trim: number;
  pants: number;
  light: number;
  led: number;
  stripe: number;
  heavy: boolean;
  kind?: EnemyKind;
  headgear: Headgear;
  body: THREE.Material;
  emission: THREE.Material;
  /** Enemies use plain facets. Players' pieces also carry a finish. */
  make(): Facets;
}

export function kitFor(finish: PlateFinish, headgear: Headgear, led: number, body: THREE.Material, emission: THREE.Material, kind?: EnemyKind): Kit {
  const [suit, shell, trim, pants, light] = finishes[finish];
  const heavy = kind === 'warden' || kind === 'heavy';
  const stripe = kind === 'warden' ? 0xdca85c : kind === 'heavy' ? 0xe57b2b : kind === 'scout' ? 0xb72c41 :
    kind === 'sniper' ? 0x7784bb : 0xc7d3cf;
  return { suit, shell, trim, pants, light, led, stripe, heavy, kind, headgear, body, emission,
    make: () => kind ? new Facets() : new Fabric(finish === 'gilded' ? 0.95 : ARMOR) };
}

export function headJoint(torso: THREE.Group): THREE.Group {
  return joint(torso, 'mask', 0, 0.615, 0.014);
}

export function helmet(head: THREE.Group, kit: Kit): void {
  const { shell, trim, suit, stripe, light, led, kind, headgear } = kit;
  const hood = headgear === 'hood';
  const cyber = headgear === 'cyber';
  const shellMesh = kit.make()
    .loft(jointBlack, [[0, 0.149, 0.14], [0.075, 0.17, 0.156], [0.185, 0.222, 0.208], [0.247, 0.182, 0.181]])
    .loft(graphite, [
      [0.033, 0.105, 0.127, 0, 0.032], [0.081, 0.159, 0.172, 0, 0.031],
      [0.144, 0.218, 0.208, 0, 0.017], [0.211, 0.235, 0.208, 0, 0.017],
    ], 0.18)
    .loft(0x080f18, [[0.129, 0.18, 0.131, 0, 0.066], [0.181, 0.252, 0.148, 0, 0.062],
      [0.222, 0.224, 0.151, 0, 0.055]], 0.164)
    .plate(shell, 0.147, 0.036, [[-0.063, 0.101], [0, 0.136], [0.063, 0.101], [0.039, 0.05], [0, 0.037], [-0.039, 0.05]])
    .plate(jointBlack, 0.149, 0.009, [[-0.04, 0.099], [0, 0.121], [0.04, 0.099], [0.021, 0.058], [-0.021, 0.058]]);
  const glow = new Facets();
  for (const s of SIDES) {
    // Slit is recessed between a hard brow and angular cheek shields.
    glow.plate(led, 0.139, 0.01, [[0, 0.16], [s * 0.107, 0.184], [s * 0.103, 0.205], [0, 0.181]])
      .tube(led, [s * 0.1, 0.192, 0.137], [s * 0.123, 0.197, 0.079], 0.01, 0.006, 6)
      .tube(0xecfffa, [0, 0.174, 0.14], [s * 0.08, 0.19, 0.141], 0.0019);
    shellMesh.plate(cyber ? stripe : trim, 0.13, 0.023, [
      [s * 0.045, 0.114], [s * 0.109, 0.15], [s * 0.093, 0.09], [s * 0.053, 0.067],
    ]).tube(shell, [s * 0.034, 0.065, 0.117], [s * 0.092, 0.094, 0.066], 0.025, 0.032, 6)
      .tube(graphite, [s * 0.092, 0.16, -0.004], [s * 0.139, 0.16, -0.004], 0.061, 0.054)
      .tube(trim, [s * 0.137, 0.16, -0.004], [s * 0.147, 0.16, -0.004], 0.042, 0.04)
      .box(jointBlack, s * 0.147, 0.16, -0.004, 0.009, 0.059, 0.034);
    glow.box(led, s * 0.152, 0.164, 0, 0.004, 0.028, 0.009);
    if (hood) {
      shellMesh.loft(suit, [[-0.028, 0.085, 0.26, s * 0.123, -0.027], [0.119, 0.079, 0.27, s * 0.133, -0.006],
        [0.231, 0.086, 0.24, s * 0.12, 0.024], [0.29, 0.061, 0.225, s * 0.082, 0.011]]);
      shellMesh.tube(stripe, [s * 0.109, 0.051, 0.108], [s * 0.119, 0.245, 0.142], 0.009, 0.012);
    } else if (cyber) {
      shellMesh.tube(shell, [s * 0.114, 0.187, 0.03], [s * 0.14, 0.313, -0.093], 0.039, 0.008, 5)
        .tube(stripe, [s * 0.13, 0.201, 0.021], [s * 0.132, 0.275, -0.042], 0.009);
    } else {
      shellMesh.box(trim, s * 0.116, 0.246, -0.012, 0.035, 0.054, 0.138, 0.009, -0.1)
        .box(jointBlack, s * 0.134, 0.249, -0.012, 0.009, 0.018, 0.1);
    }
  }
  for (let i = 0; i < 3; i++) shellMesh.box(trim, 0, 0.07 + i * 0.013, 0.15, 0.039 + i * 0.008, 0.004, 0.004);
  if (hood) {
    shellMesh.loft(suit, [[0.199, 0.327, 0.333, 0, 0.011], [0.253, 0.307, 0.337, 0, 0.02],
      [0.318, 0.21, 0.257, 0, -0.003], [0.342, 0.076, 0.123, 0, -0.036]])
      .loft(stripe, [[0.209, 0.311, 0.308, 0, 0.032], [0.226, 0.305, 0.318, 0, 0.033]])
      .loft(suit, [[-0.03, 0.2, 0.05, 0, -0.15], [0.1, 0.238, 0.06, 0, -0.142], [0.24, 0.25, 0.07, 0, -0.112]]);
  } else {
    shellMesh.loft(shell, [
      [0.193, 0.242, 0.234, 0, -0.012], [0.222, 0.272, 0.282], [0.266, 0.249, 0.258, 0, -0.008],
      [0.303, 0.187, 0.176, 0, -0.01], [0.312, 0.098, 0.106, 0, -0.012],
    ], 0.25)
      .loft(trim, [[0.201, 0.267, 0.105, 0, 0.101], [0.225, 0.253, 0.119, 0, 0.093]], 0.17)
      .box(cyber ? stripe : graphite, 0, 0.26, 0.112, 0.071, 0.063, 0.039, 0.009, -0.37)
      .box(light, 0, 0.253, 0.136, 0.04, 0.01, 0.006);
    if (kind !== 'scout') {
      shellMesh.tube(graphite, [-0.133, 0.135, -0.035], [-0.129, 0.077, 0.144], 0.007, 0.004)
        .box(webbing, -0.119, 0.076, 0.14, 0.039, 0.021, 0.017, 0.005);
    }
  }
  shellMesh.attach(head, kit.body);
  glow.attach(head, kit.emission, 'visor');
}

/** Belt and hips. */
/** `fit` lets the webbing out, to go over something looser than body armour. */
export function belt(hips: THREE.Group, kit: Kit, fit = 1): void {
  const { suit, trim, pants } = kit;
  kit.make().loft(pants, [[-0.101, 0.354, 0.215], [-0.046, 0.409, 0.25], [fit > 1 ? 0.02 : 0.12, 0.366, 0.23]]).attach(hips, kit.body);
  const mesh = kit.make()
    .loft(graphite, [[0.032, 0.424, 0.286], [0.105, 0.422, 0.281]], 0.192)
    .box(trim, 0, 0.07, 0.149, 0.121, 0.066, 0.036, 0.01)
    .box(jointBlack, 0, 0.07, 0.17, 0.082, 0.033, 0.014)
    .box(brass, 0, 0.07, 0.181, 0.036, 0.014, 0.008);
  for (const s of SIDES) {
    mesh.box(suit, s * 0.147, 0.046, 0.125, 0.106, 0.104, 0.075, 0.013, 0, s * 0.45)
      .box(trim, s * 0.153, 0.071, 0.155, 0.098, 0.042, 0.025, 0.005, 0, s * 0.45);
  }
  mesh.attach(hips, kit.body).scale.set(fit, 1, fit);
}

export function plates(torso: THREE.Group, kit: Kit): void {
  const { suit, shell, trim, light, stripe, led, kind, heavy } = kit;
  const w = heavy ? 1.19 : kind === 'scout' ? 0.89 : 1;
  const body = kit.make()
    .loft(suit, [[-0.023, 0.3, 0.19], [0.154, 0.327, 0.227], [0.44, 0.429 * w, 0.235],
      [0.551, 0.508 * w, 0.203], [0.614, 0.295, 0.18]])
    .loft(shell, [[0.163, 0.348 * w, 0.243], [0.222, 0.409 * w, 0.287], [0.396, 0.447 * w, 0.31],
      [0.485, 0.468 * w, 0.293], [0.556, 0.357 * w, 0.252]], 0.19)
    .loft(graphite, [[0.522, 0.22, 0.174], [0.663, 0.166, 0.163]])
    .loft(kit.headgear === 'hood' ? stripe : trim, [[0.553, 0.274, 0.226], [0.603, 0.329, 0.259], [0.637, 0.284, 0.218]])
    .loft(jointBlack, [[0.564, 0.304, 0.247], [0.58, 0.327, 0.266]])
    .box(graphite, 0, 0.354, -0.151, 0.326 * w, 0.411, 0.132, 0.03)
    .box(trim, 0, 0.391, -0.218, 0.243 * w, 0.216, 0.047, 0.017)
    .box(stripe, 0, 0.434, -0.245, 0.204 * w, 0.019, 0.007)
    .box(webbing, 0, 0.198, -0.218, 0.288 * w, 0.093, 0.04, 0.016);
  const emit = new Facets();
  for (const s of SIDES) {
    const x = s * w;
    body.plate(heavy ? trim : shell, 0.173, 0.057, [
      [x * 0.018, 0.514], [x * 0.144, 0.546], [x * 0.205, 0.45],
      [x * 0.161, 0.352], [x * 0.018, 0.329],
    ]).tube(heavy ? stripe : light, [x * 0.041, 0.475, 0.176], [x * 0.168, 0.504, 0.172], 0.011, 0.018, 5)
      .box(graphite, x * 0.157, 0.555, 0.097, 0.063, 0.146, 0.077, 0.013, -0.62, 0, s * 0.16)
      .box(trim, x * 0.151, 0.526, 0.151, 0.064, 0.052, 0.028, 0.007)
      .box(webbing, x * 0.151, 0.523, 0.167, 0.045, 0.024, 0.009)
      .box(jointBlack, x * 0.17, 0.313, 0.113, 0.092, 0.062, 0.071, 0.009)
      .box(suit, x * 0.163, 0.241, 0.143, 0.093, 0.146, 0.071, 0.014, 0, s * 0.22)
      .box(trim, x * 0.165, 0.269, 0.176, 0.086, 0.048, 0.023, 0.006);
    if (heavy) {
      for (let j = 0; j < 3; j++) body.box(j === 1 ? stripe : shell, x * 0.198, 0.336 + j * 0.07, 0.099,
        0.093, 0.086, 0.155, 0.016, -0.22, 0, s * 0.13);
    }
    if (kind === 'warden') {
      const bx = s * 0.311;
      body.box(jointBlack, bx, 0.642, -0.089, 0.122, 0.268, 0.192, 0.028)
        .box(trim, bx, 0.773, -0.067, 0.199, 0.169, 0.358, 0.024)
        .tube(graphite, [bx, 0.78, 0.042], [bx, 0.78, 0.342], 0.084, 0.068)
        .tube(stripe, [bx, 0.78, 0.266], [bx, 0.78, 0.323], 0.086, 0.084)
        .tube(jointBlack, [bx, 0.78, 0.32], [bx, 0.78, 0.35], 0.07);
      emit.tube(led, [bx, 0.78, 0.343], [bx, 0.78, 0.355], 0.047, 0.039);
    }
  }
  for (let i = -1; i <= 1; i++) {
    const x = i * 0.078;
    body.box(jointBlack, x, 0.259, 0.169, 0.07, 0.14, 0.057, 0.006)
      .box(suit, x, 0.221, 0.184, 0.073, 0.124, 0.057, 0.005)
      .box(trim, x, 0.256, 0.214, 0.072, 0.047, 0.019, 0.005)
      .box(webbing, x, 0.248, 0.225, 0.027, 0.077, 0.01)
      .box(brass, x, 0.223, 0.231, 0.017, 0.013, 0.005);
  }
  if (kind === 'sniper') {
    body.loft(suit, [[-0.27, 0.59, 0.097, 0.04, -0.326], [0.22, 0.52, 0.134, 0.022, -0.241],
      [0.538, 0.6, 0.16, 0, -0.156], [0.64, 0.307, 0.17, 0, -0.086]])
      .box(stripe, 0.211, 0.525, 0.108, 0.193, 0.173, 0.12, 0.022, 0.12, 0.42, -0.35);
  }
  if (kind === 'scout') {
    body.tube(stripe, [-0.184, 0.51, -0.164], [-0.26, 0.817, -0.294], 0.042, 0.025)
      .tube(stripe, [0.184, 0.51, -0.164], [0.26, 0.817, -0.294], 0.042, 0.025);
  }
  // A concentric power cell on the upper plate aligns with the critical volume.
  const core = kind === 'warden' ? 0.108 : kind ? 0.082 : 0.053;
  body.tube(graphite, [0, 0.42, 0.144], [0, 0.42, 0.198], core * 1.2, core * 1.06, 6)
    .tube(trim, [0, 0.42, 0.196], [0, 0.42, 0.204], core * 1.02, core, 6)
    .tube(jointBlack, [0, 0.42, 0.202], [0, 0.42, 0.208], core * 0.92, core * 0.87, 6);
  emit.tube(led, [0, 0.42, 0.207], [0, 0.42, 0.211], core * 0.71, core * 0.68, 6)
    .tube(0xfffae6, [0, 0.42, 0.21], [0, 0.42, 0.213], core * 0.31, core * 0.23, 6)
    .box(led, 0, 0.364, -0.244, 0.101, 0.013, 0.006);
  body.attach(torso, kit.body);
  emit.attach(torso, kit.emission, 'core');
}

export interface Leg {
  hip: THREE.Group;
  knee: THREE.Group;
  ankle: THREE.Group;
}

export function legJoints(hips: THREE.Group, s: number): Leg {
  const hip = joint(hips, `hip${s}`, s * 0.112);
  const knee = joint(hip, `knee${s}`, 0, -0.414);
  return { hip, knee, ankle: joint(knee, `ankle${s}`, 0, -0.402) };
}

export function greave({ hip, knee }: Leg, s: number, kit: Kit): void {
  const { pants, suit, shell, trim, stripe, heavy } = kit;
  const thigh = kit.make()
    .loft(pants, [[-0.434, 0.122, 0.136], [-0.326, 0.164, 0.177], [-0.264, 0.153, 0.185],
      [-0.141, 0.197, 0.224], [-0.058, 0.202, 0.211], [0.016, 0.178, 0.193]])
    .tube(webbing, [0, -0.3, 0], [0, -0.264, 0], 0.095, 0.1, 10)
    .box(graphite, s * 0.088, -0.187, 0.008, 0.078, 0.186, 0.153, 0.015, -0.12, -s * 0.13)
    .box(suit, s * 0.113, -0.193, 0.015, 0.064, 0.146, 0.147, 0.013, -0.12)
    .box(trim, s * 0.136, -0.149, 0.012, 0.035, 0.057, 0.152, 0.01)
    .box(webbing, s * 0.061, -0.185, 0.091, 0.058, 0.201, 0.019, 0.004, 0.14, 0, -s * 0.1)
    .box(0x94826a, s * 0.061, -0.21, 0.104, 0.041, 0.014, 0.012);
  if (s < 0) thigh.box(jointBlack, -0.128, -0.111, 0.044, 0.038, 0.162, 0.056, 0.009, 0.31);
  thigh.attach(hip, kit.body);
  const shin = kit.make()
    .loft(suit, [[-0.424, 0.109, 0.114], [-0.3, 0.12, 0.135], [-0.162, 0.154, 0.164, 0, -0.015],
      [-0.082, 0.143, 0.155], [0.042, 0.139, 0.155]])
    .tube(jointBlack, [-0.086, 0, 0], [0.086, 0, 0], 0.071)
    .tube(graphite, [0, -0.097, 0], [0, -0.062, 0], 0.093, 0.086)
    .loft(shell, [[-0.314, 0.087, 0.048, 0, 0.057], [-0.219, 0.124, 0.052, 0, 0.069],
      [-0.105, heavy ? 0.182 : 0.142, 0.082, 0, 0.057]])
    .loft(trim, [[-0.28, 0.022, 0.018, 0, 0.084], [-0.133, 0.071, 0.023, 0, 0.087]])
    .loft(graphite, [[-0.102, 0.092, 0.109, 0, 0.059], [-0.01, 0.166, 0.124, 0, 0.051],
      [0.062, 0.139, 0.104, 0, 0.053]])
    .plate(s > 0 ? trim : shell, 0.125, 0.047, [[-0.056, 0.05], [0.056, 0.05], [0.076, 0.009],
      [0.042, -0.061], [-0.042, -0.061], [-0.076, 0.009]])
    .box(stripe, 0, 0.015, 0.127, 0.097, 0.013, 0.006)
    .tube(webbing, [0, -0.354, 0], [0, -0.294, 0], 0.078, 0.082, 10);
  shin.attach(knee, kit.body);
}

export function combatBoot({ ankle }: Leg, kit: Kit): void {
  const { shell, trim } = kit;
  const boot = kit.make()
    .loft(jointBlack, [[-0.104, 0.155, 0.283, 0, 0.062], [-0.079, 0.161, 0.3, 0, 0.062],
      [-0.057, 0.16, 0.29, 0, 0.063]], 0.175)
    .loft(graphite, [[-0.065, 0.156, 0.292, 0, 0.062], [-0.014, 0.159, 0.273, 0, 0.059],
      [0.013, 0.145, 0.219, 0, 0.032], [0.094, 0.138, 0.152]])
    .box(shell, 0, -0.026, 0.152, 0.148, 0.061, 0.101, 0.016, 0.14);
  for (let i = 0; i < 3; i++) boot.box(trim, 0, 0.018 + i * 0.022, 0.121 - i * 0.02, 0.105, 0.01, 0.026, 0, 0.65);
  boot.attach(ankle, kit.body);
}
