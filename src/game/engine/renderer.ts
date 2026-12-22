import * as THREE from 'three';
import type { Bot } from '../entities/bots.ts';
import { ThreatSignals } from '../entities/telegraphs.ts';
import {
  animateCharacter,
  CHARACTER_WORLD_SCALE,
  createCharacter,
  markLanding,
  type CharacterRig,
} from '../entities/character.ts';
import type { EnemyKind } from '../types.ts';
import type { Cosmetics } from '../../net/protocol.ts';
import type { Arena, ArenaId } from '../maps/map.ts';
import { buildScenery, GROUND_DECAL_Y } from '../maps/scenery.ts';
import { applyViewportCss, isTouchDevice, mobilePixelRatio } from './mobile.ts';
import { disposeTree } from './resources.ts';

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
  botRigs: CharacterRig[] = [];
  private signals: ThreatSignals[] = [];
  botShadows: THREE.Mesh[] = [];

  playerShadow: THREE.Mesh;
  sun: THREE.DirectionalLight;

  private readonly maps = new Map<ArenaId, THREE.Group>();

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
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.autoClear = false;
    this.renderer.info.autoReset = false;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.05;

    this.camera = new THREE.PerspectiveCamera(90, boot.w / boot.h, 1.35, 6400);
    this.scene.background = new THREE.Color(0x87ceeb);
    this.scene.fog = new THREE.Fog(0xdee5f4, 800, 3500);

    const ambient = new THREE.AmbientLight(0xfff4de, 0.24);
    this.scene.add(ambient);
    const hemi = new THREE.HemisphereLight(0xa6caff, 0xe2b691, 1.39);
    this.scene.add(hemi);
    this.sun = new THREE.DirectionalLight(0xffdda5, 3.56);
    this.sun.position.set(1010, 1040, -610);
    this.sun.castShadow = true;
    this.sun.shadow.autoUpdate = false;
    const shadowRes = touch ? 1024 : 2048;
    this.sun.shadow.mapSize.set(shadowRes, shadowRes);
    this.sun.shadow.camera.near = 50;
    this.sun.shadow.camera.far = 3000;
    this.sun.shadow.camera.left = -960;
    this.sun.shadow.camera.right = 960;
    this.sun.shadow.camera.top = 960;
    this.sun.shadow.camera.bottom = -960;
    this.sun.shadow.bias = -0.00018;
    this.sun.shadow.normalBias = 0.43;
    this.sun.shadow.intensity = 0.98;
    this.scene.add(this.sun);
    this.scene.add(this.sun.target);
    const fill = new THREE.DirectionalLight(0xafc8ff, 0.55);
    fill.position.set(-500, 400, 300);
    this.scene.add(fill);
    const rim = new THREE.DirectionalLight(0xffcc9e, 0.36);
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

  buildMaps(arenas: Record<ArenaId, Arena>, selected: Arena): void {
    const anisotropy = this.renderer.capabilities.getMaxAnisotropy();
    for (const arena of Object.values(arenas)) {
      const root = buildScenery(arena, anisotropy);
      this.maps.set(arena.id, root);
      this.scene.add(root);
    }
    this.selectMap(selected);
  }

  selectMap(arena: Arena): void {
    for (const [id, root] of this.maps) root.visible = id === arena.id;
    this.scene.fog = arena.id === 'mirage' ? new THREE.Fog(0xffe5cf, 770, 2900) : new THREE.Fog(0xc2d9f1, 580, 3080);
    this.sun.shadow.needsUpdate = true;
  }

  prepare(lobby: THREE.Scene, lobbyCamera: THREE.Camera, view: THREE.Scene, viewCamera: THREE.Camera): void {
    const gl = this.renderer;
    const max = gl.capabilities.getMaxAnisotropy();
    const uploaded = new Set<THREE.Texture>();
    for (const scene of [lobby, view, this.scene]) {
      scene.traverse(obj => {
        const map = (obj as THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>).material?.map;
        if (!map || uploaded.has(map)) return;
        uploaded.add(map);
        map.anisotropy = max;
        gl.initTexture(map);
      });
    }
    // compile() alone leaves vertex uploads, first-use linking and the platform
    // draw pipeline until a material is actually drawn (including at first fire).
    // Exercise hidden rigs, effects, both maps and every gun in the real display
    // format, but rasterize only a few pixels before presenting the lobby.
    const hidden: THREE.Object3D[] = [], culled: THREE.Object3D[] = [];
    const viewport = gl.getViewport(new THREE.Vector4());
    const expose = (node: THREE.Object3D) => {
      if (!node.visible) { hidden.push(node); node.visible = true; }
      if (node.frustumCulled) { culled.push(node); node.frustumCulled = false; }
    };
    this.scene.traverse(expose);
    view.traverse(expose);
    try {
      gl.setViewport(0, 0, 4, 4);
      gl.render(this.scene, this.camera);
      gl.clearDepth();
      gl.render(view, viewCamera);
    } finally {
      for (const node of hidden) node.visible = false;
      for (const node of culled) node.frustumCulled = true;
      gl.setViewport(viewport);
      // The warm-up drew both arenas. Bake only the selected arena's shadows.
      this.sun.shadow.needsUpdate = true;
    }
    this.renderLobby(lobby, lobbyCamera);
  }

  spawnBots(bots: readonly Bot[]): void {
    for (const bot of bots) {
      const rig = createCharacter(bot.id, bot.weapon, undefined, this.enemyLook(bot.kind), bot.kind);
      rig.root.scale.setScalar(CHARACTER_WORLD_SCALE * bot.height / 72);
      rig.root.visible = false;
      this.signals.push(new ThreatSignals(this.scene, bot));
      this.scene.add(rig.root);
      this.botRigs.push(rig);
      const shadow = new THREE.Mesh(new THREE.CircleGeometry(16, 12), groundDecalMaterial(0x000000, 0.34));
      shadow.visible = false;
      shadow.rotation.x = -Math.PI / 2;
      shadow.renderOrder = 1;
      this.scene.add(shadow);
      this.botShadows.push(shadow);
    }
  }

  syncBots(bots: readonly Bot[], alpha: number, dt: number, hideId = -1): void {
    for (let i = 0; i < bots.length; i++) {
      const bot = bots[i]!;
      const rig = this.botRigs[i]!;
      const mesh = rig.root;
      const shadow = this.botShadows[i]!;
      const dying = bot.active && !bot.alive && bot.deathTime < 1.4;
      mesh.visible = bot.active && (bot.alive || dying) && bot.id !== hideId;
      shadow.visible = mesh.visible;
      if (!mesh.visible) {
        this.signals[i]!.update(bot, rig);
        continue;
      }
      const x = bot.prevPos.x + (bot.pos.x - bot.prevPos.x) * alpha;
      const y = bot.prevPos.y + (bot.pos.y - bot.prevPos.y) * alpha;
      const z = bot.prevPos.z + (bot.pos.z - bot.prevPos.z) * alpha;
      mesh.position.set(x, y, z);
      mesh.rotation.y = bot.yaw + Math.PI;
      mesh.rotation.x = 0;
      const speed = Math.hypot(bot.vel.x, bot.vel.z);
      const rx = Math.cos(bot.yaw);
      const rz = -Math.sin(bot.yaw);
      const strafe = bot.vel.x * rx + bot.vel.z * rz;
      if (bot.landed) markLanding(rig);
      if (bot.fired) {
        rig.recoil = 1;
        bot.fired = false;
      }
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
      shadow.position.set(x, y + GROUND_DECAL_Y, z);
      this.signals[i]!.update(bot, rig);
      this.updateHitFlash(rig, dt);
    }
  }

  private enemyLook(kind: EnemyKind): Cosmetics {
    return kind === 'sniper'
        ? { visor: 'crimson', armor: 'obsidian', headgear: 'hood' }
        : kind === 'bruiser'
          ? { visor: 'gold', armor: 'carbon', headgear: 'helmet' }
          : kind === 'maker'
            ? { visor: 'gold', armor: 'obsidian', headgear: 'cyber' }
            : { visor: 'crimson', armor: 'carbon', headgear: 'cyber' };
  }

  flashBot(id: number, headshot: boolean): void {
    const rig = this.botRigs[id];
    if (rig) rig.hitFlash = 0.06;
    if (rig) rig.hitHead = headshot;
  }

  private updateHitFlash(rig: CharacterRig, dt: number): void {
    if (rig.hitFlash <= 0) return;
    rig.hitFlash = Math.max(0, rig.hitFlash - dt);
    rig.body.emissive.setHex(rig.hitHead ? 0xfff2d0 : 0xff6a5a);
    rig.body.emissiveIntensity = rig.hitFlash * 16;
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
    this.renderer.info.reset();
    this.renderer.clear();
    this.renderer.render(this.scene, this.camera);
    if (!showViewmodel) return;
    this.renderer.clearDepth();
    this.renderer.render(viewScene, viewCam);
  }

  renderLobby(lobbyScene: THREE.Scene, lobbyCam: THREE.Camera): void {
    this.renderer.info.reset();
    this.renderer.clear();
    this.renderer.render(lobbyScene, lobbyCam);
  }

  dispose(lobby: THREE.Scene, view: THREE.Scene): void {
    disposeTree(this.scene, lobby, view);
    this.maps.clear();
    this.renderer.dispose();
  }
}
