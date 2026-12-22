import * as THREE from 'three';
import { Facets, SIDES, type Point } from '../engine/geometry.ts';
import type { ArenaId } from './map.ts';
import { randomSequence } from './materials.ts';

function clouds(max: number): THREE.DataTexture {
  const rng = randomSequence(291);
  const size = 256;
  const values = Float32Array.from({ length: size * size }, rng);
  const field = new Uint8Array(size * size);
  function noise(x: number, y: number, frequency: number): number {
    const mask = frequency - 1;
    const u = x * frequency / size, v = y * frequency / size;
    const a = u | 0, b = v | 0;
    let dx = u - a, dy = v - b;
    dx *= dx * (3 - 2 * dx);
    dy *= dy * (3 - 2 * dy);
    const x1 = (a + 1) & mask, y1 = (b + 1) & mask;
    const lo = values[b * size + a]! * (1 - dx) + values[b * size + x1]! * dx;
    const hi = values[y1 * size + a]! * (1 - dx) + values[y1 * size + x1]! * dx;
    return lo * (1 - dy) + hi * dy;
  }
  for (let i = 0; i < field.length; i++) {
    const x = i % size, y = (i / size) | 0;
    let sum = 0, weight = 0.43;
    for (let f = 8; f <= 256; f *= 2) {
      sum += noise(x, y, f) * weight;
      weight *= 0.59;
    }
    field[i] = Math.min(255, sum * 255);
  }
  const noiseMap = new THREE.DataTexture(field, size, size, THREE.RedFormat);
  noiseMap.wrapS = noiseMap.wrapT = THREE.RepeatWrapping;
  noiseMap.magFilter = THREE.LinearFilter;
  noiseMap.minFilter = THREE.LinearMipmapLinearFilter;
  noiseMap.generateMipmaps = true;
  noiseMap.anisotropy = max;
  noiseMap.needsUpdate = true;
  return noiseMap;
}

/** Camera-centered background. Two samples of a periodic cloud field instead
 * of per-fragment noise octaves or overlapping transparent sprite layers. */
export function sky(parent: THREE.Object3D, max: number): void {
  const dome = new THREE.Mesh(new THREE.SphereGeometry(1, 40, 24), new THREE.ShaderMaterial({
    uniforms: { clouds: { value: clouds(max) } }, side: THREE.BackSide,
    depthWrite: false, toneMapped: false,
    vertexShader: `
      varying vec3 ray;
      void main() {
        ray = position;
        vec4 p = projectionMatrix * vec4(mat3(viewMatrix) * position, 1.0);
        gl_Position = p.xyww;
      }`,
    fragmentShader: `
      varying vec3 ray;
      uniform sampler2D clouds;
      void main() {
        vec3 d = normalize(ray);
        float h = max(0., d.y);
        vec3 sun = normalize(vec3(1.01, 1.04, -0.61));
        float angle = max(0., dot(sun, d));
        vec3 horizon = mix(vec3(.92,.936,.99), vec3(1.,.82,.62), pow(angle,4.));
        vec3 color = mix(horizon, vec3(.155,.48,.805), pow(smoothstep(0.,.99,h), .355));
        vec2 uv = d.xz * vec2(.15,.21) / (.13 + h);
        float n = texture2D(clouds, uv + vec2(.2,.3)).r;
        n += texture2D(clouds, uv*2.73).r * .28;
        float density = smoothstep(.53,.807,n) * smoothstep(-.005,.11,d.y) * (1.0 - .67*h);
        vec3 cloud = mix(vec3(.81,.85,.92),vec3(1.,.985,.954), smoothstep(.62,.89,n+.08));
        color = mix(color,cloud,density);
        color += vec3(1.,.8,.51) * (.47*pow(angle,11.) + .48*pow(angle,140.));
        color = mix(color, vec3(1.,1.,.97),smoothstep(.9992,.9994,angle));
        gl_FragColor = vec4(color,1.0);
      }`,
  }));
  dome.frustumCulled = false;
  dome.renderOrder = -20;
  parent.add(dome);
}

function temple(city: Facets, x: number, y: number, z: number, width: number): void {
  const r = width / 2;
  city.box(0xeab77f, x, y / 2, z, width, y, width)
    .box(0xf7d095, x, y - 18, z, width + 12, 16, width + 12)
    .box(0x42898b, x, y, z, width + 18, 11, width + 18)
    .tube(0xe7b378, [x, y, z], [x, y + 39, z], r, r, 16);
  for (let i = 0; i < 5; i++) {
    const a = i * Math.PI / 10, b = (i + 1) * Math.PI / 10;
    city.tube(i > 2 ? 0x58989a : 0x367881, [x, y + 39 + Math.sin(a) * r, z],
      [x, y + 39 + Math.sin(b) * r, z], Math.cos(a) * r, Math.cos(b) * r, 16);
  }
  city.tube(0xb7823f, [x, y + r, z], [x, y + 108 + r, z], 4, 1);
  for (const s of SIDES) for (const dx of [-0.57, 0, 0.57]) {
    city.box(0x4e4547, x + dx * r, y - 65, z + s * r, 13, 45, 2);
    city.box(0x4e4547, x + s * r, y - 65, z + dx * r, 2, 45, 13);
  }
}

export function palm(batch: Facets, x: number, z: number, h: number, base = 0): void {
  const rng = randomSequence(Math.abs(x + 23 * z));
  const lean = rng() * 62 - 31;
  const top = h + base, tx = x + lean;
  for (let i = 0; i < 11; i++) {
    const a = i / 11, b = (i + 1) / 11;
    batch.tube(i % 2 ? 0x82583d : 0x9e7350, [x + lean * a * a, base + h * a, z],
      [x + lean * b * b, base + h * b + 1, z], 10 - a * 3, 8 - a * 3, 7);
  }
  for (let i = 0; i < 15; i++) {
    const a = i * 2.4, dx = Math.cos(a), dz = Math.sin(a);
    const len = 76 + rng() * 61, rise = 26 + rng() * 77;
    const green = [0x326745, 0x788e38, 0x4b873f, 0x407b50][i % 4]!;
    const point = (t: number, side = 0, drop = 0): Point =>
      [tx + dx * len * t - dz * side, top + t * rise * 1.62 - t * t * 112 - drop, z + dz * len * t + dx * side];
    for (let j = 0; j < 8; j++) {
      const t = j / 8;
      const width = (1 - t) * 14 + 4;
      const start = point(t), end = point(t + 0.135);
      for (const s of SIDES) {
        const leaf = point(t + 0.182, s * width, 8 + rng() * 5);
        const tip = point(t + 0.083, s * width, 6);
        batch.panel(green, start, end, leaf, tip).panel(green, tip, leaf, end, start);
      }
    }
  }
}

function village(city: Facets): void {
  const rng = randomSequence(211);
  const colors = [0xe4b88b, 0xf4d6b1, 0xc77a56, 0xf3c596, 0xaed0c9];
  for (let i = 0; i < 83; i++) {
    const a = i * 2.4;
    const r = 1030 + rng() * 1150;
    const x = Math.sin(a) * r, z = Math.cos(a) * r;
    const y = 135 + rng() * 294, w = 130 + rng() * 163;
    city.box(colors[i % 5]!, x, y / 2, z, w, y, w)
      .box(0xf6dab0, x, y, z, w + 10, 18, w + 10)
      .box(0xd9a07d, x + 13, y + 22, z, w * 0.55, 36, w * 0.57);
    for (const s of SIDES) for (let j = -1; j <= 1; j++) {
      city.box(0x49555e, x + j * w * 0.26, y - 64, z + s * w / 2, 23, 48, 3);
      city.box(0x455a60, x + s * w / 2, y - 64, z + j * w * 0.26, 3, 48, 23);
    }
  }
  temple(city, 112, 508, 1038, 155);
  temple(city, -451, 466, 989, 89);
  temple(city, -1120, 465, -106, 203);
  temple(city, 662, 555, -1001, 108);
  temple(city, 1336, 391, 228, 189);
}

function highrises(city: Facets): void {
  const rng = randomSequence(2389);
  for (let i = 0; i < 100; i++) {
    const a = i * 2.4 + 0.21;
    const r = 1025 + rng() * 2190;
    const x = Math.cos(a) * r, z = Math.sin(a) * r;
    const h = 44 + rng() ** 1.85 * 1020;
    const w = 140 + rng() * 157;
    const glass = [0x5f8aa8, 0x33658c, 0x355779, 0x936d58, 0x6996b2][i % 5]!;
    city.box(glass, x, (h - 700) * 0.5, z, w, h + 700, w)
      .box(0xb1bcc8, x, h, z, w + 10, 19, w + 10)
      .box(0x85949e, x, h + 29, z, w * 0.75, 56, w * 0.7);
    if (i % 4 !== 3) {
      const reflection = i % 2 ? 0x9bc9de : 0x83a6ca;
      city.box(reflection, x, h * 0.88, z, w + 1.5, h * 0.21, w + 1.5)
        .box(i % 3 === 0 ? 0xefc995 : 0x93b4c8, x, h * 0.39, z, w + 1, h * 0.22, w + 1);
    }
    if (i % 3 === 0) {
      city.box(0x708aa4, x, h + 62, z, w * 0.44, 48, w * 0.4);
      city.tube(0x435877, [x, h + 62, z], [x, h + 271, z], 7.5, 1.8);
    }
    for (const s of SIDES) {
      for (let j = -2; j <= 2; j++) {
        const bar = i % 3 ? 0x97afc2 : 0xd4d8d6;
        city.box(bar, x + s * w * 0.5, (h - 380) / 2, z + j * w * 0.247, 5, h + 380, 9);
        city.box(bar, x + j * w * 0.247, (h - 380) / 2, z + s * w * 0.5, 9, h + 380, 5);
      }
    }
    for (let y = h - 31; y > -235; y -= i % 2 ? 61 : 38) {
      const band = rng() < 0.18 ? 0xbdcbd3 : 0x293e56;
      city.box(band, x, y, z, w + 3, i % 2 ? 12 : 5, w + 3);
    }
  }
}

export function panorama(parent: THREE.Object3D, id: ArenaId, max: number): void {
  sky(parent, max);
  const far = new Facets();
  if (id === 'mirage') village(far);
  else highrises(far);
  far.attach(parent, new THREE.MeshLambertMaterial({ vertexColors: true }), 'skyline');
}
