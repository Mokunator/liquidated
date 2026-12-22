import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { Bot } from './bots.ts';
import {
  animateCharacter,
  CHARACTER_WORLD_SCALE,
  createCharacter,
  markLanding,
  type CharacterRig,
} from './character.ts';
import type { Brush, BrushKind, EnemyKind, WeaponId } from './types.ts';
import type { Cosmetics } from '../net/protocol.ts';
import { MAP_HALF } from './constants.ts';
import { applyViewportCss, isTouchDevice, mobilePixelRatio } from './mobile.ts';

function hash(x: number, y: number): number {
  const n = Math.sin(x * 127.1 + y * 311.7) * 43758.5453;
  return n - Math.floor(n);
}

let MAX_ANISO = 8;

function canvasTex(
  draw: (ctx: CanvasRenderingContext2D, size: number) => void,
  nearest = false,
  size = 256,
  clamp = false,
): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  draw(ctx, size);
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = clamp ? THREE.ClampToEdgeWrapping : THREE.RepeatWrapping;
  tex.wrapT = clamp ? THREE.ClampToEdgeWrapping : THREE.RepeatWrapping;
  tex.generateMipmaps = true;
  tex.magFilter = nearest ? THREE.NearestFilter : THREE.LinearFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = MAX_ANISO;
  tex.needsUpdate = true;
  return tex;
}

function makeGroundTexture(): THREE.CanvasTexture {
  return canvasTex((ctx, size) => {
    ctx.fillStyle = '#c2a36a';
    ctx.fillRect(0, 0, size, size);
    const tile = 48;
    for (let y = 0; y < size; y += tile) {
      for (let x = 0; x < size; x += tile) {
        const n = hash(x / tile, y / tile);
        ctx.fillStyle = n > 0.55 ? '#d0b27a' : n > 0.3 ? '#c4a46c' : '#b8945c';
        ctx.fillRect(x + 2, y + 2, tile - 4, tile - 4);
      }
    }
    ctx.fillStyle = 'rgba(92,68,36,0.18)';
    for (let p = 0; p < size; p += tile) {
      ctx.fillRect(p, 0, 2, size);
      ctx.fillRect(0, p, size, 2);
    }
  }, false, 2048, true);
}

function srgbVec(hex: number): THREE.Vector3 {
  return new THREE.Vector3(
    ((hex >> 16) & 255) / 255,
    ((hex >> 8) & 255) / 255,
    (hex & 255) / 255,
  );
}

function makeGroundMaterial(): THREE.MeshLambertMaterial {
  const mat = new THREE.MeshLambertMaterial({ map: makeGroundTexture(), color: 0xffffff });
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uLaneMid = { value: srgbVec(0xd8c48a) };
    shader.uniforms.uLaneA = { value: srgbVec(0xc4a46a) };
    shader.uniforms.uLaneB = { value: srgbVec(0x8ab4c0) };
    shader.uniforms.uLaneSpawn = { value: srgbVec(0xe0b15a) };
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vGroundWorld;')
      .replace(
        '#include <begin_vertex>',
        '#include <begin_vertex>\nvGroundWorld = (modelMatrix * vec4(transformed, 1.0)).xyz;',
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
varying vec3 vGroundWorld;
uniform vec3 uLaneMid;
uniform vec3 uLaneA;
uniform vec3 uLaneB;
uniform vec3 uLaneSpawn;
float laneCover(vec2 p, vec2 center, vec2 halfSize) {
  vec2 d = abs(p - center) - halfSize;
  float dist = length(max(d, 0.0)) + min(max(d.x, d.y), 0.0);
  float fw = max(fwidth(dist), 0.0001);
  return 1.0 - smoothstep(-fw, fw, dist);
}
vec3 linearToSrgb(vec3 c) {
  return mix(1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, c * 12.92, step(c, vec3(0.0031308)));
}
vec3 srgbToLinear(vec3 c) {
  return mix(pow((c + 0.055) / 1.055, vec3(2.4)), c / 12.92, step(c, vec3(0.04045)));
}
vec3 blendLane(vec3 base, vec3 laneSrgb, float cover) {
  return srgbToLinear(mix(linearToSrgb(base), laneSrgb, cover));
}`,
      )
      .replace(
        '#include <map_fragment>',
        `#include <map_fragment>
{
  vec2 gp = vGroundWorld.xz;
  float laneA = laneCover(gp, vec2(-340.0, 0.0), vec2(9.0, 340.0));
  float laneB = laneCover(gp, vec2(340.0, 0.0), vec2(9.0, 340.0));
  float spawn = laneCover(gp, vec2(0.0, -392.0), vec2(90.0, 5.0));
  float spawnB = laneCover(gp, vec2(0.0, 392.0), vec2(90.0, 5.0));
  diffuseColor.rgb = blendLane(diffuseColor.rgb, uLaneA, laneA * 0.66);
  diffuseColor.rgb = blendLane(diffuseColor.rgb, uLaneB, laneB * 0.66);
  diffuseColor.rgb = blendLane(diffuseColor.rgb, uLaneSpawn, spawn * 0.70);
  diffuseColor.rgb = blendLane(diffuseColor.rgb, vec3(1.0, 0.23, 0.29), spawnB * 0.62);
}`,
      );
  };
  mat.customProgramCacheKey = () => 'ground-lanes-v3';
  return mat;
}

function makeWallTexture(): THREE.CanvasTexture {
  return canvasTex((ctx, size) => {
    ctx.fillStyle = '#d2b07a';
    ctx.fillRect(0, 0, size, size);
    const bh = 28;
    const bw = 56;
    for (let y = 0; y < size; y += bh) {
      const offset = ((y / bh) | 0) % 2 === 0 ? 0 : bw / 2;
      for (let x = -bw; x < size + bw; x += bw) {
        const n = hash(x, y);
        ctx.fillStyle = n > 0.5 ? '#e0c08a' : '#c9a56e';
        ctx.fillRect(x + offset + 1, y + 1, bw - 2, bh - 2);
      }
    }
    ctx.fillStyle = 'rgba(110,78,40,0.22)';
    for (let y = 0; y < size; y += bh) ctx.fillRect(0, y, size, 2);
  });
}

function makeCrateTexture(): THREE.CanvasTexture {
  return canvasTex((ctx, size) => {
    ctx.fillStyle = '#8a6234';
    ctx.fillRect(0, 0, size, size);
    ctx.fillStyle = '#9a7040';
    for (let y = 8; y < size; y += 28) ctx.fillRect(6, y, size - 12, 22);
    ctx.strokeStyle = '#5a3c1c';
    ctx.lineWidth = 10;
    ctx.strokeRect(8, 8, size - 16, size - 16);
    ctx.beginPath();
    ctx.moveTo(16, 16);
    ctx.lineTo(size - 16, size - 16);
    ctx.moveTo(size - 16, 16);
    ctx.lineTo(16, size - 16);
    ctx.stroke();
    ctx.fillStyle = '#c4a46a';
    ctx.fillRect(10, 10, 10, 10);
    ctx.fillRect(size - 20, 10, 10, 10);
    ctx.fillRect(10, size - 20, 10, 10);
    ctx.fillRect(size - 20, size - 20, 10, 10);
  }, true);
}

function makeMetalTexture(): THREE.CanvasTexture {
  return canvasTex((ctx, size) => {
    ctx.fillStyle = '#7b8b96';
    ctx.fillRect(0, 0, size, size);
    for (let x = 0; x < size; x += 10) {
      ctx.fillStyle = x % 20 === 0 ? '#93a3ae' : '#687680';
      ctx.fillRect(x, 0, 8, size);
    }
    ctx.fillStyle = 'rgba(20,24,28,0.35)';
    ctx.fillRect(0, 0, size, 10);
    ctx.fillRect(0, size - 10, size, 10);
    ctx.fillStyle = '#c4a15a';
    ctx.fillRect(0, 18, size, 4);
  });
}

function makeSiteTexture(base: string, accent: string): THREE.CanvasTexture {
  return canvasTex((ctx, size) => {
    ctx.fillStyle = base;
    ctx.fillRect(0, 0, size, size);
    ctx.strokeStyle = accent;
    ctx.lineWidth = 10;
    ctx.strokeRect(12, 12, size - 24, size - 24);
  }, false, 256);
}

function makeTrimTexture(): THREE.CanvasTexture {
  return canvasTex((ctx, size) => {
    ctx.fillStyle = '#8a8174';
    ctx.fillRect(0, 0, size, size);
    ctx.fillStyle = '#a39888';
    ctx.fillRect(0, 0, size, 18);
    ctx.fillRect(0, size - 18, size, 18);
    ctx.fillStyle = 'rgba(60,52,42,0.18)';
    for (let y = 24; y < size; y += 32) ctx.fillRect(0, y, size, 2);
  });
}

function makeRampTexture(): THREE.CanvasTexture {
  return canvasTex((ctx, size) => {
    ctx.fillStyle = '#7a7468';
    ctx.fillRect(0, 0, size, size);
    ctx.fillStyle = '#6a645a';
    for (let y = 0; y < size; y += 32) ctx.fillRect(0, y, size, 6);
  });
}

function scaleBoxUVs(geo: THREE.BufferGeometry, w: number, h: number, d: number, unit: number): void {
  const uv = geo.getAttribute('uv') as THREE.BufferAttribute;
  const faces: Array<[number, number]> = [
    [d, h],
    [d, h],
    [w, d],
    [w, d],
    [w, h],
    [w, h],
  ];
  for (let f = 0; f < 6; f++) {
    const [su, sv] = faces[f]!;
    for (let i = 0; i < 4; i++) {
      const idx = f * 4 + i;
      uv.setXY(idx, uv.getX(idx) * (su / unit), uv.getY(idx) * (sv / unit));
    }
  }
  uv.needsUpdate = true;
}

function brushGeometry(b: Brush): THREE.BufferGeometry {
  const w = Math.max(0.1, b.maxx - b.minx);
  const embed = b.kind !== 'floor' && b.miny <= 0.001 ? 1.4 : 0;
  const miny = b.miny - embed;
  const h = Math.max(0.1, b.maxy - miny);
  const d = Math.max(0.1, b.maxz - b.minz);
  const g = new THREE.BoxGeometry(w, h, d);
  scaleBoxUVs(g, w, h, d, 48);
  const sink = b.kind === 'floor' ? 0.12 : 0;
  g.translate((b.minx + b.maxx) * 0.5, (miny + b.maxy) * 0.5 - sink, (b.minz + b.maxz) * 0.5);
  return g;
}

const GROUND_DECAL_Y = 0.015;

function groundDecalMaterial(color: number, opacity: number): THREE.MeshBasicMaterial {
  return new THREE.MeshBasicMaterial({
    color,
    transparent: true,
    opacity,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -4,
    polygonOffsetUnits: -4,
  });
}

export class Renderer {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  readonly camera: THREE.PerspectiveCamera;
  readonly canvas: HTMLCanvasElement;
  botMeshes: THREE.Group[] = [];
  botRigs: CharacterRig[] = [];
  botShadows: THREE.Mesh[] = [];
  crateShadows: THREE.Mesh[] = [];
  playerShadow: THREE.Mesh;
  dust: THREE.Points | null = null;
  extractZone: THREE.Mesh | null = null;
  sun: THREE.DirectionalLight;
  private dustPhase = 0;
  private mapRoot = new THREE.Group();
  private demoMap = false;

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    const touch = isTouchDevice();
    this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: !touch,
      powerPreference: 'high-performance',
      alpha: false,
      stencil: false,
      logarithmicDepthBuffer: false,
    });
    this.renderer.setPixelRatio(mobilePixelRatio());
    const boot = applyViewportCss();
    this.renderer.setSize(boot.w, boot.h, false);
    this.canvas.style.width = `${boot.w}px`;
    this.canvas.style.height = `${boot.h}px`;
    MAX_ANISO = this.renderer.capabilities.getMaxAnisotropy();
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.shadowMap.enabled = !touch;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.autoClear = false;
    this.renderer.toneMapping = touch ? THREE.LinearToneMapping : THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.18;

    this.camera = new THREE.PerspectiveCamera(90, boot.w / boot.h, 2, 4200);
    this.scene.background = new THREE.Color(0x87ceeb);
    this.scene.fog = new THREE.Fog(0xd7ebf7, 1400, 3400);

    const ambient = new THREE.AmbientLight(0xfff1d2, 0.38);
    this.scene.add(ambient);
    const hemi = new THREE.HemisphereLight(0x87ceeb, 0x8b7355, 1.12);
    this.scene.add(hemi);
    this.sun = new THREE.DirectionalLight(0xfff4dc, 2.35);
    this.sun.position.set(480, 920, -240);
    this.sun.castShadow = !isTouchDevice();
    const shadowRes = isTouchDevice() ? 512 : 2048;
    this.sun.shadow.mapSize.set(shadowRes, shadowRes);
    this.sun.shadow.camera.near = 50;
    this.sun.shadow.camera.far = 2400;
    this.sun.shadow.camera.left = -1400;
    this.sun.shadow.camera.right = 1400;
    this.sun.shadow.camera.top = 1400;
    this.sun.shadow.camera.bottom = -1400;
    this.sun.shadow.bias = -0.0008;
    this.sun.shadow.normalBias = 0.08;
    this.sun.shadow.intensity = 0.46;
    this.scene.add(this.sun);
    this.scene.add(this.sun.target);
    this.scene.add(this.mapRoot);
    const fill = new THREE.DirectionalLight(0xb9c7d6, 0.38);
    fill.position.set(-500, 400, 300);
    this.scene.add(fill);
    const rim = new THREE.DirectionalLight(0xffc48a, 0.62);
    rim.position.set(-280, 220, 640);
    this.scene.add(rim);
    this.playerShadow = new THREE.Mesh(new THREE.CircleGeometry(15, 12), groundDecalMaterial(0x000000, 0.3));
    this.playerShadow.renderOrder = 1;
    this.playerShadow.rotation.x = -Math.PI / 2;
    this.scene.add(this.playerShadow);
  }

  syncPlayerShadow(x: number, y: number, z: number, visible: boolean): void {
    this.playerShadow.visible = visible;
    this.playerShadow.position.set(x, y + GROUND_DECAL_Y, z);
  }

  rebuildMap(brushes: readonly Brush[], demo = false): void {
    this.clearMap();
    this.demoMap = demo;
    this.buildMap(brushes);
  }

  buildMap(brushes: readonly Brush[]): void {
    const byKind = new Map<BrushKind, THREE.BufferGeometry[]>();
    for (const b of brushes) {
      if (b.kind === 'floor') continue;
      const list = byKind.get(b.kind) ?? [];
      list.push(brushGeometry(b));
      byKind.set(b.kind, list);
    }

    const textures: Record<BrushKind, THREE.CanvasTexture> = {
      floor: makeGroundTexture(),
      wall: makeWallTexture(),
      crate: makeCrateTexture(),
      metal: makeMetalTexture(),
      siteA: makeSiteTexture('#8a6840', '#e0b15a'),
      siteB: makeSiteTexture('#3d6270', '#7ec8d8'),
      trim: makeTrimTexture(),
      ramp: makeRampTexture(),
    };

    for (const [kind, geos] of byKind) {
      const merged = mergeGeometries(geos, false);
      for (const g of geos) g.dispose();
      if (!merged) continue;
      const mat = new THREE.MeshLambertMaterial({
        map: textures[kind],
        color: 0xffffff,
        polygonOffset: kind === 'floor',
        polygonOffsetFactor: kind === 'floor' ? 1 : 0,
        polygonOffsetUnits: kind === 'floor' ? 1 : 0,
      });
      const mesh = new THREE.Mesh(merged, mat);
      mesh.castShadow = kind !== 'floor';
      mesh.receiveShadow = true;
      this.mapRoot.add(mesh);
    }

    const ground = new THREE.Mesh(
      new THREE.PlaneGeometry(MAP_HALF * 2, MAP_HALF * 2, 96, 96),
      makeGroundMaterial(),
    );
    ground.rotation.x = -Math.PI / 2;
    ground.position.y = -0.4;
    ground.receiveShadow = false;
    this.mapRoot.add(ground);

    const emeraldPad = makeSiteLabel('E', '#00e676');
    emeraldPad.position.set(0, GROUND_DECAL_Y, this.demoMap ? -460 : -500);
    const crimsonPad = makeSiteLabel('C', '#ff3b4a');
    crimsonPad.position.set(0, GROUND_DECAL_Y, this.demoMap ? 460 : 500);
    this.mapRoot.add(emeraldPad, crimsonPad);
    this.extractZone = makeExtractZone();
    this.extractZone.visible = false;
    this.mapRoot.add(this.extractZone);
    this.buildDressing(brushes);
  }

  private clearMap(): void {
    this.crateShadows = [];
    this.dust = null;
    this.extractZone = null;
    while (this.mapRoot.children.length > 0) {
      const child = this.mapRoot.children[0]!;
      this.mapRoot.remove(child);
      child.traverse((node) => {
        const mesh = node as THREE.Mesh;
        if (mesh.geometry) mesh.geometry.dispose();
        const mat = mesh.material;
        if (Array.isArray(mat)) mat.forEach((m) => m.dispose());
        else if (mat) mat.dispose();
      });
    }
  }

  setExtractVisible(v: boolean): void {
    if (this.extractZone) this.extractZone.visible = v;
  }

  private buildDressing(brushes: readonly Brush[]): void {
    const trimMat = new THREE.MeshLambertMaterial({ color: 0x6e675c });
    const steelMat = new THREE.MeshLambertMaterial({ color: 0x5c6770 });
    const bagMat = new THREE.MeshLambertMaterial({ color: 0x8a7a52 });
    const drumMat = new THREE.MeshLambertMaterial({ color: 0x6a3a28 });
    const shadowMat = groundDecalMaterial(0x000000, 0.32);

    const addBox = (
      w: number,
      h: number,
      d: number,
      mat: THREE.Material,
      x: number,
      y: number,
      z: number,
      shadow = true,
    ): THREE.Mesh => {
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
      mesh.position.set(x, y, z);
      mesh.castShadow = shadow;
      mesh.receiveShadow = true;
      this.mapRoot.add(mesh);
      return mesh;
    };

    if (this.demoMap) {
      this.demoMap = false;
    }

    {
      const skyDome = new THREE.Mesh(
        new THREE.SphereGeometry(2400, 20, 12),
        new THREE.MeshBasicMaterial({ color: 0x87ceeb, side: THREE.BackSide, fog: false }),
      );
      this.mapRoot.add(skyDome);
      const cloudMat = new THREE.MeshBasicMaterial({ color: 0xf4f7fb, transparent: true, opacity: 0.55, depthWrite: false });
      for (let i = 0; i < 7; i++) {
        const cloud = new THREE.Mesh(new THREE.SphereGeometry(70 + (i % 3) * 18, 8, 6), cloudMat);
        cloud.position.set(-700 + i * 220, 420 + (i % 2) * 40, -200 + (i % 3) * 180);
        cloud.scale.set(1.8, 0.35, 1.1);
        this.mapRoot.add(cloud);
      }
      const terrace = new THREE.MeshLambertMaterial({ color: 0xd8b888 });
      const skyline: Array<[number, number, number, number]> = [
        [-560, 160, 90, 140],
        [-300, 210, 80, 150],
        [-40, 150, 100, 160],
        [230, 190, 86, 150],
        [500, 170, 92, 140],
      ];
      for (const [x, h, w, d] of skyline) {
        addBox(w, h, d, terrace, x, h * 0.5, MAP_HALF + 240, false);
        addBox(w * 0.82, h * 0.72, d * 0.82, terrace, x + 28, h * 0.36, -MAP_HALF - 250, false);
      }
      const towerMat = new THREE.MeshLambertMaterial({ color: 0x8a8174 });
      addBox(10, 220, 10, towerMat, -620, 110, MAP_HALF + 180, false);
      addBox(10, 200, 10, towerMat, 640, 100, -MAP_HALF - 190, false);
      const palmTrunk = new THREE.MeshLambertMaterial({ color: 0x8a6234 });
      const palmLeaf = new THREE.MeshLambertMaterial({ color: 0x3f7a3a });
      const palms: Array<[number, number]> = [
        [-700, 520],
        [710, 480],
        [-680, -540],
        [690, -500],
      ];
      for (const [x, z] of palms) {
        const trunk = new THREE.Mesh(new THREE.CylinderGeometry(6, 8, 90, 6), palmTrunk);
        trunk.position.set(x, 45, z);
        this.mapRoot.add(trunk);
        const crown = new THREE.Mesh(new THREE.ConeGeometry(34, 28, 6), palmLeaf);
        crown.position.set(x, 100, z);
        this.mapRoot.add(crown);
      }
      this.mapRoot.add(makeGlowSign('A SITE ->', '#c45a28', 300, 92, -40, Math.PI / 2));
      this.mapRoot.add(makeGlowSign('B SITE ->', '#2f6f9a', -300, 92, -40, -Math.PI / 2));
      this.mapRoot.add(makeGlowSign('MID', '#8a5a28', 0, 120, -150, 0));
    }

    addBox(220, 8, 8, trimMat, 0, 3.2, -612, false);
    addBox(220, 8, 8, trimMat, 0, 3.2, 612, false);
    addBox(8, 8, 1240, trimMat, -612, 3.2, 0, false);
    addBox(8, 8, 1240, trimMat, 612, 3.2, 0, false);
    addBox(8, 7, 220, trimMat, -100, 2.6, -280, false);
    addBox(8, 7, 220, trimMat, 100, 2.6, -280, false);
    addBox(8, 7, 220, trimMat, -100, 2.6, 280, false);
    addBox(8, 7, 220, trimMat, 100, 2.6, 280, false);

    const pillars: Array<[number, number]> = [
      [-600, -600],
      [600, -600],
      [-600, 600],
      [600, 600],
      [-128, -392],
      [128, -392],
      [-128, 392],
      [128, 392],
    ];
    for (const [x, z] of pillars) addBox(18, 176, 18, trimMat, x, 88, z);

    addBox(220, 8, 10, steelMat, 0, 92, -70);
    addBox(220, 8, 10, steelMat, 0, 92, 70);
    addBox(10, 8, 140, steelMat, -110, 92, 0);
    addBox(10, 8, 140, steelMat, 110, 92, 0);
    addBox(6, 64, 6, steelMat, -110, 48, -70);
    addBox(6, 64, 6, steelMat, 110, 48, -70);
    addBox(6, 64, 6, steelMat, -110, 48, 70);
    addBox(6, 64, 6, steelMat, 110, 48, 70);

    addBox(1280, 16, 14, trimMat, 0, 204, -632, false);
    addBox(1280, 16, 14, trimMat, 0, 204, 632, false);
    addBox(14, 16, 1280, trimMat, -632, 204, 0, false);
    addBox(14, 16, 1280, trimMat, 632, 204, 0, false);


    const drumGeo = new THREE.CylinderGeometry(11, 11, 28, 10);
    const drums: Array<[number, number, number]> = [
      [-150, 14, -540],
      [150, 14, -540],
      [-150, 14, 540],
      [150, 14, 540],
      [-340, 14, 40],
      [340, 14, -40],
    ];
    for (const [x, y, z] of drums) {
      const drum = new THREE.Mesh(drumGeo, drumMat);
      drum.position.set(x, y, z);
      drum.castShadow = true;
      drum.receiveShadow = true;
      this.mapRoot.add(drum);
    }
    addBox(54, 14, 18, bagMat, -70, 7, -250);
    addBox(54, 14, 18, bagMat, 70, 7, 250);
    addBox(18, 14, 48, bagMat, -340, 7, 20);
    addBox(18, 14, 48, bagMat, 340, 7, -20);

    this.mapRoot.add(makeGlowSign('← B ALLEY', '#2f6f9a', -180, 70, -360, 0));
    this.mapRoot.add(makeGlowSign('A TERRACE →', '#c45a28', 180, 70, -360, 0));

    const shadowGeo = new THREE.CircleGeometry(1, 12);
    for (const b of brushes) {
      if (b.kind !== 'crate' && b.kind !== 'metal') continue;
      const sx = (b.maxx - b.minx) * 0.62;
      const sz = (b.maxz - b.minz) * 0.62;
      const shadow = new THREE.Mesh(shadowGeo, shadowMat);
      shadow.rotation.x = -Math.PI / 2;
      shadow.scale.set(sx, sz, 1);
      shadow.position.set((b.minx + b.maxx) * 0.5, b.miny + GROUND_DECAL_Y, (b.minz + b.maxz) * 0.5);
      shadow.renderOrder = 1;
      this.mapRoot.add(shadow);
      this.crateShadows.push(shadow);
    }

    const dustCount = 90;
    const positions = new Float32Array(dustCount * 3);
    for (let i = 0; i < dustCount; i++) {
      positions[i * 3] = (hash(i, 2) - 0.5) * 1100;
      positions[i * 3 + 1] = 20 + hash(i, 5) * 160;
      positions[i * 3 + 2] = (hash(i, 9) - 0.5) * 1100;
    }
    const dustGeo = new THREE.BufferGeometry();
    dustGeo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    this.dust = new THREE.Points(
      dustGeo,
      new THREE.PointsMaterial({
        color: 0xfff1c8,
        size: 2.4,
        transparent: true,
        opacity: 0.42,
        depthWrite: false,
      }),
    );
    this.mapRoot.add(this.dust);
  }

  updateAtmosphere(dt: number, px: number, pz: number): void {
    if (!this.dust) return;
    this.dustPhase += dt;
    const attr = this.dust.geometry.getAttribute('position') as THREE.BufferAttribute;
    for (let i = 0; i < attr.count; i++) {
      let x = attr.getX(i) + Math.sin(this.dustPhase * 0.4 + i) * 4 * dt;
      let y = attr.getY(i) + Math.sin(this.dustPhase * 0.7 + i * 0.3) * 6 * dt;
      let z = attr.getZ(i) + Math.cos(this.dustPhase * 0.35 + i) * 4 * dt;
      if (x - px > 550) x -= 1100;
      if (px - x > 550) x += 1100;
      if (z - pz > 550) z -= 1100;
      if (pz - z > 550) z += 1100;
      if (y > 190) y = 18;
      attr.setXYZ(i, x, y, z);
    }
    attr.needsUpdate = true;
  }

  spawnBots(count: number): void {
    for (let i = 0; i < count; i++) {
      const rig = createCharacter(i < 3 ? 0 : 1, i % 3 === 2 ? 'rifle' : 'rifle');
      rig.root.scale.setScalar(CHARACTER_WORLD_SCALE);
      rig.root.userData.lookKey = `${i < 3 ? 0 : 1}:${i < 3 ? 'emerald' : 'crimson'}:obsidian:helmet`;
      this.scene.add(rig.root);
      this.botMeshes.push(rig.root);
      this.botRigs.push(rig);
      const shadow = new THREE.Mesh(new THREE.CircleGeometry(16, 12), groundDecalMaterial(0x000000, 0.34));
      shadow.rotation.x = -Math.PI / 2;
      shadow.renderOrder = 1;
      this.scene.add(shadow);
      this.botShadows.push(shadow);
    }
  }

  syncBots(bots: readonly Bot[], alpha: number, dt: number, hideId = -1): void {
    for (let i = 0; i < bots.length; i++) {
      const bot = bots[i]!;
      const mesh = this.botMeshes[i]!;
      const rig = this.botRigs[i]!;
      const x = bot.prevPos.x + (bot.pos.x - bot.prevPos.x) * alpha;
      const y = bot.prevPos.y + (bot.pos.y - bot.prevPos.y) * alpha;
      const z = bot.prevPos.z + (bot.pos.z - bot.prevPos.z) * alpha;
      mesh.position.set(x, y, z);
      mesh.rotation.y = bot.yaw + Math.PI;
      const dying = bot.active && !bot.alive && bot.deathTime < 1.4;
      mesh.visible = bot.active && (bot.alive || dying) && bot.id !== hideId;
      mesh.rotation.x = 0;
      const speed = Math.hypot(bot.vel.x, bot.vel.z);
      const rx = Math.cos(bot.yaw);
      const rz = -Math.sin(bot.yaw);
      const strafe = bot.vel.x * rx + bot.vel.z * rz;
      if (bot.landed) markLanding(rig);
      animateCharacter(
        rig,
        speed,
        bot.onGround,
        dt,
        bot.state === 'engage' || bot.state === 'hold',
        strafe,
        bot.pitch,
        bot.vel.y,
        0,
        dying ? bot.deathTime : 0,
      );
      const shadow = this.botShadows[i]!;
      shadow.visible = mesh.visible && bot.id !== hideId;
      shadow.position.set(x, y + GROUND_DECAL_Y, z);
      this.updateHitFlash(rig, dt);
    }
  }

  setEnemyLook(id: number, kind: EnemyKind): void {
    const current = this.botRigs[id];
    if (!current) return;
    const scale =
      kind === 'scalper' ? CHARACTER_WORLD_SCALE * 0.78 : kind === 'bruiser' ? CHARACTER_WORLD_SCALE * 1.12 : kind === 'maker' ? CHARACTER_WORLD_SCALE * 1.45 : CHARACTER_WORLD_SCALE;
    const cosmetics: Cosmetics =
      kind === 'sniper'
        ? { visor: 'crimson', armor: 'obsidian', headgear: 'hood' }
        : kind === 'bruiser'
          ? { visor: 'gold', armor: 'carbon', headgear: 'helmet' }
          : kind === 'maker'
            ? { visor: 'gold', armor: 'obsidian', headgear: 'cyber' }
            : { visor: 'crimson', armor: 'carbon', headgear: 'cyber' };
    const key = `enemy:${kind}`;
    if (current.root.userData.lookKey === key) {
      current.root.scale.setScalar(scale);
      return;
    }
    this.scene.remove(current.root);
    const rig = createCharacter(1, kind === 'scalper' ? 'knife' : kind === 'sniper' ? 'rail' : 'rifle', undefined, cosmetics);
    rig.root.scale.setScalar(scale);
    rig.root.userData.lookKey = key;
    this.scene.add(rig.root);
    this.botMeshes[id] = rig.root;
    this.botRigs[id] = rig;
  }

  setFighterLook(id: number, teamEmerald: boolean, cosmetics: Cosmetics, weapon: WeaponId = 'rifle'): void {
    const current = this.botRigs[id];
    if (!current) return;
    const key = `${teamEmerald ? 0 : 1}:${cosmetics.visor}:${cosmetics.armor}:${cosmetics.headgear}:${weapon}`;
    if (current.root.userData.lookKey === key) return;
    this.scene.remove(current.root);
    const rig = createCharacter(teamEmerald ? 0 : 1, weapon, undefined, cosmetics);
    rig.root.scale.setScalar(CHARACTER_WORLD_SCALE);
    rig.root.userData.lookKey = key;
    this.scene.add(rig.root);
    this.botMeshes[id] = rig.root;
    this.botRigs[id] = rig;
  }

  flashBot(id: number, headshot: boolean): void {
    const rig = this.botRigs[id];
    if (rig) rig.hitFlash = 0.06;
    if (rig) rig.hitHead = headshot;
  }

  private updateHitFlash(rig: CharacterRig, dt: number): void {
    if (rig.hitFlash <= 0) return;
    rig.hitFlash = Math.max(0, rig.hitFlash - dt);
    const on = rig.hitFlash > 0;
    rig.root.traverse((obj) => {
      const mesh = obj as THREE.Mesh;
      const mat = mesh.material as THREE.MeshStandardMaterial | undefined;
      if (!mat || !('emissive' in mat)) return;
      if (on) {
        mat.emissive.setHex(rig.hitHead ? 0xfff2d0 : 0xff6a5a);
        mat.emissiveIntensity = 0.85;
      } else {
        mat.emissive.setHex(0x000000);
        mat.emissiveIntensity = 0;
      }
    });
  }

  resize(): void {
    const { w, h } = applyViewportCss();
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setPixelRatio(mobilePixelRatio());
    this.renderer.setSize(w, h, false);
    this.canvas.style.width = `${w}px`;
    this.canvas.style.height = `${h}px`;
  }

  render(viewScene: THREE.Scene, viewCam: THREE.Camera, showViewmodel = true): void {
    this.renderer.clear();
    this.renderer.render(this.scene, this.camera);
    if (!showViewmodel) return;
    this.renderer.clearDepth();
    this.renderer.render(viewScene, viewCam);
  }

  renderLobby(lobbyScene: THREE.Scene, lobbyCam: THREE.Camera): void {
    this.renderer.clear();
    this.renderer.render(lobbyScene, lobbyCam);
  }
}

function makeGlowSign(text: string, color: string, x: number, y: number, z: number, yaw: number): THREE.Mesh {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 64;
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, 256, 64);
  ctx.fillStyle = 'rgba(8,10,12,0.55)';
  ctx.fillRect(0, 0, 256, 64);
  ctx.fillStyle = color;
  ctx.font = 'bold 36px sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.shadowColor = color;
  ctx.shadowBlur = 12;
  ctx.fillText(text, 128, 34);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  const mat = new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false });
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(90, 22), mat);
  mesh.position.set(x, y, z);
  mesh.rotation.y = yaw;
  return mesh;
}

function makeExtractZone(): THREE.Mesh {
  const mesh = new THREE.Mesh(
    new THREE.RingGeometry(70, 92, 28),
    new THREE.MeshBasicMaterial({
      color: 0x7dffb0,
      transparent: true,
      opacity: 0.7,
      side: THREE.DoubleSide,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -4,
      polygonOffsetUnits: -4,
    }),
  );
  mesh.rotation.x = -Math.PI / 2;
  mesh.position.set(0, GROUND_DECAL_Y, -1040);
  mesh.renderOrder = 1;
  mesh.visible = false;
  return mesh;
}

function makeSiteLabel(text: string, color: string): THREE.Mesh {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, 128, 128);
  ctx.fillStyle = color;
  ctx.font = 'bold 96px sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, 64, 70);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  const mat = new THREE.MeshBasicMaterial({
    map: tex,
    transparent: true,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -4,
    polygonOffsetUnits: -4,
  });
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(80, 80), mat);
  mesh.rotation.x = -Math.PI / 2;
  mesh.renderOrder = 1;
  return mesh;
}
