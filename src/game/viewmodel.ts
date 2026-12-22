import * as THREE from 'three';
import type { WeaponId } from './types.ts';
import { WEAPON_IDS } from './types.ts';

const PITCH_KICK = 2.5 * (Math.PI / 180);
const _sightWorld = new THREE.Vector3();

const GUNMETAL = 0x2a3036;
const STEEL = 0x9aa3ab;
const POLYMER = 0x2c2622;
const WOOD = 0x6b4a2c;
const DARK = 0x14181c;

function std(color: number, metalness: number, roughness: number): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({ color, metalness, roughness });
}

function box(
  w: number,
  h: number,
  d: number,
  color: number,
  x: number,
  y: number,
  z: number,
  metalness = 0.55,
  roughness = 0.42,
): THREE.Mesh {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), std(color, metalness, roughness));
  m.position.set(x, y, z);
  return m;
}

function cyl(
  r: number,
  h: number,
  color: number,
  x: number,
  y: number,
  z: number,
  metalness = 0.82,
  roughness = 0.28,
  r2 = r,
): THREE.Mesh {
  const m = new THREE.Mesh(new THREE.CylinderGeometry(r, r2, h, 12), std(color, metalness, roughness));
  m.rotation.x = Math.PI / 2;
  m.position.set(x, y, z);
  return m;
}

function rail(z0: number, z1: number, y: number): THREE.Group {
  const g = new THREE.Group();
  const len = Math.abs(z1 - z0);
  g.add(box(0.028, 0.008, len, DARK, 0, y, (z0 + z1) * 0.5, 0.7, 0.35));
  const steps = Math.max(3, Math.round(len / 0.028));
  for (let i = 0; i < steps; i++) {
    const z = z0 + ((z1 - z0) * i) / (steps - 1);
    g.add(box(0.034, 0.01, 0.01, 0x1a1e22, 0, y + 0.006, z, 0.65, 0.4));
  }
  return g;
}

function muzzleFlash(): THREE.Group {
  const g = new THREE.Group();
  g.name = 'flash';
  const matFlash = new THREE.MeshBasicMaterial({
    color: 0xffe08a,
    transparent: true,
    opacity: 0.95,
    depthWrite: false,
  });
  const a = new THREE.Mesh(new THREE.PlaneGeometry(0.1, 0.1), matFlash);
  const b = new THREE.Mesh(new THREE.PlaneGeometry(0.1, 0.1), matFlash);
  b.rotation.z = Math.PI / 2;
  g.add(a, b);
  g.visible = false;
  return g;
}

function ironSight(zRear: number, zFront: number, y: number): THREE.Group {
  const g = new THREE.Group();
  g.name = 'sight';
  const ring = new THREE.Mesh(
    new THREE.TorusGeometry(0.016, 0.0022, 8, 18),
    new THREE.MeshBasicMaterial({ color: 0x1a1e22, transparent: true, opacity: 0.82 }),
  );
  ring.name = 'aim';
  ring.position.set(0, y, zRear);
  g.add(ring);
  const glow = new THREE.Mesh(
    new THREE.RingGeometry(0.005, 0.0072, 14),
    new THREE.MeshBasicMaterial({ color: 0x7dffb0, transparent: true, opacity: 0.75, side: THREE.DoubleSide, depthWrite: false }),
  );
  glow.position.set(0, y, zRear + 0.002);
  g.add(glow);
  const post = box(0.003, 0.014, 0.003, 0x111315, 0, y - 0.003, zFront, 0.2, 0.6);
  post.name = 'post';
  g.add(post);
  return g;
}

function pistolSight(zRear: number, zFront: number, y: number): THREE.Group {
  const g = new THREE.Group();
  g.name = 'sight';
  const ring = new THREE.Mesh(
    new THREE.TorusGeometry(0.011, 0.00115, 8, 20),
    new THREE.MeshBasicMaterial({
      color: 0x2a3036,
      transparent: true,
      opacity: 0.42,
      depthWrite: false,
    }),
  );
  ring.name = 'aim';
  ring.position.set(0, y, zRear);
  g.add(ring);
  const dot = new THREE.Mesh(
    new THREE.CircleGeometry(0.0017, 10),
    new THREE.MeshBasicMaterial({
      color: 0xff3b3b,
      transparent: true,
      opacity: 0.95,
      side: THREE.DoubleSide,
      depthWrite: false,
    }),
  );
  dot.name = 'dot';
  dot.position.set(0, y, zRear + 0.001);
  g.add(dot);
  const post = box(0.0024, 0.01, 0.0024, 0x1a1e22, 0, y - 0.008, zFront, 0.2, 0.6);
  post.name = 'post';
  g.add(post);
  return g;
}

function buildRifle(): THREE.Group {
  const g = new THREE.Group();
  g.name = 'rifle';
  g.add(box(0.068, 0.074, 0.34, GUNMETAL, 0, 0.01, -0.04, 0.7, 0.36));
  g.add(box(0.058, 0.028, 0.22, 0x3a4248, 0, 0.05, -0.06, 0.62, 0.4));
  g.add(rail(-0.16, 0.04, 0.068));
  const bolt = box(0.016, 0.016, 0.07, STEEL, 0.04, 0.03, -0.02, 0.88, 0.22);
  bolt.name = 'bolt';
  g.add(bolt);
  g.add(box(0.056, 0.05, 0.22, WOOD, 0, -0.002, -0.33, 0.06, 0.7));
  g.add(box(0.06, 0.016, 0.2, 0x5a3c22, 0, 0.028, -0.33, 0.08, 0.66));
  g.add(cyl(0.012, 0.38, STEEL, 0, 0.024, -0.56));
  g.add(cyl(0.018, 0.05, 0x3a4046, 0, 0.024, -0.77, 0.75, 0.32));
  const mag = box(0.04, 0.16, 0.068, 0x3a3328, 0, -0.118, -0.01, 0.18, 0.62);
  mag.name = 'mag';
  mag.rotation.x = 0.18;
  g.add(mag);
  g.add(box(0.05, 0.056, 0.16, POLYMER, 0, -0.008, 0.18, 0.1, 0.7));
  g.add(box(0.04, 0.086, 0.042, POLYMER, 0, -0.064, 0.07, 0.08, 0.74));
  g.add(box(0.046, 0.018, 0.05, DARK, 0, -0.028, 0.02, 0.4, 0.5));
  g.add(ironSight(-0.16, -0.72, 0.086));
  const flash = muzzleFlash();
  flash.position.set(0, 0.024, -0.84);
  g.add(flash);
  return g;
}

function buildSmg(): THREE.Group {
  const g = new THREE.Group();
  g.name = 'smg';
  g.add(box(0.054, 0.056, 0.24, GUNMETAL, 0, 0.012, -0.03, 0.68, 0.38));
  g.add(box(0.046, 0.022, 0.14, 0x3c444c, 0, 0.044, -0.05, 0.6, 0.4));
  g.add(rail(-0.12, 0.02, 0.058));
  g.add(cyl(0.011, 0.18, STEEL, 0, 0.02, -0.3));
  g.add(cyl(0.016, 0.03, DARK, 0, 0.02, -0.4, 0.7, 0.35));
  const mag = box(0.032, 0.18, 0.052, 0x2a2e32, 0, -0.12, -0.01, 0.22, 0.58);
  mag.name = 'mag';
  g.add(mag);
  g.add(box(0.036, 0.07, 0.038, POLYMER, 0, -0.05, 0.06, 0.08, 0.74));
  g.add(box(0.03, 0.04, 0.08, POLYMER, 0, 0.0, 0.14, 0.1, 0.7));
  g.add(ironSight(-0.11, -0.38, 0.07));
  const flash = muzzleFlash();
  flash.position.set(0, 0.02, -0.44);
  flash.scale.setScalar(0.8);
  g.add(flash);
  return g;
}

function buildM4(): THREE.Group {
  const g = new THREE.Group();
  g.name = 'm4';
  g.add(box(0.064, 0.07, 0.32, 0x2c3338, 0, 0.01, -0.04, 0.66, 0.38));
  g.add(box(0.054, 0.026, 0.2, 0x3a4248, 0, 0.048, -0.06, 0.6, 0.4));
  g.add(rail(-0.18, 0.05, 0.066));
  const bolt = box(0.016, 0.016, 0.066, STEEL, 0.038, 0.028, -0.02, 0.88, 0.22);
  bolt.name = 'bolt';
  g.add(bolt);
  g.add(box(0.052, 0.048, 0.22, 0x2a3034, 0, -0.002, -0.32, 0.28, 0.55));
  g.add(cyl(0.012, 0.28, STEEL, 0, 0.024, -0.54));
  g.add(cyl(0.024, 0.2, 0x3a4248, 0, 0.024, -0.78, 0.55, 0.4));
  g.add(cyl(0.018, 0.03, DARK, 0, 0.024, -0.9, 0.6, 0.38));
  const mag = box(0.038, 0.14, 0.064, 0x2a2e28, 0, -0.108, -0.02, 0.2, 0.6);
  mag.name = 'mag';
  g.add(mag);
  g.add(box(0.048, 0.05, 0.15, POLYMER, 0, -0.006, 0.17, 0.1, 0.7));
  g.add(box(0.038, 0.08, 0.04, POLYMER, 0, -0.06, 0.07, 0.08, 0.74));
  g.add(ironSight(-0.16, -0.7, 0.084));
  const flash = muzzleFlash();
  flash.position.set(0, 0.024, -0.96);
  g.add(flash);
  return g;
}

function buildRail(): THREE.Group {
  const g = new THREE.Group();
  g.name = 'rail';
  g.add(box(0.062, 0.07, 0.42, 0x1a2228, 0, 0.012, -0.02, 0.72, 0.32));
  g.add(box(0.05, 0.03, 0.28, 0x243038, 0, 0.052, -0.04, 0.6, 0.38));
  g.add(rail(-0.18, 0.08, 0.07));
  const coil = cyl(0.028, 0.08, 0x00e676, 0, 0.03, -0.22, 0.2, 0.25);
  coil.name = 'coil';
  g.add(coil);
  g.add(cyl(0.014, 0.46, STEEL, 0, 0.026, -0.52));
  g.add(cyl(0.022, 0.06, 0x00e676, 0, 0.026, -0.78, 0.15, 0.2));
  const mag = box(0.036, 0.12, 0.06, 0x123028, 0, -0.1, 0.0, 0.2, 0.5);
  mag.name = 'mag';
  g.add(mag);
  g.add(box(0.046, 0.09, 0.05, POLYMER, 0, -0.07, 0.1, 0.08, 0.72));
  g.add(ironSight(-0.14, -0.74, 0.09));
  const flash = muzzleFlash();
  flash.position.set(0, 0.026, -0.86);
  g.add(flash);
  return g;
}

function buildPistol(): THREE.Group {
  const g = new THREE.Group();
  g.name = 'pistol';
  const slide = box(0.04, 0.032, 0.18, 0x3c444c, 0, 0.034, -0.046, 0.78, 0.3);
  slide.name = 'slide';
  g.add(slide);
  g.add(box(0.036, 0.008, 0.16, STEEL, 0, 0.052, -0.046, 0.85, 0.24));
  g.add(box(0.01, 0.012, 0.018, DARK, 0.016, 0.04, 0.03, 0.5, 0.45));
  g.add(cyl(0.009, 0.05, STEEL, 0, 0.028, -0.15));
  g.add(box(0.034, 0.022, 0.13, GUNMETAL, 0, 0.01, -0.028, 0.55, 0.45));
  const mag = box(0.028, 0.1, 0.046, 0x1c2024, 0, -0.064, 0.018, 0.25, 0.55);
  mag.name = 'mag';
  g.add(mag);
  g.add(box(0.032, 0.11, 0.05, POLYMER, 0, -0.068, 0.022, 0.08, 0.74));
  g.add(box(0.034, 0.014, 0.054, DARK, 0, -0.126, 0.022, 0.2, 0.6));
  g.add(pistolSight(0.02, -0.13, 0.068));
  const flash = muzzleFlash();
  flash.position.set(0, 0.028, -0.19);
  flash.scale.setScalar(0.7);
  g.add(flash);
  g.rotation.set(0.06, 0.1, 0.03);
  g.scale.setScalar(1.16);
  return g;
}

function buildDeagle(): THREE.Group {
  const g = new THREE.Group();
  g.name = 'deagle';
  const slide = box(0.05, 0.04, 0.22, 0x4a5258, 0, 0.04, -0.05, 0.8, 0.28);
  slide.name = 'slide';
  g.add(slide);
  g.add(box(0.046, 0.01, 0.2, STEEL, 0, 0.062, -0.05, 0.86, 0.22));
  g.add(cyl(0.014, 0.08, STEEL, 0, 0.032, -0.18, 0.84, 0.26));
  for (let i = 0; i < 4; i++) {
    g.add(box(0.052, 0.006, 0.012, DARK, 0, 0.05, -0.1 - i * 0.028, 0.5, 0.4));
  }
  g.add(box(0.042, 0.028, 0.16, GUNMETAL, 0, 0.012, -0.03, 0.55, 0.42));
  const mag = box(0.034, 0.12, 0.054, 0x1c2024, 0, -0.078, 0.02, 0.25, 0.55);
  mag.name = 'mag';
  g.add(mag);
  g.add(box(0.038, 0.13, 0.058, POLYMER, 0, -0.082, 0.024, 0.08, 0.72));
  g.add(pistolSight(0.03, -0.16, 0.078));
  const flash = muzzleFlash();
  flash.position.set(0, 0.032, -0.24);
  flash.scale.setScalar(0.85);
  g.add(flash);
  g.rotation.set(0.05, 0.08, 0.02);
  g.scale.setScalar(1.22);
  return g;
}

function buildNeedle(): THREE.Group {
  const g = new THREE.Group();
  g.name = 'needle';
  g.add(box(0.042, 0.046, 0.26, 0x163028, 0, 0.012, -0.02, 0.55, 0.34));
  g.add(box(0.034, 0.018, 0.16, 0x00e676, 0, 0.04, -0.04, 0.2, 0.3));
  g.add(cyl(0.007, 0.28, 0xb8ffd4, 0, 0.02, -0.34, 0.4, 0.22));
  g.add(cyl(0.012, 0.03, 0x00e676, 0, 0.02, -0.49, 0.15, 0.2));
  const mag = box(0.024, 0.2, 0.04, 0x0d1c18, 0, -0.13, -0.01, 0.2, 0.5);
  mag.name = 'mag';
  g.add(mag);
  g.add(box(0.03, 0.07, 0.034, POLYMER, 0, -0.05, 0.07, 0.08, 0.74));
  g.add(ironSight(-0.1, -0.46, 0.066));
  const flash = muzzleFlash();
  flash.position.set(0, 0.02, -0.52);
  flash.scale.setScalar(0.55);
  g.add(flash);
  return g;
}

function buildScatter(): THREE.Group {
  const g = new THREE.Group();
  g.name = 'scatter';
  g.add(box(0.07, 0.07, 0.28, 0x3a2418, 0, 0.01, -0.02, 0.45, 0.42));
  g.add(box(0.078, 0.03, 0.18, 0xff8a4a, 0, 0.05, -0.04, 0.25, 0.4));
  g.add(cyl(0.02, 0.34, STEEL, 0, 0.022, -0.38, 0.7, 0.3));
  g.add(cyl(0.026, 0.05, 0xff8a4a, 0, 0.022, -0.56, 0.3, 0.28));
  const mag = box(0.05, 0.08, 0.1, 0x2a1c14, 0, -0.08, 0.0, 0.2, 0.55);
  mag.name = 'mag';
  g.add(mag);
  g.add(box(0.05, 0.09, 0.16, WOOD, 0, -0.01, 0.18, 0.08, 0.68));
  g.add(box(0.04, 0.08, 0.04, POLYMER, 0, -0.06, 0.08, 0.08, 0.74));
  const bolt = box(0.02, 0.02, 0.08, STEEL, 0.04, 0.02, 0.0, 0.85, 0.22);
  bolt.name = 'bolt';
  g.add(bolt);
  const flash = muzzleFlash();
  flash.position.set(0, 0.022, -0.62);
  flash.scale.setScalar(1.25);
  g.add(flash);
  return g;
}

function buildBurst(): THREE.Group {
  const g = new THREE.Group();
  g.name = 'burst';
  g.add(box(0.06, 0.066, 0.32, 0x3a3420, 0, 0.01, -0.04, 0.6, 0.36));
  g.add(box(0.05, 0.024, 0.2, 0xe0b15a, 0, 0.048, -0.05, 0.35, 0.32));
  g.add(rail(-0.16, 0.04, 0.066));
  g.add(cyl(0.011, 0.3, STEEL, 0, 0.024, -0.52));
  g.add(cyl(0.018, 0.04, 0xe0b15a, 0, 0.024, -0.7, 0.3, 0.28));
  const mag = box(0.036, 0.15, 0.06, 0x2a2618, 0, -0.11, -0.01, 0.2, 0.55);
  mag.name = 'mag';
  g.add(mag);
  g.add(box(0.046, 0.05, 0.15, POLYMER, 0, -0.006, 0.17, 0.1, 0.7));
  g.add(box(0.038, 0.08, 0.04, POLYMER, 0, -0.06, 0.07, 0.08, 0.74));
  const bolt = box(0.016, 0.016, 0.06, STEEL, 0.036, 0.028, -0.02, 0.88, 0.22);
  bolt.name = 'bolt';
  g.add(bolt);
  g.add(ironSight(-0.14, -0.66, 0.082));
  const flash = muzzleFlash();
  flash.position.set(0, 0.024, -0.76);
  g.add(flash);
  return g;
}

function buildArc(): THREE.Group {
  const g = new THREE.Group();
  g.name = 'arc';
  g.add(box(0.058, 0.064, 0.34, 0x22182e, 0, 0.012, -0.03, 0.55, 0.34));
  g.add(box(0.046, 0.026, 0.22, 0x7a4dff, 0, 0.05, -0.04, 0.2, 0.28));
  const coil = cyl(0.03, 0.1, 0xb388ff, 0, 0.03, -0.2, 0.15, 0.22);
  coil.name = 'coil';
  g.add(coil);
  g.add(cyl(0.012, 0.36, 0xd7c4ff, 0, 0.024, -0.48, 0.35, 0.24));
  g.add(cyl(0.02, 0.05, 0x7a4dff, 0, 0.024, -0.68, 0.15, 0.2));
  const mag = box(0.034, 0.13, 0.056, 0x1a1224, 0, -0.1, 0.0, 0.2, 0.5);
  mag.name = 'mag';
  g.add(mag);
  g.add(box(0.04, 0.085, 0.042, POLYMER, 0, -0.064, 0.08, 0.08, 0.74));
  g.add(ironSight(-0.12, -0.64, 0.086));
  const flash = muzzleFlash();
  flash.position.set(0, 0.024, -0.74);
  g.add(flash);
  return g;
}

function buildSwan(): THREE.Group {
  const g = new THREE.Group();
  g.name = 'swan';
  g.add(box(0.07, 0.078, 0.4, 0x14080c, 0, 0.012, -0.02, 0.7, 0.3));
  g.add(box(0.056, 0.03, 0.26, 0xff3b4a, 0, 0.054, -0.04, 0.25, 0.3));
  g.add(cyl(0.016, 0.5, STEEL, 0, 0.026, -0.54));
  g.add(cyl(0.024, 0.07, 0xff3b4a, 0, 0.026, -0.82, 0.2, 0.22));
  const mag = box(0.04, 0.12, 0.07, 0x2a1014, 0, -0.1, 0.02, 0.2, 0.5);
  mag.name = 'mag';
  g.add(mag);
  g.add(box(0.048, 0.09, 0.05, POLYMER, 0, -0.07, 0.12, 0.08, 0.72));
  g.add(box(0.05, 0.05, 0.16, 0x1a0c10, 0, -0.004, 0.2, 0.2, 0.6));
  const bolt = box(0.018, 0.018, 0.08, STEEL, 0.04, 0.03, -0.02, 0.88, 0.22);
  bolt.name = 'bolt';
  g.add(bolt);
  g.add(ironSight(-0.14, -0.78, 0.092));
  const flash = muzzleFlash();
  flash.position.set(0, 0.026, -0.9);
  flash.scale.setScalar(1.2);
  g.add(flash);
  return g;
}

function buildKatana(): THREE.Group {
  const g = new THREE.Group();
  g.name = 'knife';
  const blade = new THREE.Group();
  blade.name = 'blade';
  for (let i = 0; i < 10; i++) {
    const t = i / 9;
    const w = 0.028 - t * 0.01;
    const h = 0.01 - t * 0.003;
    const y = 0.006 + t * 0.034;
    const z = -0.1 - i * 0.078;
    blade.add(box(w, h, 0.08, i > 7 ? 0xe8eef2 : 0xc5d0d8, 0, y, z, 0.92, 0.16));
  }
  const edge = new THREE.Mesh(
    new THREE.BoxGeometry(0.003, 0.004, 0.7),
    new THREE.MeshBasicMaterial({ color: 0xdff6ff }),
  );
  edge.position.set(0.012, 0.02, -0.44);
  edge.rotation.x = -0.045;
  blade.add(edge);
  g.add(blade);
  const tsuba = new THREE.Mesh(
    new THREE.CylinderGeometry(0.034, 0.034, 0.008, 16),
    std(0xc0c6cc, 0.88, 0.22),
  );
  tsuba.rotation.x = Math.PI / 2;
  tsuba.position.set(0, 0.002, 0.01);
  g.add(tsuba);
  g.add(box(0.022, 0.022, 0.16, 0x1a1412, 0, 0, 0.1, 0.12, 0.7));
  for (let i = 0; i < 5; i++) {
    const wrap = box(0.026, 0.008, 0.018, i % 2 === 0 ? 0x2a201c : 0x3a2c24, 0, 0.01, 0.04 + i * 0.028, 0.1, 0.68);
    wrap.rotation.z = 0.7;
    g.add(wrap);
  }
  g.add(box(0.02, 0.02, 0.02, 0xb08a3a, 0, 0, 0.19, 0.7, 0.3));
  g.rotation.set(-0.55, 0.72, 0.48);
  return g;
}

function buildArm(side: 'left' | 'right'): THREE.Group {
  const g = new THREE.Group();
  g.name = side === 'left' ? 'armL' : 'armR';
  const sign = side === 'left' ? -1 : 1;
  g.add(box(0.056, 0.04, 0.07, 0x2a3238, 0, 0.0, 0.0, 0.08, 0.72));
  g.add(box(0.048, 0.02, 0.038, 0x2a3238, 0, 0.024, -0.018, 0.08, 0.72));
  g.add(box(0.015, 0.036, 0.028, 0x2a3238, -sign * 0.028, 0.004, -0.002, 0.08, 0.72));
  if (side === 'right') {
    const forearm = box(0.044, 0.044, 0.16, 0x3a4550, 0.05, -0.08, 0.12, 0.06, 0.7);
    forearm.rotation.x = 0.85;
    forearm.rotation.z = -0.35;
    g.add(forearm);
  } else {
    const forearm = box(0.038, 0.038, 0.13, 0x3a4550, -0.02, -0.12, 0.1, 0.06, 0.7);
    forearm.rotation.x = 1.15;
    forearm.rotation.z = 0.35;
    g.add(forearm);
  }
  return g;
}

export class Viewmodel {
  readonly scene = new THREE.Scene();
  readonly camera: THREE.PerspectiveCamera;
  readonly root = new THREE.Group();
  private models: Record<WeaponId, THREE.Group>;
  private armL: THREE.Group;
  private armR: THREE.Group;
  private current: WeaponId = 'pistol';
  swayX = 0;
  swayY = 0;
  kick = 0;
  kickVel = 0;
  bolt = 0;
  boltHold = 0;
  reloadT = 0;
  slashT = 0;
  bob = 0;
  flinch = 0;
  ads = 0;
  flashT = 0;
  smokeT = 0;
  tracerT = 0;
  hideForScope = false;
  private barrelTracer: THREE.Line;

  constructor(aspect: number) {
    this.camera = new THREE.PerspectiveCamera(70, aspect, 0.01, 8);
    this.models = {
      smg: buildSmg(),
      rifle: buildRifle(),
      m4: buildM4(),
      pistol: buildPistol(),
      deagle: buildDeagle(),
      rail: buildRail(),
      g18: buildPistol(),
      mpx: buildSmg(),
      vulcan: buildM4(),
      needle: buildNeedle(),
      scatter: buildScatter(),
      burst: buildBurst(),
      arc: buildArc(),
      swan: buildSwan(),
      knife: buildKatana(),
    };
    this.armL = buildArm('left');
    this.armR = buildArm('right');
    this.root.name = 'viewmodelRoot';
    this.root.position.set(0.22, -0.2, -0.42);
    this.scene.add(this.root);
    this.scene.add(new THREE.AmbientLight(0xfff4e4, 0.72));
    this.scene.add(new THREE.HemisphereLight(0xfff1d6, 0x3a342c, 0.7));
    const key = new THREE.DirectionalLight(0xfff1d6, 1.55);
    key.position.set(0.4, 0.8, 0.3);
    this.scene.add(key);
    const rim = new THREE.DirectionalLight(0xffc48a, 0.55);
    rim.position.set(-0.5, 0.3, -0.4);
    this.scene.add(rim);
    for (const id of WEAPON_IDS) {
      this.models[id].visible = id === 'pistol';
      this.root.add(this.models[id]);
    }
    this.root.add(this.armL, this.armR);
    const tracerGeo = new THREE.BufferGeometry();
    tracerGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(6), 3));
    this.barrelTracer = new THREE.Line(
      tracerGeo,
      new THREE.LineBasicMaterial({ color: 0xfff1c2, transparent: true, opacity: 0.95, depthTest: false }),
    );
    this.barrelTracer.visible = false;
    this.barrelTracer.frustumCulled = false;
    this.poseArms('pistol');
  }

  setAspect(aspect: number): void {
    this.camera.aspect = aspect;
    this.camera.updateProjectionMatrix();
  }

  setWeapon(id: WeaponId): void {
    this.current = id;
    for (const k of WEAPON_IDS) this.models[k].visible = k === id;
    this.poseArms(id);
  }

  getMuzzleNdc(out: THREE.Vector3): void {
    this.scene.updateMatrixWorld(true);
    this.camera.updateMatrixWorld(true);
    const flash = this.models[this.current].getObjectByName('flash');
    if (flash) {
      const wasVisible = flash.visible;
      flash.visible = true;
      flash.getWorldPosition(out);
      flash.visible = wasVisible;
    } else out.set(0.12, -0.1, -1.1);
    out.project(this.camera);
  }

  kickFire(): void {
    this.kick = 1;
    this.kickVel = 8;
    this.bolt = 1;
    this.boltHold = 0.075;
    this.flashT = 0.04;
    this.smokeT = 0.55;
    this.tracerT = 0.08;
    if (this.current === 'knife') this.slashT = 1;
  }

  setReload(t: number): void {
    this.reloadT = t;
  }

  flinchHit(): void {
    this.flinch = 1;
  }

  update(
    dt: number,
    mouseDX: number,
    mouseDY: number,
    speed: number,
    onGround: boolean,
    alive: boolean,
    adsWanted: boolean,
  ): void {
    if (!alive || this.hideForScope) {
      this.root.visible = false;
      this.barrelTracer.visible = false;
      return;
    }
    this.root.visible = true;
    this.ads += ((adsWanted && this.current !== 'knife' ? 1 : 0) - this.ads) * Math.min(1, 12 * dt);
    this.swayX += (-mouseDX * 0.0016 * (1 - this.ads * 0.55) - this.swayX) * Math.min(1, 9 * dt);
    this.swayY += (-mouseDY * 0.0012 * (1 - this.ads * 0.55) - this.swayY) * Math.min(1, 9 * dt);

    this.kickVel += (-this.kick * 92 - this.kickVel * 14) * dt;
    this.kick += this.kickVel * dt;
    if (this.kick < 0) {
      this.kick = 0;
      this.kickVel = 0;
    }
    if (this.boltHold > 0) this.boltHold -= dt;
    else this.bolt += (0 - this.bolt) * Math.min(1, 16 * dt);

    this.slashT = Math.max(0, this.slashT - dt * 3.8);
    this.flinch = Math.max(0, this.flinch - dt * 3.4);
    this.flashT = Math.max(0, this.flashT - dt);
    this.smokeT = Math.max(0, this.smokeT - dt);
    this.tracerT = Math.max(0, this.tracerT - dt);
    this.bob += dt * (onGround ? Math.max(2.2, speed * 0.038) : 2);

    const moving = onGround && speed > 18;
    const amp = moving ? Math.min(1, speed / 215) * (1 - this.ads * 0.75) : 0;
    const bobX = Math.sin(this.bob) * 0.01 * amp;
    const bobY = Math.sin(this.bob * 2) * 0.007 * amp;

    const pistol = this.current === 'pistol' || this.current === 'deagle';
    const katana = this.current === 'knife';
    const kickRot = this.kick * PITCH_KICK * (pistol ? 1.15 : 1);
    const kickBack = this.bolt * (pistol ? 0.028 : 0.034);
    let rx = this.swayY + kickRot;
    let ry = this.swayX;
    let rz = this.swayX * 0.35;
    let px = (katana ? 0.2 : pistol ? 0.16 : 0.22) + bobX + this.swayX * 0.35;
    let py = (pistol ? -0.16 : katana ? -0.14 : -0.2) + bobY + this.swayY * 0.25 - this.kick * 0.012;
    let pz = (pistol ? -0.34 : katana ? -0.36 : -0.42) + kickBack;

    px += (0.0 - px) * this.ads * 0.98;
    py += ((pistol ? -0.092 : -0.086) - py) * this.ads;
    pz += ((pistol ? -0.22 : -0.28) - pz) * this.ads * 0.45;
    rx *= 1 - this.ads * 0.7;
    ry *= 1 - this.ads * 0.88;
    rz *= 1 - this.ads * 0.88;

    py -= this.flinch * 0.04;
    rx += this.flinch * 0.08;

    const model = this.models[this.current];
    if (pistol) {
      model.rotation.x = 0.06 * (1 - this.ads);
      model.rotation.y = 0.1 * (1 - this.ads);
      model.rotation.z = 0.03 * (1 - this.ads);
    }
    const mag = model.getObjectByName('mag');
    const slide = model.getObjectByName('slide');
    const bolt = model.getObjectByName('bolt');
    const flash = model.getObjectByName('flash');
    if (slide) slide.position.z = -0.05 - this.bolt * 0.038;
    if (bolt) bolt.position.z = -0.02 + this.bolt * 0.03;
    if (flash) {
      flash.visible = this.flashT > 0;
      flash.rotation.z += dt * 18;
    }

    this.poseArms(this.current);
    if (this.reloadT > 0) {
      const t = 1 - Math.min(1, this.reloadT);
      const dip = t < 0.28 ? t / 0.28 : t > 0.78 ? (1 - t) / 0.22 : 1;
      py -= 0.14 * dip;
      rx += 0.55 * dip;
      rz += 0.32 * dip;
      if (mag) mag.position.y = (pistol ? -0.064 : -0.112) - (t < 0.58 ? Math.min(1, t / 0.28) * 0.18 : 0);
    }

    if (this.slashT > 0) {
      const u = 1 - this.slashT;
      if (u < 0.42) {
        const arc = Math.sin((u / 0.42) * Math.PI);
        ry -= 1.05 * arc;
        rz += 0.82 * arc;
        rx -= 0.55 * arc;
        px -= 0.08 * arc;
        py += 0.06 * arc;
      } else {
        const f = (u - 0.42) / 0.58;
        const follow = Math.sin(f * Math.PI);
        ry += 0.55 * follow;
        rz -= 0.35 * follow;
        rx += 0.28 * follow;
        px += 0.06 * follow;
        pz -= 0.04 * follow;
      }
    }

    this.root.position.set(px, py, pz);
    this.root.rotation.set(rx, ry, rz);
    this.syncSightParts(model, pistol);
    if (this.ads > 0.15 && this.current !== 'knife') this.alignSight();
    this.updateBarrelTracer(model.getObjectByName('flash') ?? null);
  }

  private syncSightParts(model: THREE.Group, pistol: boolean): void {
    const sight = model.getObjectByName('sight');
    if (!sight) return;
    const post = sight.getObjectByName('post');
    if (post) post.visible = !(pistol && this.ads > 0.45);
  }

  private alignSight(): void {
    const sight = this.models[this.current].getObjectByName('sight');
    const aim = sight?.getObjectByName('aim') ?? sight;
    if (!aim) return;
    for (let i = 0; i < 2; i++) {
      this.scene.updateMatrixWorld(true);
      this.camera.updateMatrixWorld(true);
      aim.getWorldPosition(_sightWorld);
      this.root.position.x -= _sightWorld.x * this.ads;
      this.root.position.y -= _sightWorld.y * this.ads;
    }
  }

  private updateBarrelTracer(flash: THREE.Object3D | null): void {
    if (!flash || this.tracerT <= 0 || this.current === 'knife') {
      this.barrelTracer.visible = false;
      return;
    }
    const model = this.models[this.current];
    if (this.barrelTracer.parent !== model) model.add(this.barrelTracer);
    const attr = this.barrelTracer.geometry.getAttribute('position') as THREE.BufferAttribute;
    attr.setXYZ(0, flash.position.x, flash.position.y, flash.position.z);
    attr.setXYZ(1, flash.position.x, flash.position.y, flash.position.z - 2.2);
    attr.needsUpdate = true;
    this.barrelTracer.visible = true;
  }

  private poseArms(id: WeaponId): void {
    const pistol = id === 'pistol' || id === 'deagle' || id === 'g18';
    if (id === 'knife') {
      this.armR.position.set(0.0, -0.028, 0.09);
      this.armR.rotation.set(0.08, 0.1, -0.05);
      this.armR.visible = true;
      this.armL.visible = false;
      return;
    }
    if (pistol) {
      this.armR.position.set(0.014, -0.058 - this.ads * 0.028, 0.03);
      this.armR.rotation.set(0.04, 0.04, -0.06);
      this.armL.position.set(-0.012, -0.078 - this.ads * 0.05, 0.034);
      this.armL.rotation.set(0.1, 0.12, 0.18);
      this.armL.visible = this.ads < 0.5;
      this.armR.visible = true;
      return;
    }
    this.armR.position.set(0.012, -0.07, 0.066);
    this.armR.rotation.set(0.04, 0.04, -0.08);
    this.armR.visible = true;
    this.armL.position.set(-0.07, 0.012, id === 'smg' || id === 'mpx' || id === 'needle' ? -0.2 : -0.26);
    this.armL.rotation.set(0.08, 0.15, 1.05);
    this.armL.visible = this.ads < 0.65;
  }
}
