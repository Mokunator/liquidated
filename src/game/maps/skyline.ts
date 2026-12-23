import * as THREE from 'three';
import { Facets, SIDES, type Point } from '../engine/geometry.ts';
import { sceneTime } from '../engine/sceneTime.ts';
import { AIR } from './air.ts';
import { sea } from './harbour.ts';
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
export function sky(parent: THREE.Object3D, max: number, sun: readonly [number, number, number] = [1.01, 1.04, -0.61], warmth = 0): void {
  const dome = new THREE.Mesh(new THREE.SphereGeometry(1, 40, 24), new THREE.ShaderMaterial({
    uniforms: { clouds: { value: clouds(max) }, sunAt: { value: new THREE.Vector3(...sun).normalize() }, warmth: { value: warmth } }, side: THREE.BackSide,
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
      uniform sampler2D clouds; uniform vec3 sunAt; uniform float warmth;
      void main() {
        vec3 d = normalize(ray);
        float h = max(0., d.y);
        float angle = max(0., dot(sunAt, d));
        vec3 horizon = mix(vec3(.92,.936,.99), vec3(1.,.82,.62), pow(angle,4.));
        horizon = mix(horizon, vec3(1.,.79,.55), warmth * (.45 + .55 * angle));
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
  city.box(0xd8b388, 0, -14, 0, 9000, 14, 9000); // streets, seen from the roofs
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

/** Open sea to the west, a working port and low hills everywhere else. */
function coast(city: Facets): void {
  const rng = randomSequence(733);
  for (let i = 0; i < 26; i++) {
    const a = -1.9 + i / 25 * 3.8, r = 4300 + rng() * 900, x = Math.cos(a) * r, z = Math.sin(a) * r, h = 260 + rng() * 430, w = 900 + rng() * 800;
    city.loft([0x7f8f86, 0x8c9a8a, 0x95a08f][i % 3]!, [[-40, w, w, x, z], [h * 0.55, w * 0.62, w * 0.62, x + 40, z], [h, w * 0.2, w * 0.2, x + 70, z]], 0.24);
  }
  for (let i = 0; i < 64; i++) {
    const a = -1.75 + i / 63 * 3.5, r = 1980 + rng() * 1500, x = Math.cos(a) * r, z = Math.sin(a) * r, h = 90 + rng() ** 2 * 520, w = 150 + rng() * 220;
    city.box([0xcdb79a, 0xa9b4b8, 0xb98566, 0x8fa3ad, 0xd8cdb8][i % 5]!, x, h / 2, z, w, h, w).box(0xe6ddcb, x, h, z, w + 8, 10, w + 8);
    if (h > 190) for (let y = h - 40; y > 40; y -= 44) city.box(0x4a5d69, x, y, z, w + 2, 14, w + 2);
  }
  // Sheds and cranes along the next quay over.
  for (const s of SIDES) {
    for (let i = 0; i < 4; i++) {
      const x = -300 + i * 560, z = s * 1690;
      city.box([0xb0553d, 0x3a7378, 0x9aa7ad, 0xc8993c][i]!, x, 95, z, 480, 190, 330).loft(0x77848b, [[190, 500, 350, x, z], [262, 500, 40, x, z]], 0.02);
    }
    for (const x of [-560, 340]) {
      const z = s * 2160, c = s > 0 ? 0xc0432f : 0x2f6f9c;
      for (const q of SIDES) for (const r of SIDES) city.box(c, x + q * 90, 230, z + r * 90, 26, 460, 26);
      city.box(c, x - 130, 480, z, 820, 34, 60).tube(c, [x + 40, 490, z], [x + 40, 680, z], 12, 8, 6).tube(0x3b4852, [x + 40, 676, z], [x - 500, 498, z], 5, 5, 4).tube(0x3b4852, [x + 40, 676, z], [x + 260, 498, z], 5, 5, 4);
    }
  }
  // A lighthouse on the breakwater, and two ships waiting outside.
  city.box(0x8d877a, -2300, -10, -1900, 1500, 60, 120).tube(0xf1ede2, [-2960, 20, -1900], [-2960, 330, -1900], 52, 34, 14).tube(0xc0392f, [-2960, 120, -1900], [-2960, 200, -1900], 47.5, 42, 14)
    .tube(0x2b353f, [-2960, 330, -1900], [-2960, 378, -1900], 30, 30, 12).tube(0xc0392f, [-2960, 378, -1900], [-2960, 412, -1900], 38, 4, 12);
  for (const [x, z, c] of [[-3300, 620, 0x31485e], [-4200, -700, 0x7c3029]] as const) {
    city.loft(c, [[-40, 170, 900, x, z], [80, 210, 1060, x, z]], 0.2).box(0xe8e6de, x, 170, z + 380, 160, 180, 120);
    for (let i = 0; i < 6; i++) city.box([0xd0682f, 0x2f7f86, 0xd9a531][i % 3]!, x, 120, z - 420 + i * 125, 180, 84, 112);
  }
}

/** No air, so no blue: stars down to the horizon, the Earth, and a hard white sun. */
function space(parent: THREE.Object3D): void {
  const dome = new THREE.Mesh(new THREE.SphereGeometry(1, 40, 24), new THREE.ShaderMaterial({
    uniforms: { sunAt: { value: new THREE.Vector3(...AIR.moon.from).normalize() }, t: sceneTime }, side: THREE.BackSide, depthWrite: false, toneMapped: false,
    vertexShader: `
      varying vec3 ray;
      void main() { ray = position; vec4 p = projectionMatrix * vec4(mat3(viewMatrix) * position, 1.0); gl_Position = p.xyww; }`,
    fragmentShader: `
      varying vec3 ray; uniform vec3 sunAt; uniform float t;
      float h3(vec3 p) { p = fract(p * vec3(.1031, .11369, .13787)); p += dot(p, p.yzx + 19.19); return fract((p.x + p.y) * p.z); }
      float n3(vec3 p) { vec3 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f);
        return mix(mix(mix(h3(i), h3(i + vec3(1,0,0)), f.x), mix(h3(i + vec3(0,1,0)), h3(i + vec3(1,1,0)), f.x), f.y),
          mix(mix(h3(i + vec3(0,0,1)), h3(i + vec3(1,0,1)), f.x), mix(h3(i + vec3(0,1,1)), h3(i + vec3(1,1,1)), f.x), f.y), f.z); }
      float fbm(vec3 p) { return .52 * n3(p) + .27 * n3(p * 2.1) + .14 * n3(p * 4.3) + .07 * n3(p * 8.7); }
      vec3 stars(vec3 d, float k, float rare) {
        vec3 c = floor(d * k), f = fract(d * k) - .5; float r = h3(c);
        if (r < rare) return vec3(0.);
        vec3 o = (vec3(h3(c + 3.), h3(c + 7.), h3(c + 11.)) - .5) * .6;
        float s = smoothstep(.16, .0, length(f - o)) * (.45 + .55 * h3(c + 17.));
        return s * mix(vec3(1., .82, .66), vec3(.7, .84, 1.), h3(c + 23.));
      }
      void main() {
        vec3 d = normalize(ray), color = vec3(.0016, .0022, .0046);
        float band = 1. - abs(dot(d, normalize(vec3(.5, .62, .6))));
        float dust = fbm(d * 5.) * smoothstep(.62, 1., band);
        color += dust * dust * vec3(.23, .21, .34) + stars(d, 120., .965) * 1.25 + stars(d, 210., .95 - .1 * smoothstep(.7, 1., band)) * .75;
        // Earth, low over the base, lit from the same side as everything else.
        vec3 at = normalize(vec3(-.62, .42, .66)), x = normalize(cross(vec3(0., 1., 0.), at)), y = cross(at, x);
        vec2 p = vec2(dot(d, x), dot(d, y)) / .2;
        float r = length(p);
        if (dot(d, at) > 0. && r < 1.) {
          vec3 n = x * p.x + y * p.y - at * sqrt(1. - r * r);
          vec3 q = vec3(dot(n, x), dot(n, y), dot(n, at)); float a = t * .012; q.xz = mat2(cos(a), -sin(a), sin(a), cos(a)) * q.xz;
          float land = smoothstep(.5, .56, fbm(q * 2.6 + 4.)), cloud = smoothstep(.5, .72, fbm(q * vec3(3.4, 6., 3.4) + 9.)), ice = smoothstep(.78, .9, abs(q.y) + .1 * fbm(q * 6.));
          vec3 g = mix(vec3(.012, .085, .26), mix(vec3(.07, .16, .045), vec3(.3, .22, .11), fbm(q * 5.)), land);
          g = mix(g, vec3(.86, .9, .95), max(cloud, ice));
          float lit = smoothstep(-.12, .38, dot(n, sunAt));
          color = g * (lit * 1.25 + .004) + vec3(.2, .48, 1.) * pow(r, 5.) * .6 * lit;
        } else if (dot(d, at) > 0.) color += vec3(.12, .34, .9) * exp(-(r - 1.) * 22.) * .42 * smoothstep(-.4, .6, dot(normalize(x * p.x + y * p.y), sunAt));
        float sun = max(0., dot(d, sunAt));
        color += vec3(1., .96, .88) * (pow(sun, 900.) * 1.2 + pow(sun, 60.) * .16) + smoothstep(.99935, .9996, sun) * 3.;
        gl_FragColor = vec4(color, 1.0);
        #include <colorspace_fragment>
      }`,
  }));
  dome.frustumCulled = false;
  dome.renderOrder = -20;
  parent.add(dome);
}

/** Hills of dust all the way round, and what else was landed out there. */
function plains(far: Facets): void {
  const rng = randomSequence(1972);
  far.loft(0x77787d, [[-90, 13000, 13000], [-30, 13000, 13000]], 0.02);
  for (let i = 0; i < 74; i++) {
    const a = i / 74 * Math.PI * 2 + rng() * 0.06, r = 1500 + rng() * 3600, x = Math.cos(a) * r, z = Math.sin(a) * r, h = (90 + rng() * 420) * (0.55 + r / 4200), w = h * (2.4 + rng() * 1.6);
    const c = [0x85868b, 0x787980, 0x929398, 0x6c6d75][i % 4]!, lean = (rng() - 0.5) * w * 0.3;
    far.loft(c, [[-60, w, w * 0.9, x, z], [h * 0.4, w * 0.66, w * 0.6, x + lean * 0.4, z], [h * 0.78, w * 0.34, w * 0.3, x + lean * 0.8, z], [h, w * 0.1, w * 0.1, x + lean, z]], 0.27);
  }
  // A dish, a second base and a lander beyond the rim.
  far.box(0xd9dfe4, 1500, 70, -1500, 60, 200, 60).tube(0xe9edf0, [1500, 170, -1500], [1440, 250, -1440], 24, 190, 20).tube(0xf0822a, [1440, 250, -1440], [1380, 330, -1380], 6, 6, 8);
  for (let i = 0; i < 5; i++) far.box(i % 2 ? 0xdfe5ea : 0xc9d1d8, -1750 + i * 190, 40, 1520 + (i % 2) * 120, 170, 170, 210).box(0xf0822a, -1750 + i * 190, 118, 1520 + (i % 2) * 120, 174, 10, 214);
  far.box(0xe9ac22, -1450, 80, -1250, 150, 90, 150).loft(0xd9dfe4, [[125, 130, 130, -1450, -1250], [200, 96, 96, -1450, -1250], [226, 50, 50, -1450, -1250]], 0.27);
  for (const s of SIDES) for (const q of SIDES) far.tube(0x8d99a4, [-1450 + s * 60, 90, -1250 + q * 60], [-1450 + s * 128, -30, -1250 + q * 128], 7, 7, 6);
}

export function panorama(parent: THREE.Object3D, id: ArenaId, max: number): void {
  if (id === 'moon') {
    const far = new Facets();
    space(parent);
    plains(far);
    far.attach(parent, new THREE.MeshLambertMaterial({ vertexColors: true }), 'skyline');
    return;
  }
  if (id === 'harbour') sky(parent, max, AIR.harbour.from, 0.55);
  else sky(parent, max);
  if (id === 'vault') return; // four walls and a skylight
  const far = new Facets();
  if (id === 'mirage') village(far);
  else if (id === 'harbour') {
    coast(far);
    sea(parent, -7000, -7000, 1700, 7000, new THREE.Vector3(...AIR.harbour.from));
  } else highrises(far);
  far.attach(parent, new THREE.MeshLambertMaterial({ vertexColors: true }), 'skyline');
}
