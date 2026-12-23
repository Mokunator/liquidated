import * as THREE from 'three';

export type Point = [x: number, y: number, z: number];
export type Section = [y: number, width: number, depth: number, x?: number, z?: number];
export const HALF_PI = Math.PI / 2;
export const SIDES = [-1, 1] as const;

export function joint(parent: THREE.Object3D, name: string, x = 0, y = 0, z = 0): THREE.Group {
  const node = new THREE.Group();
  node.name = name;
  node.position.set(x, y, z);
  parent.add(node);
  return node;
}

export function alloy(roughness = 0.58, metalness = 0.24): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({ vertexColors: true, roughness, metalness });
}

export function luminous(): THREE.MeshBasicMaterial {
  return new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false });
}

// Build once, render one indexed mesh per moving, single-material assembly.
// Every facet has its own normal so bevels pick up rim light at grazing angles.
export class Facets {
  protected readonly vertices: number[] = [];
  private readonly indices: number[] = [];
  private readonly colors: number[] = [];
  private readonly color = new THREE.Color();

  get empty(): boolean { return !this.vertices.length; }

  /** Pick up another assembly, optionally moved, turned and scaled into place. */
  add(other: Facets, at?: THREE.Matrix4): this {
    const from = this.vertices.length / 3, v = new THREE.Vector3();
    for (let i = 0; i < other.vertices.length; i += 3) {
      v.fromArray(other.vertices, i);
      if (at) v.applyMatrix4(at);
      this.vertices.push(v.x, v.y, v.z);
    }
    for (const i of other.indices) this.indices.push(i + from);
    for (const c of other.colors) this.colors.push(c);
    return this;
  }

  /** Planar trim and single-sided cloth or foliage, counter-clockwise. */
  panel(color: number, a: Point, b: Point, c: Point, d?: Point): this {
    this.color.setHex(color);
    this.face(a, b, c, d);
    return this;
  }

  private face(a: Point, b: Point, c: Point, d?: Point): void {
    const i = this.vertices.length / 3;
    this.vertices.push(...a, ...b, ...c);
    this.indices.push(i, i + 1, i + 2);
    if (d) {
      this.vertices.push(...d);
      this.indices.push(i, i + 2, i + 3);
    }
    const { r, g, b: blue } = this.color;
    for (let j = 0; j < (d ? 4 : 3); j++) this.colors.push(r, g, blue);
  }

  private connect(rings: Point[][]): void {
    const first = rings[0]!, last = rings[rings.length - 1]!;
    for (let k = 1; k < rings.length; k++) {
      const lo = rings[k - 1]!, hi = rings[k]!;
      for (let i = 0; i < lo.length; i++) {
        const j = (i + 1) % lo.length;
        this.face(lo[i]!, hi[i]!, hi[j]!, lo[j]!);
      }
    }
    for (let i = 1; i < first.length - 1; i++) {
      this.face(first[0]!, first[i]!, first[i + 1]!);
      this.face(last[0]!, last[i + 1]!, last[i]!);
    }
  }

  /** Chamfered horizontal cross-sections, bottom to top, with independent offsets. */
  loft(color: number, sections: Section[], cut = 0.24): this {
    this.color.setHex(color);
    this.connect(sections.map(([y, width, depth, x = 0, z = 0]) => {
      const u = width * 0.5, v = depth * 0.5;
      const a = u * (1 - cut * 2), b = v * (1 - cut * 2);
      return [
        [x - a, y, z - v], [x + a, y, z - v], [x + u, y, z - b], [x + u, y, z + b],
        [x + a, y, z + v], [x - a, y, z + v], [x - u, y, z + b], [x - u, y, z - b],
      ];
    }));
    return this;
  }

  box(color: number, x: number, y: number, z: number, w: number, h: number, d: number,
    bevel = 0, rx = 0, ry = 0, rz = 0): this {
    const from = this.vertices.length;
    const r = Math.min(w * 0.42, h * 0.42, d * 0.42, bevel);
    if (r > 0) {
      this.loft(color, [
        [-h / 2, w - r, d - r], [-h / 2 + r, w, d],
        [h / 2 - r, w, d], [h / 2, w - r, d - r],
      ], Math.min(0.25, r / Math.min(w, d)));
    } else {
      this.color.setHex(color);
      const a = w * 0.5, b = h * 0.5, c = d * 0.5;
      this.connect([[[-a, -b, -c], [a, -b, -c], [a, -b, c], [-a, -b, c]],
        [[-a, b, -c], [a, b, -c], [a, b, c], [-a, b, c]]]);
    }
    const v = new THREE.Vector3(), q = new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz));
    for (let i = from; i < this.vertices.length; i += 3) {
      v.fromArray(this.vertices, i).applyQuaternion(q);
      this.vertices[i] = v.x + x;
      this.vertices[i + 1] = v.y + y;
      this.vertices[i + 2] = v.z + z;
    }
    return this;
  }

  tube(color: number, from: Point, to: Point, radius: number, tip = radius, sides = 8): this {
    this.color.setHex(color);
    const a = new THREE.Vector3(...from), b = new THREE.Vector3(...to);
    const axis = b.clone().sub(a).normalize();
    const u = (Math.abs(axis.x) > 0.95 ? new THREE.Vector3(0, 0, 1) : new THREE.Vector3(1, 0, 0));
    u.addScaledVector(axis, -u.dot(axis)).normalize();
    const v = new THREE.Vector3().crossVectors(u, axis);
    const start: Point[] = [], end: Point[] = [];
    for (let i = 0; i < sides; i++) {
      const angle = (2 * i + 1) * Math.PI / sides;
      const dir = u.clone().multiplyScalar(Math.cos(angle)).addScaledVector(v, Math.sin(angle));
      start.push([a.x + radius * dir.x, a.y + radius * dir.y, a.z + radius * dir.z]);
      end.push([b.x + tip * dir.x, b.y + tip * dir.y, b.z + tip * dir.z]);
    }
    this.connect([start, end]);
    return this;
  }

  /** Extrude a convex plate with a hand-drawn XY profile facing forward. */
  plate(color: number, z: number, depth: number, outline: [number, number][]): this {
    this.color.setHex(color);
    let area = 0;
    for (let i = 0; i < outline.length; i++) {
      const a = outline[i]!, b = outline[(i + 1) % outline.length]!;
      area += a[0] * b[1] - a[1] * b[0];
    }
    if (area > 0) outline.reverse();
    this.connect([outline.map(([x, y]) => [x, y, z - depth]), outline.map(([x, y]) => [x, y, z])]);
    return this;
  }

  geometry(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.vertices, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.colors, 3));
    g.setIndex(this.indices);
    g.computeVertexNormals();
    g.computeBoundingSphere();
    return g;
  }

  attach(parent: THREE.Object3D, material: THREE.Material, name = ''): THREE.Mesh {
    const mesh = new THREE.Mesh(this.geometry(), material);
    mesh.name = name;
    parent.add(mesh);
    return mesh;
  }
}

/** How a surface takes the light, from wool to polished gold. */
export const CLOTH = 0, SKIN = 0.16, RUBBER = 0.3, LEATHER = 0.42, ARMOR = 0.6, METAL = 1;

/** Facets that also remember a finish per vertex, so skin, cotton, leather and
 * gold share one material and one draw call. */
export class Fabric extends Facets {
  private readonly gloss: number[] = [];
  private finish: number;

  constructor(finish = CLOTH) {
    super();
    this.finish = finish;
  }

  /** Applies to everything added after it. */
  as(finish: number): this {
    this.settle();
    this.finish = finish;
    return this;
  }

  private settle(): void {
    const want = this.vertices.length / 3;
    while (this.gloss.length < want) this.gloss.push(this.finish);
  }

  override add(other: Facets, at?: THREE.Matrix4): this {
    this.settle();
    super.add(other, at);
    if (other instanceof Fabric) {
      other.settle();
      for (const g of other.gloss) this.gloss.push(g);
    }
    return this;
  }

  override geometry(): THREE.BufferGeometry {
    this.settle();
    const g = super.geometry();
    g.setAttribute('gloss', new THREE.Float32BufferAttribute(this.gloss, 1));
    return g;
  }
}

export interface FabricMaterial extends THREE.MeshStandardMaterial {
  /** A rim of light in the team's colour, so sides read at a glance on any outfit. */
  readonly rim: { value: THREE.Vector4 };
}

export function fabric(): FabricMaterial {
  const material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, metalness: 1 }) as FabricMaterial;
  const rim = { value: new THREE.Vector4(0, 0, 0, 0) };
  Object.defineProperty(material, 'rim', { value: rim });
  material.customProgramCacheKey = () => 'fabric';
  material.onBeforeCompile = shader => {
    shader.uniforms.rim = rim;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float gloss;\nvarying float vGloss;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvGloss = gloss;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying float vGloss;\nuniform vec4 rim;')
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = mix(0.94, 0.27, vGloss);')
      // Without a reflection map a true metal goes black in shadow. Stop short of it.
      .replace('#include <metalnessmap_fragment>', 'float metalnessFactor = 0.52 * smoothstep(0.35, 1.0, vGloss);')
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        float edge = 1.0 - saturate(dot(normal, normalize(vViewPosition)));
        totalEmissiveRadiance += rim.rgb * rim.a * pow(edge, 2.2);`);
  };
  return material;
}
