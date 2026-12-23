import * as THREE from 'three';
import { Facets, HALF_PI, luminous } from '../engine/geometry.ts';
import type { Arena, Solid } from './map.ts';

export const GROUND_DECAL_Y = 0.015;
export type Paint = CanvasRenderingContext2D;

export function dimensions(b: Solid) {
  return {
    x: (b.minx + b.maxx) / 2, y: (b.miny + b.maxy) / 2, z: (b.minz + b.maxz) / 2,
    w: b.maxx - b.minx, h: b.maxy - b.miny, d: b.maxz - b.minz,
  };
}

export function randomSequence(seed: number): () => number {
  return () => {
    seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
}

export function canvas(w: number, h: number, draw: (ctx: Paint) => void): HTMLCanvasElement {
  const el = document.createElement('canvas');
  el.width = w;
  el.height = h;
  // Static textures are read back or uploaded once. Avoid queuing GPU-backed
  // canvas work that can stall a later WebGL frame.
  draw(el.getContext('2d', { willReadFrequently: true })!);
  return el;
}

export function texture(source: HTMLCanvasElement, max: number, repeat = false): THREE.CanvasTexture {
  const map = new THREE.CanvasTexture(source);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = max;
  map.generateMipmaps = true;
  map.magFilter = THREE.LinearFilter;
  map.minFilter = THREE.LinearMipmapLinearFilter;
  if (repeat) map.wrapS = map.wrapT = THREE.RepeatWrapping;
  return map;
}

export function grit(c: Paint, density: number): void {
  const rng = randomSequence(883);
  const image = c.getImageData(0, 0, c.canvas.width, c.canvas.height);
  const px = image.data;
  for (let i = 0; i < px.length; i += 4) {
    const n = (rng() + rng() - 1) * density;
    px[i]! += n; px[i + 1]! += n; px[i + 2]! += n;
  }
  c.putImageData(image, 0, 0);
}

function stucco(): HTMLCanvasElement {
  return canvas(512, 512, ctx => {
    const rng = randomSequence(216);
    ctx.fillStyle = '#f7f4f0';
    ctx.fillRect(0, 0, 512, 512);
    for (let i = 0; i < 1800; i++) {
      const x = rng() * 512, y = rng() * 512;
      ctx.fillStyle = i % 2 ? '#ffffff32' : '#6044270a';
      ctx.fillRect(x, y, rng() * 21 + 1, rng() * rng() * 11 + 1);
    }
    grit(ctx, 23);
  });
}

function paving(roof: boolean): HTMLCanvasElement {
  return canvas(512, 512, ctx => {
    const rng = randomSequence(512);
    ctx.fillStyle = roof ? '#414e5e' : '#927862';
    ctx.fillRect(0, 0, 512, 512);
    const w = roof ? 256 : 128, h = roof ? 256 : 64;
    for (let row = 0; row < 512 / h; row++) {
      const y = row * h;
      for (let col = 0; col < 512 / w; col++) {
        const x = col * w - (!roof && row % 2 ? w / 2 : 0);
        const value = rng() * (roof ? 4 : 8);
        const shade = roof ? `hsl(210 11% ${59 + value}%)` : `hsl(32 35% ${66 + value}%)`;
        for (const dx of x < 0 ? [0, 512] : [0]) {
          ctx.fillStyle = shade;
          ctx.fillRect(x + dx + 0.8, y + 0.8, w - 1.5, h - 1.5);
          ctx.fillStyle = '#ffffff48';
          ctx.fillRect(x + dx + 1, y + 1, w - 2, 1.7);
          ctx.fillRect(x + dx + 1, y + 1, 1.6, h - 2);
          if (!roof) continue;
          for (const u of [7, w - 7]) for (const v of [7, h - 7]) {
            ctx.fillStyle = '#374251';
            ctx.fillRect(x + u, y + v, 2.6, 2.6);
          }
        }
      }
    }
    grit(ctx, roof ? 11 : 18);
  });
}

function ground(arena: Arena): HTMLCanvasElement {
  const roof = arena.id === 'apex';
  const tile = paving(roof);
  const size = 2048;
  return canvas(size, size, ctx => {
    ctx.fillStyle = ctx.createPattern(tile, 'repeat')!;
    ctx.fillRect(0, 0, size, size);
    ctx.translate(size / 2, size / 2);
    ctx.scale(size / 1280, size / 1280);
    if (roof) {
      ctx.fillStyle = '#344757';
      ctx.fillRect(-77, -616, 154, 1232);
      ctx.fillRect(-617, -61, 1234, 122);
      for (const s of [-1, 1]) {
        ctx.fillStyle = '#ecbb47';
        ctx.fillRect(85 * s - 2, -615, 4, 1230);
        ctx.fillRect(-614, 69 * s - 2, 1228, 4);
        for (let t = -592; t < 610; t += 46) {
          ctx.fillRect(t, s * 594 - 4, 23, 8);
          ctx.fillRect(s * 594 - 4, t, 8, 23);
        }
      }
      ctx.fillStyle = '#e6eaef';
      for (let z = -568; z < 590; z += 64) ctx.fillRect(-3, z, 6, 31);
    } else {
      // Paired borders mark the four entries to the central mosaic.
      for (const s of [-1, 1]) {
        ctx.fillStyle = '#b28866';
        ctx.fillRect(s * 76 - 7, -616, 14, 1232);
        ctx.fillStyle = '#e1c290';
        ctx.fillRect(s * 76 - 4, -616, 8, 1232);
        ctx.fillStyle = '#845738';
        for (let z = -610; z < 616; z += 18) ctx.fillRect(s * 76 - 2.5, z, 5, 4);
      }
      for (let i = 0; i < 4; i++) {
        ctx.beginPath();
        ctx.arc(0, 17, 113 - i * 5, 0, 2 * Math.PI);
        ctx.fillStyle = ['#9e6e49', '#c6ab83', '#448483', '#d4ba92'][i]!;
        ctx.fill();
      }
      ctx.save();
      ctx.translate(0, 17);
      for (let i = 0; i < 16; i++) {
        ctx.rotate(Math.PI / 8);
        ctx.beginPath();
        ctx.moveTo(0, 95); ctx.lineTo(13, 51); ctx.lineTo(0, 16); ctx.lineTo(-13, 51);
        ctx.fillStyle = i % 2 ? '#598b89' : '#bb7554';
        ctx.fill();
      }
      ctx.restore();
    }
    // Broad contact shadows baked into the albedo stay stable below props
    // without another transparent draw for every single footing.
    ctx.fillStyle = '#201f340a';
    for (const b of arena.brushes) {
      if (b.miny || b.piece === 'stairs') continue;
      for (let i = 0; i < 12; i++) {
        const d = 1 + 0.145 * i * i;
        ctx.fillRect(b.minx - d, b.minz - d, b.maxx - b.minx + 2 * d, b.maxz - b.minz + 2 * d);
      }
    }
  });
}

function project(g: THREE.BufferGeometry): void {
  const p = g.getAttribute('position'), n = g.getAttribute('normal');
  const uv = new THREE.BufferAttribute(new Float32Array(p.count * 2), 2);
  for (let i = 0; i < p.count; i++) {
    const u = Math.abs(n.getX(i)) > 0.6 ? p.getZ(i) : p.getX(i);
    const v = Math.abs(n.getY(i)) > 0.6 ? p.getZ(i) : p.getY(i);
    uv.setXY(i, u / 157, v / 157);
  }
  g.setAttribute('uv', uv);
}

interface Label { text: string; color: string; back: string; x: number; y: number; z: number; w: number; yaw: number; flat: boolean }
const LABEL_W = 512, LABEL_H = 128;

/** Every sign on a map in one texture and one draw. */
function lettering(labels: readonly Label[], max: number): THREE.Mesh {
  const kinds = new Map<string, number>();
  for (const l of labels) { const key = `${l.text}|${l.color}|${l.back}`; if (!kinds.has(key)) kinds.set(key, kinds.size); }
  const rows = Math.ceil(kinds.size / 4), height = 2 ** Math.ceil(Math.log2(rows * LABEL_H));
  const atlas = canvas(4 * LABEL_W, height, c => {
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    for (const [key, i] of kinds) {
      const [text, color, back] = key.split('|') as [string, string, string], x = i % 4 * LABEL_W, y = Math.floor(i / 4) * LABEL_H;
      if (back) { c.fillStyle = back; c.fillRect(x + 4, y + 4, LABEL_W - 8, LABEL_H - 8); c.strokeStyle = color; c.lineWidth = 3; c.strokeRect(x + 12, y + 12, LABEL_W - 24, LABEL_H - 24); }
      c.fillStyle = color;
      c.font = `900 ${back ? 74 : 104}px "Arial Narrow", Arial, sans-serif`;
      c.fillText(text, x + LABEL_W / 2, y + LABEL_H / 2 + 5, LABEL_W - 44);
    }
  });
  const position: number[] = [], normal: number[] = [], uv: number[] = [], index: number[] = [];
  labels.forEach((l, i) => {
    const k = kinds.get(`${l.text}|${l.color}|${l.back}`)!, u = k % 4 / 4, v = 1 - Math.floor(k / 4) * LABEL_H / height, h = l.w * LABEL_H / LABEL_W;
    const cos = Math.cos(l.yaw), sin = Math.sin(l.yaw);
    for (const [dx, dy] of [[-0.5, -0.5], [0.5, -0.5], [0.5, 0.5], [-0.5, 0.5]] as const) {
      const a = dx * l.w, b = dy * h;
      if (l.flat) { position.push(l.x + a * cos - b * sin, l.y + 0.3, l.z - a * sin - b * cos); normal.push(0, 1, 0); }
      else { position.push(l.x + a * cos, l.y + b, l.z - a * sin); normal.push(sin, 0, cos); }
      uv.push(u + (dx + 0.5) / 4, v + (dy - 0.5) * LABEL_H / height);
    }
    const n = i * 4;
    index.push(n, n + 1, n + 2, n, n + 2, n + 3);
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(normal, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(index);
  const mesh = new THREE.Mesh(g, new THREE.MeshLambertMaterial({
    map: texture(atlas, max), transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -3,
  }));
  mesh.receiveShadow = true;
  mesh.renderOrder = 1;
  return mesh;
}

/** Soft dark edges where things meet the floor, and whatever else a map wants burnt in. */
export function contact(arena: Arena, size: number, more?: (c: Paint) => void, strength = 10): HTMLCanvasElement {
  return canvas(size, size, c => {
    c.fillStyle = '#fff';
    c.fillRect(0, 0, size, size);
    c.translate(size / 2, size / 2);
    c.scale(size / 2 / arena.half, size / 2 / arena.half);
    more?.(c);
    c.fillStyle = `rgba(20, 22, 40, ${strength / 255})`;
    for (const b of arena.brushes) {
      if (b.miny > 60 || b.clip || b.piece === 'floor' || b.piece === 'stairs' && b.miny + b.maxy > 40) continue;
      for (let i = 0; i < 12; i++) {
        const d = 1 + 0.19 * i * i;
        c.fillRect(b.minx - d, b.minz - d, b.maxx - b.minx + 2 * d, b.maxz - b.minz + 2 * d);
      }
    }
  });
}

/** One static draw per finish. Only cutouts, painted signs and the skyline
 * need additional materials. Everything in the root shares one lifetime. */
export class Art {
  readonly root = new THREE.Group();
  readonly plaster = new Facets();
  readonly trim = new Facets();
  readonly steel = new Facets();
  readonly lamps = new Facets();
  readonly glass = new Facets();
  private readonly labels: Label[] = [];
  /** The first two maps paint their whole floor. The others lay their own. */
  private laid = false;
  readonly max: number;
  constructor(anisotropy: number) { this.max = anisotropy; }

  paint(x: number, y: number, z: number, w: number, h: number, yaw: number, image: HTMLCanvasElement, flat = false): void {
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshLambertMaterial({
      map: texture(image, this.max), transparent: true, depthWrite: false,
      polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -3,
    }));
    mesh.position.set(x, flat ? y + GROUND_DECAL_Y : y, z);
    if (flat) mesh.rotation.set(-HALF_PI, 0, yaw);
    else mesh.rotation.y = yaw;
    mesh.receiveShadow = true;
    mesh.renderOrder = 1;
    this.root.add(mesh);
  }

  sign(text: string, x: number, y: number, z: number, width: number, color: string, back = '', yaw = Math.PI): void {
    const ratio = Math.max(1, text.length * 0.67);
    const h = width / ratio;
    this.paint(x, y, z, width, h, yaw, canvas(512, Math.ceil(512 / ratio), ctx => {
      const cy = ctx.canvas.height / 2;
      if (back) {
        ctx.fillStyle = back;
        ctx.fillRect(0, 0, 512, 2 * cy);
        ctx.strokeStyle = color;
        ctx.lineWidth = 2;
        ctx.strokeRect(5, 5, 502, cy * 2 - 10);
      }
      ctx.font = `900 ${cy * 1.73}px Arial, sans-serif`;
      ctx.fillStyle = color;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(text, 256, cy * 1.08, 481);
    }));
  }

  /** Flat lettering, any amount of it, for the price of one draw. */
  label(text: string, x: number, y: number, z: number, w: number, color: string, back = '', yaw = 0, flat = false): void {
    this.labels.push({ text, color, back, x, y, z, w, yaw, flat });
  }

  /** A repeating surface with one shading map over all of it. `area` is minx, minz, maxx, maxz. */
  floor(arena: Arena, area: readonly [number, number, number, number], tile: HTMLCanvasElement, span: number, shade: HTMLCanvasElement, material: THREE.MeshLambertMaterial | THREE.MeshStandardMaterial): void {
    const [minx, minz, maxx, maxz] = area, w = maxx - minx, d = maxz - minz, side = arena.half * 2;
    const map = texture(tile, this.max, true), ao = texture(shade, this.max);
    map.repeat.set(w / span, d / span);
    ao.repeat.set(w / side, d / side);
    ao.offset.set((minx + arena.half) / side, (arena.half - maxz) / side);
    ao.colorSpace = THREE.NoColorSpace;
    material.map = map;
    material.aoMap = ao;
    material.customProgramCacheKey = () => 'floor';
    // Darken sunlight as well as skylight: these are dirt and edges, not just shade.
    material.onBeforeCompile = s => {
      s.fragmentShader = s.fragmentShader.replace('#include <aomap_fragment>', `
        float worn = texture2D(aoMap, vAoMapUv).r;
        reflectedLight.directDiffuse *= worn; reflectedLight.indirectDiffuse *= worn;`);
    };
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, d), material);
    mesh.rotation.x = -HALF_PI;
    mesh.position.set((minx + maxx) / 2, 0, (minz + maxz) / 2);
    mesh.receiveShadow = true;
    this.root.add(mesh);
    this.laid = true;
  }

  finish(arena: Arena): THREE.Group {
    if (!this.laid) {
      const groundMesh = new THREE.Mesh(new THREE.PlaneGeometry(1280, 1280),
        new THREE.MeshLambertMaterial({ map: texture(ground(arena), this.max) }));
      groundMesh.rotation.x = -HALF_PI;
      groundMesh.receiveShadow = true;
      this.root.add(groundMesh);
    }
    if (!this.plaster.empty) {
      const masonry = this.plaster.attach(this.root, new THREE.MeshLambertMaterial({
        map: texture(stucco(), this.max, true), vertexColors: true,
      }));
      project(masonry.geometry);
      masonry.castShadow = masonry.receiveShadow = true;
    }
    const trim = this.trim.attach(this.root, new THREE.MeshLambertMaterial({ vertexColors: true }));
    const metal = this.steel.attach(this.root, new THREE.MeshStandardMaterial({
      vertexColors: true, roughness: 0.44, metalness: 0.37,
    }));
    this.lamps.attach(this.root, luminous());
    for (const mesh of [trim, metal]) mesh.castShadow = mesh.receiveShadow = true;
    if (!this.glass.empty) {
      const panes = this.glass.attach(this.root, new THREE.MeshStandardMaterial({
        vertexColors: true, roughness: 0.12, metalness: 0.2, transparent: true, opacity: 0.34, depthWrite: false, side: THREE.DoubleSide,
      }));
      panes.renderOrder = 2;
    }
    if (this.labels.length) this.root.add(lettering(this.labels, this.max));
    this.root.traverse(node => { node.updateMatrix(); node.matrixAutoUpdate = false; });
    return this.root;
  }
}
