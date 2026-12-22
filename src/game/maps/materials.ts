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

function grit(c: Paint, density: number): void {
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

/** One static draw per finish. Only cutouts, painted signs and the skyline
 * need additional materials. Everything in the root shares one lifetime. */
export class Art {
  readonly root = new THREE.Group();
  readonly plaster = new Facets();
  readonly trim = new Facets();
  readonly steel = new Facets();
  readonly lamps = new Facets();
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

  finish(arena: Arena): THREE.Group {
    const groundMesh = new THREE.Mesh(new THREE.PlaneGeometry(1280, 1280),
      new THREE.MeshLambertMaterial({ map: texture(ground(arena), this.max) }));
    groundMesh.rotation.x = -HALF_PI;
    groundMesh.receiveShadow = true;
    this.root.add(groundMesh);
    const masonry = this.plaster.attach(this.root, new THREE.MeshLambertMaterial({
      map: texture(stucco(), this.max, true), vertexColors: true,
    }));
    project(masonry.geometry);
    const trim = this.trim.attach(this.root, new THREE.MeshLambertMaterial({ vertexColors: true }));
    const metal = this.steel.attach(this.root, new THREE.MeshStandardMaterial({
      vertexColors: true, roughness: 0.44, metalness: 0.37,
    }));
    this.lamps.attach(this.root, luminous());
    for (const mesh of [masonry, trim, metal]) mesh.castShadow = mesh.receiveShadow = true;
    this.root.traverse(node => { node.updateMatrix(); node.matrixAutoUpdate = false; });
    return this.root;
  }
}
