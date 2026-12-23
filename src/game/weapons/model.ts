import * as THREE from 'three';
import { Facets, joint, SIDES } from '../engine/geometry.ts';
import type { Firearm, WeaponId } from '../types.ts';
import { Machining } from './finish.ts';

const INK = 0x0c1118, BLACK = 0x171d26, RUBBER = 0x232b32, GRAY = 0x424e59;
const STEEL = 0x9aaab7, EDGE = 0xcad8dc, GOLD = 0xe4ad5d, EMERALD = 0xefb50e;
const LIVERY: Record<Firearm, [number, number, number]> = {
  pistol: [0x627587, 0xe2b470, 0xefb50e],
  g18: [0x354658, 0x6dc9e8, 0x76edff],
  deagle: [0xcec4ab, 0xf4ad45, 0xff9040],
  smg: [0xede8d9, 0xd9ab38, 0xffd65c],
  mpx: [0x5b706a, 0xc4a15a, 0xefb50e],
  rifle: [0x65707e, 0xb75d32, 0xff7548],
  m4: [0x9ba6b7, 0xdae7ee, 0x43ccff],
  vulcan: [0x868052, 0xe6ac36, 0xffc340],
  rail: [0xb3ced5, 0xc4922a, EMERALD],
};

function muzzle(root: THREE.Group, m: Machining, id: Firearm, z: number, y: number): void {
  const flash = joint(root, 'flash', 0, y, z);
  const energy = id === 'rail';
  const spark = new Facets().tube(energy ? 0xffe08a : 0xfffcca, [0, 0, 0], [0, 0, -0.17], 0.03, 0.002);
  for (let i = 0; i < 7; i++) {
    const a = Math.PI * 2 * i / 7;
    const size = i % 2 === 1 ? 0.077 : 0.042;
    spark.tube(energy ? EMERALD : 0xff9c25, [0, 0, 0],
      [Math.cos(a) * size, Math.sin(a) * size, -0.068], 0.019, 0.0008, 4);
  }
  spark.attach(flash, m.emit);
  flash.visible = false;
  if (id === 'mpx' || id === 'm4') flash.scale.setScalar(0.26);
  else if (id === 'pistol' || id === 'g18') flash.scale.setScalar(0.64);
}

function optic(root: THREE.Group, m: Machining, y: number, z: number, led: number, small: boolean): void {
  const w = small ? 0.021 : 0.031;
  const base = y - w - 0.006;
  joint(root, 'aim', 0, y, z);
  m.black.box(INK, 0, base, z, w * 2.53, 0.017, 0.06, 0.003);
  m.metal.box(GRAY, 0, base + 0.007, z, w * 2.42, 0.009, 0.033, 0.002);
  for (const s of SIDES) {
    m.black.box(BLACK, s * (w + 0.0025), y - 0.003, z, 0.006, w * 1.52, 0.019, 0.0015)
      .tube(BLACK, [s * (w + 0.0025), y + w * 0.62, z], [s * w * 0.71, y + w * 0.93, z], 0.0046, 0.004, 6);
    m.glow.box(led, s * w * 0.83, base + 0.005, z + 0.031, 0.006, 0.002, 0.003);
  }
  m.black.box(BLACK, 0, y + w * 0.93, z, w * 1.55, 0.005, 0.014, 0.001);
  // All supports are outside the optical axis. Only a fine reticle lies on it.
  m.glow.tube(led, [0, y, z - 0.0004], [0, y, z + 0.0004], small ? 0.00093 : 0.0013, small ? 0.00093 : 0.0013, 12);
  if (!small && m.detail) {
    for (const s of SIDES) {
      m.glow.box(led, s * 0.011, y, z, 0.005, 0.0009, 0.001);
      m.black.tube(RUBBER, [s * w, y - 0.013, z], [s * (w + 0.007), y - 0.013, z], 0.008);
    }
  }
}

function gripAssembly(root: THREE.Group, m: Machining, z: number, accent: number): void {
  joint(root, 'grip', 0, -0.058, z);
  m.black.box(BLACK, 0, -0.055, z, 0.045, 0.139, 0.063, 0.006, -0.18)
    .box(INK, 0, -0.118, z + 0.01, 0.048, 0.016, 0.071, 0.003, -0.11)
    .box(BLACK, 0, -0.039, z - 0.055, 0.027, 0.01, 0.075, 0.002)
    .box(BLACK, 0, -0.019, z - 0.086, 0.026, 0.05, 0.009, 0.002, 0.12);
  m.metal.box(accent, 0, -0.017, z - 0.048, 0.01, 0.031, 0.008, 0.002, -0.34);
  m.carbon.box(0x4c5660, 0, -0.066, z + 0.009, 0.049, 0.083, 0.058, 0.004, -0.18);
  if (m.detail) {
    for (let i = 0; i < 4; i++) {
      m.black.box(INK, 0, -0.092 + i * 0.016, z + 0.013 - 0.003 * i, 0.051, 0.003, 0.054);
    }
  }
}

function sidearm(id: 'pistol' | 'g18' | 'deagle', root: THREE.Group, m: Machining): void {
  const [finish, accent, led] = LIVERY[id];
  const heavy = id === 'deagle', auto = id === 'g18';
  const end = heavy ? -0.231 : auto ? -0.183 : -0.158;
  const w = heavy ? 0.057 : 0.047;
  const y = heavy ? 0.032 : 0.028;
  const top = heavy ? 0.059 : 0.052;
  const slide = new Facets();
  gripAssembly(root, m, 0.022, accent);
  joint(root, 'support', -0.021, -0.077, 0.029);
  const barrel = auto ? end - 0.051 : heavy ? end - 0.032 : end - 0.016;
  m.black.box(RUBBER, 0, 0.001, (end + 0.058) * 0.5, w * 0.94, 0.034, 0.058 - end, 0.005)
    .box(INK, 0, 0.012, (end + 0.066) / 2, w, 0.006, 0.066 - end)
    .box(BLACK, 0, -0.012, 0.016, w * 0.98, 0.035, 0.078, 0.005, 0.13);
  slide.box(finish, 0, (top + 0.014) / 2, (end + 0.065) / 2, w, top - 0.014, 0.065 - end, 0.0055)
    .box(GRAY, 0, top - 0.001, (end + 0.061) / 2, w * 0.71, 0.004, 0.061 - end, 0.001)
    .box(BLACK, 0, y + 0.004, 0.066, w * 0.74, 0.026, 0.006, 0.002)
    .box(STEEL, 0, y + 0.005, 0.07, w * 0.47, 0.004, 0.003)
    .box(INK, 0, top + 0.002, -0.043, 0.026, 0.004, 0.058, 0.001)
    .box(STEEL, 0.004, top + 0.004, -0.041, 0.018, 0.004, 0.043, 0.001);
  for (const s of SIDES) {
    slide.box(accent, s * w * 0.503, 0.022, -0.083, 0.002, 0.004, 0.072);
    m.metal.tube(STEEL, [0, 0.002, -0.021], [s * w * 0.51, 0.002, -0.021], 0.004)
      .box(GRAY, s * w * 0.49, 0.004, 0.013, 0.007, 0.01, 0.031, 0.002);
    if (!m.detail) continue;
    for (let i = 0; i < 7; i++) {
      slide.box(INK, s * w * 0.499, top - 0.016, 0.051 - i * 0.007, 0.002, 0.021, 0.003, 0, 0.28);
      if (auto || heavy) slide.box(BLACK, s * w * 0.499, top - 0.016, end + 0.014 + i * 0.009, 0.003, 0.014, 0.005, 0, -0.2);
    }
    for (let i = 0; i < 3; i++) {
      slide.box(i === 0 ? accent : EDGE, s * w * 0.504, 0.037, -0.023 - i * 0.008, 0.002, 0.01, 0.004, 0, -0.32);
    }
    m.glow.box(led, s * 0.013, top + 0.002, 0.055, 0.004, 0.005, 0.004);
  }
  m.attachMetal(root, slide, 'slide');
  m.metal.tube(STEEL, [0, y, end + 0.041], [0, y, barrel], heavy ? 0.017 : 0.011, heavy ? 0.017 : 0.011, 12)
    .tube(INK, [0, y, barrel], [0, y, barrel - 0.002], heavy ? 0.012 : 0.008, heavy ? 0.012 : 0.008, 12);
  if (auto) {
    m.black.box(GRAY, 0, 0.02, end - 0.024, 0.05, 0.055, 0.045, 0.005);
    for (let i = 0; i < 3; i++) m.black.box(INK, 0, 0.036, end - 0.01 - i * 0.011, 0.051, 0.012, 0.006);
    m.glow.box(led, 0, -0.138, 0.059, 0.013, 0.01, 0.003);
  }
  if (heavy) m.black.box(BLACK, 0, -0.021, -0.138, 0.048, 0.029, 0.107, 0.004);
  const mag = new Facets().box(RUBBER, 0, 0, 0, 0.034, auto ? 0.155 : 0.103, 0.047, 0.004)
    .box(INK, 0, auto ? -0.079 : -0.056, 0, 0.048, 0.018, 0.063, 0.003)
    .box(accent, 0, auto ? -0.075 : -0.055, 0.033, 0.028, 0.004, 0.003);
  m.attachMetal(root, mag, 'mag').position.set(0, auto ? -0.095 : -0.078, 0.03);
  optic(root, m, top + 0.032, 0.02, led, true);
  muzzle(root, m, id, barrel - 0.006, y);
}

function rail(m: Machining, rear: number, front: number, top: number): void {
  m.black.box(INK, 0, top, (front + rear) / 2, 0.039, 0.01, rear - front);
  if (!m.detail) return;
  for (let z = rear - 0.006; z > front; z -= 0.016) m.metal.box(GRAY, 0, top + 0.007, z, 0.043, 0.008, 0.01, 0.0015);
}

type LongGun = Exclude<Firearm, 'pistol' | 'g18' | 'deagle'>;

function magazine(id: LongGun, root: THREE.Group, m: Machining, accent: number): void {
  const mag = new Facets();
  if (id === 'vulcan') {
    mag.tube(RUBBER, [-0.099, 0, 0], [0.099, 0, 0], 0.098, 0.098, 16)
      .box(BLACK, 0, 0.081, 0, 0.093, 0.074, 0.095, 0.007);
    for (const s of SIDES) {
      mag.tube(GRAY, [s * 0.094, 0, 0], [s * 0.105, 0, 0], 0.1, 0.094, 16)
        .tube(INK, [s * 0.105, 0, 0], [s * 0.111, 0, 0], 0.073, 0.07, 12)
        .tube(accent, [s * 0.111, 0, 0], [s * 0.117, 0, 0], 0.039, 0.033);
      for (let i = 0; i < 8; i++) {
        const a = i * Math.PI / 4;
        mag.box(BLACK, s * 0.108, Math.cos(a) * 0.058, Math.sin(a) * 0.058, 0.013, 0.034, 0.012, 0, a);
      }
    }
    m.attachMetal(root, mag, 'mag').position.set(0, -0.141, -0.092);
    return;
  }
  const long = id === 'rifle' || id === 'smg' || id === 'mpx';
  const h = long ? 0.202 : 0.145;
  const bend = id === 'rifle' ? -0.057 : id === 'smg' ? 0.032 : -0.012;
  const z = id === 'smg' ? -0.061 : -0.089;
  const depth = id === 'smg' || id === 'mpx' ? 0.051 : 0.079;
  mag.loft(id === 'rail' ? 0x155849 : GRAY, [
    [-h / 2, 0.049, depth, 0, bend], [-h * 0.22, 0.049, depth, 0, bend * 0.35],
    [0, 0.049, depth, 0, bend * 0.12], [h / 2, 0.047, depth],
  ], 0.13).box(INK, 0, -h / 2, bend, 0.056, 0.021, depth + 0.009, 0.004)
    .box(accent, 0, -h * 0.41, bend * 0.81, 0.053, 0.008, depth + 0.004);
  if (m.detail) for (const s of SIDES) for (let i = -1; i <= 1; i++) {
    mag.tube(RUBBER, [s * 0.025, 0.055, i * depth * 0.24], [s * 0.025, -h * 0.23, bend * 0.34 + i * depth * 0.24], 0.0032);
    mag.tube(RUBBER, [s * 0.025, -h * 0.23, bend * 0.34 + i * depth * 0.24], [s * 0.025, -h * 0.4, bend * 0.79 + i * depth * 0.24], 0.0032);
  }
  m.attachMetal(root, mag, 'mag').position.set(0, -0.053 - h * 0.35, z);
}

function barrel(id: LongGun, root: THREE.Group, m: Machining, front: number, length: number): void {
  const y = 0.02, tip = -length;
  const suppressed = id === 'mpx' || id === 'm4';
  m.metal.tube(GRAY, [0, y, front + 0.01], [0, y, tip], 0.016, 0.014, 12)
    .tube(STEEL, [0, y, front - 0.006], [0, y, front - 0.032], 0.021, 0.019);
  if (suppressed) {
    m.black.tube(RUBBER, [0, y, tip + 0.195], [0, y, tip], 0.032, 0.032, 16);
    for (let i = 0; i < 7; i++) m.metal.tube(i ? BLACK : STEEL, [0, y, tip + 0.189 - i * 0.029],
      [0, y, tip + 0.184 - i * 0.029], 0.033, 0.033, 16);
  } else if (id === 'rail') {
    m.glow.tube(EMERALD, [0, y, front + 0.02], [0, y, tip + 0.042], 0.031, 0.027, 16);
    for (let i = 0; i < 9; i++) {
      const z = front - 0.023 - i * 0.036;
      m.metal.tube(0x5a4314, [0, y, z], [0, y, z - 0.021], 0.051, 0.046, 12)
        .tube(EDGE, [0, y, z - 0.003], [0, y, z - 0.008], 0.053, 0.051, 12);
    }
    for (const s of SIDES) m.metal.box(GRAY, s * 0.034, y - 0.026, (tip + front) / 2, 0.025, 0.04, length + front, 0.006);
    m.black.tube(INK, [0, y, tip + 0.09], [0, y, tip], 0.054, 0.045, 8);
    m.glow.tube(EMERALD, [0, y, tip + 0.019], [0, y, tip + 0.007], 0.048);
  } else {
    const r = id === 'vulcan' ? 0.036 : 0.023;
    m.black.tube(BLACK, [0, y, tip + 0.087], [0, y, tip], r, r, 10);
    for (let i = 0; i < 3; i++) {
      const z = tip + 0.018 + i * 0.017;
      m.metal.box(INK, 0, y, z, r * 2.04, 0.018, 0.009);
    }
  }
  m.black.tube(INK, [0, y, tip + 0.01], [0, y, tip - 0.002], 0.012, 0.012, 12);
  muzzle(root, m, id, tip - 0.008, y);
}

function longGun(id: LongGun, root: THREE.Group, m: Machining): void {
  const [finish, accent, led] = LIVERY[id];
  const vector = id === 'smg', compact = vector || id === 'mpx', heavy = id === 'vulcan', plasma = id === 'rail';
  const front = vector ? -0.26 : compact ? -0.326 : plasma ? -0.468 : heavy ? -0.485 : -0.427;
  const length = vector ? 0.39 : compact ? 0.582 : heavy ? 0.794 : plasma ? 0.893 : id === 'm4' ? 0.753 : 0.667;
  const w = heavy ? 0.096 : plasma ? 0.085 : 0.073;
  const top = heavy || plasma ? 0.072 : 0.056;
  const back = compact ? 0.238 : 0.287;
  gripAssembly(root, m, 0.074, accent);
  joint(root, 'support', -0.011, -0.031, compact ? front + 0.061 : front + 0.119);
  // Lower, upper and an inset ejection port.
  m.black.box(RUBBER, 0, -0.015, -0.026, w, 0.066, 0.29, 0.008)
    .box(INK, 0, -0.036, -0.085, w * 0.94, 0.049, 0.109, 0.005)
    .box(INK, 0, 0.02, 0.125, w * 0.9, 0.069, 0.04, 0.005);
  m.metal.box(finish, 0, top / 2, -0.038, w + 0.008, top, 0.333, 0.009)
    .box(STEEL, 0, 0.001, -0.046, w + 0.006, 0.008, 0.253, 0.001)
    .box(GRAY, 0, 0.029, 0.111, w + 0.011, 0.052, 0.023, 0.005);
  const bolt = new Facets().box(STEEL, 0, 0.029, -0.032, w + 0.013, 0.016, 0.086, 0.003)
    .tube(INK, [0.028, 0.03, -0.014], [0.068, 0.03, -0.014], 0.009, 0.014);
  m.attachMetal(root, bolt, 'bolt');
  m.black.tube(INK, [0, 0, 0.106], [0, 0, back], 0.025)
    .box(BLACK, 0, -0.026, back, 0.071, 0.137, 0.03, 0.009, -0.095);
  if (compact) {
    for (const s of SIDES) m.metal.tube(GRAY, [0, 0.026 * s, 0.132], [0, 0.045 * s, back], 0.014);
  } else {
    m.carbon.loft(id === 'rifle' ? 0xad6746 : GRAY, [
      [-0.081, 0.051, 0.062, 0, back - 0.03], [-0.028, 0.066, 0.146, 0, back - 0.067],
      [0.015, 0.065, 0.167, 0, back - 0.077], [0.029, 0.047, 0.123, 0, back - 0.078],
    ], 0.127);
    m.metal.box(accent, 0, 0.025, back - 0.079, 0.056, 0.017, 0.117, 0.005);
  }
  m.carbon.box(id === 'rifle' ? 0xb7673d : 0x566472, 0, 0.009, (front - 0.167) / 2, w, 0.087, -front - 0.166, 0.012);
  if (vector) {
    m.metal.loft(finish, [[-0.143, 0.069, 0.098, 0, -0.027], [-0.09, 0.074, 0.119, 0, -0.044],
      [-0.005, 0.079, 0.2, 0, -0.102]], 0.117);
    m.black.box(INK, 0, -0.064, -0.192, 0.038, 0.129, 0.044, 0.006, 0.17);
  } else if (heavy) {
    m.metal.box(0x736f55, 0, 0.045, -0.222, 0.114, 0.076, 0.25, 0.014);
    for (let i = 0; i < 8; i++) {
      const x = -0.058 - Math.sin(i * 0.245) * 0.072, y = -0.041 + Math.cos(i * 0.245) * 0.069;
      m.metal.tube(GOLD, [x, y, -0.059], [x, y, -0.119], 0.009)
        .tube(0xbf6238, [x, y, -0.119], [x, y, -0.147], 0.008, 0.002);
    }
  } else if (plasma) {
    m.metal.box(finish, 0, 0.013, -0.334, 0.09, 0.107, 0.242, 0.013)
      .box(BLACK, 0, 0.011, front, 0.12, 0.127, 0.055, 0.013);
    for (const s of SIDES) m.glow.box(EMERALD, s * 0.046, 0.014, -0.32, 0.005, 0.012, 0.217);
  }
  for (const s of SIDES) {
    m.black.box(BLACK, s * (w / 2 + 0.004), 0.03, -0.034, 0.003, 0.029, 0.13)
      .box(INK, s * w * 0.493, 0.011, front + 0.027, 0.011, 0.086, 0.044, 0.005);
    m.metal.box(accent, s * (w / 2 + 0.004), top - 0.007, -0.069, 0.004, 0.006, 0.142);
    m.glow.box(led, s * (w / 2 + 0.005), 0.031, 0.077, 0.003, 0.006, 0.037);
    if (!m.detail) continue;
    for (let i = 0; i < 4; i++) {
      const z = 0.097 - i * 0.069;
      m.metal.tube(BLACK, [0, -0.01, z], [s * (w / 2 + 0.005), -0.01, z], 0.006, 0.007);
      m.metal.tube(STEEL, [s * (w / 2 + 0.003), -0.01, z], [s * (w / 2 + 0.006), -0.01, z], 0.003);
    }
    for (let z = front + 0.063; z < -0.193; z += 0.029) {
      m.black.box(INK, s * w * 0.51, 0.028, z, 0.012, 0.037, 0.014, 0.002, 0.28);
      m.metal.box(accent, s * w * 0.514, -0.012, z, 0.006, 0.008, 0.015);
    }
  }
  rail(m, 0.12, front + 0.012, top + 0.004);
  optic(root, m, top + 0.059, 0.007, led, false);
  magazine(id, root, m, accent);
  barrel(id, root, m, front, length);
}

function katana(root: THREE.Group, m: Machining): void {
  joint(root, 'grip', 0, 0, 0.074);
  joint(root, 'support', 0, 0, 0.173);
  m.metal.tube(GOLD, [0, 0, 0.005], [0, 0, -0.014], 0.064, 0.062, 8)
    .tube(STEEL, [0, 0, -0.013], [0, 0, -0.051], 0.031, 0.023, 8)
    .tube(GOLD, [0, 0, 0.22], [0, 0, 0.238], 0.027, 0.025);
  m.black.tube(BLACK, [0, 0, 0.003], [0, 0, 0.012], 0.058)
    .tube(INK, [0, 0, 0.012], [0, 0, 0.229], 0.02, 0.019, 12);
  for (let i = 0; i < 10; i++) {
    const z = 0.014 + i * 0.021;
    for (const s of SIDES) {
      m.carbon.tube(0x4e616b, [s * 0.017, 0, z], [0, s * 0.022, z + 0.012], 0.006)
        .tube(0x384c53, [0, s * 0.022, z + 0.012], [-s * 0.017, 0, z + 0.021], 0.006);
      m.carbon.tube(0x4e616b, [-s * 0.017, 0, z], [0, s * 0.022, z + 0.012], 0.006)
        .tube(0x384c53, [0, s * 0.022, z + 0.012], [s * 0.017, 0, z + 0.021], 0.006);
    }
  }
  // Continuous curved spine, bevel and cutting edge share section endpoints.
  const blade = new THREE.BufferGeometry(), points: number[] = [], colors: number[] = [], indices: number[] = [];
  const color = new THREE.Color();
  const steps = 28;
  let py = 0.019, pz = -0.038;
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const y = t * t * 0.118, z = -0.038 - t * 0.82;
    const w = (0.019 - t * 0.004) * Math.min(1, (1 - t) * 15);
    for (const s of SIDES) {
      points.push(s * 0.003, y - w, z, s * 0.006, y - w * 0.36, z, 0, y + w, z);
      for (const c of [0x697a87, 0xf1f9ff, 0xbbced7]) {
        color.setHex(c);
        colors.push(color.r, color.g, color.b);
      }
    }
    if (i > 0) {
      const base = (i - 1) * 6;
      for (const j of [0, 1, 3, 4]) {
        const a = base + j;
        if (j < 3) indices.push(a, a + 1, a + 7, a, a + 7, a + 6);
        else indices.push(a, a + 7, a + 1, a, a + 6, a + 7);
      }
      indices.push(base, base + 3, base + 9, base, base + 9, base + 6);
      m.glow.tube(EMERALD, [0, py, pz], [0, y + w, z], 0.0027, 0.0027, 5);
    }
    py = y + w; pz = z;
  }
  blade.setAttribute('position', new THREE.Float32BufferAttribute(points, 3));
  blade.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  blade.setIndex(indices);
  blade.computeVertexNormals();
  const uv = new THREE.BufferAttribute(new Float32Array(points.length / 3 * 2), 2);
  for (let i = 0; i < uv.count; i++) uv.setXY(i, points[i * 3 + 2]! * 5, points[i * 3 + 1]! * 5);
  blade.setAttribute('uv', uv);
  const mesh = new THREE.Mesh(blade, m.steel);
  mesh.name = 'blade';
  root.add(mesh);
}

export function buildModel(id: WeaponId, detail = true, skin?: string): THREE.Group {
  const root = new THREE.Group();
  root.name = id;
  const parts = new Machining(detail, skin);
  if (id === 'knife') katana(root, parts);
  else if (id === 'pistol' || id === 'g18' || id === 'deagle') sidearm(id, root, parts);
  else longGun(id, root, parts);
  parts.finish(root);
  return root;
}
