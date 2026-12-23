import * as THREE from 'three';
import type { Bot } from '../entities/bots.ts';
import { ThreatSignals } from '../entities/telegraphs.ts';
import {
  animateCharacter,
  CHARACTER_WORLD_SCALE,
  createHostile,
  markLanding,
  type CharacterRig,
} from '../entities/character.ts';
import { AIR } from '../maps/air.ts';
import type { ArenaMap } from '../maps/map.ts';
import { GROUND_DECAL_Y } from '../maps/materials.ts';
import { batchCharacter } from './characterBatch.ts';
import { applyViewportCss, isTouchDevice, mobilePixelRatio } from './mobile.ts';
import { disposeTree } from './resources.ts';

type Quality = 'low' | 'medium' | 'high';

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
  private botShadows?: THREE.InstancedMesh;
  private readonly shadowMatrix = new THREE.Matrix4();

  playerShadow: THREE.Mesh;
  sun: THREE.DirectionalLight;

  private map?: THREE.Group;
  private half = 640;
  private readonly ambient = new THREE.AmbientLight();
  private readonly hemi = new THREE.HemisphereLight();
  private readonly fill = new THREE.DirectionalLight(0xafc8ff, 0.55);
  private readonly back = new THREE.DirectionalLight(0xffcc9e, 0.36);
  private readonly mobile = isTouchDevice();
  private readonly surface = new THREE.Vector2();
  private auto = true;
  private slowFrames = 0;
  private sampledFrames = 0;
  private resolution = 1;
  quality: Quality = 'medium';

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    const touch = this.mobile;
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
    this.sun = new THREE.DirectionalLight();
    this.sun.castShadow = true;
    this.sun.shadow.autoUpdate = false;
    this.sun.shadow.bias = -0.00018;
    this.sun.shadow.intensity = 0.98;
    this.fill.position.set(-500, 400, 300);
    this.back.position.set(-280, 220, 640);
    this.scene.add(this.ambient, this.hemi, this.sun, this.sun.target, this.fill, this.back);
    this.light('mirage', 640);
    this.playerShadow = new THREE.Mesh(new THREE.CircleGeometry(15, 12), groundDecalMaterial(0x000000, 0.3));
    this.playerShadow.renderOrder = 1;
    this.playerShadow.rotation.x = -Math.PI / 2;
    this.scene.add(this.playerShadow);
    this.configure(localStorage.getItem('liquidated.quality') ?? 'auto');
  }

  configure(setting: string): void {
    const caps = this.renderer.capabilities;
    const weak = caps.maxTextureSize <= 8192 || navigator.hardwareConcurrency <= 4;
    this.auto = setting !== 'low' && setting !== 'medium' && setting !== 'high';
    const detected = weak ? 'low' : this.mobile || caps.maxTextures < 16 ? 'medium' : 'high';
    this.applyQuality(this.auto ? detected : setting as Quality);
  }

  private applyQuality(tier: Quality): void {
    this.quality = tier;
    this.slowFrames = this.sampledFrames = 0;
    this.resolution = tier === 'low' ? 0.76 : 1;
    const shadow = this.sun.shadow;
    this.renderer.shadowMap.enabled = this.sun.castShadow = tier !== 'low';
    const large = this.half > 900 ? 2 : 1, size = (tier === 'high' && !this.mobile ? 2048 : 1024) * large;
    if (shadow.mapSize.x !== size || tier === 'low') {
      shadow.map?.dispose();
      shadow.map = null;
      shadow.mapSize.set(size, size);
    }
    shadow.needsUpdate = true;
    this.resize();
  }

  /** Respond to sustained slow frames, not one GC, resize or tab switch.
   * Do not bounce back up mid-match and start another shader compilation. */
  measure(frameMs: number): void {
    if (!this.auto || this.quality === 'low') return;
    if (frameMs > 18.5 || this.renderer.info.render.calls >= (this.mobile ? 90 : 180)) this.slowFrames++;
    if (++this.sampledFrames < 180) return;
    if (this.slowFrames > 35) this.applyQuality(this.quality === 'high' ? 'medium' : 'low');
    this.slowFrames = this.sampledFrames = 0;
  }

  syncPlayerShadow(x: number, y: number, z: number, visible: boolean): void {
    this.playerShadow.visible = visible;
    this.playerShadow.position.set(x, y + GROUND_DECAL_Y, z);
  }

  /** Every map brings its own weather, and shadows cover exactly its size. */
  private light(id: ArenaMap['id'], half: number): void {
    const air = AIR[id], k = half / 640, camera = this.sun.shadow.camera;
    this.half = half;
    this.scene.fog = new THREE.Fog(...air.fog);
    this.ambient.color.setHex(air.ambient[0]);
    this.ambient.intensity = air.ambient[1];
    this.hemi.color.setHex(air.hemi[0]);
    this.hemi.groundColor.setHex(air.hemi[1]);
    this.hemi.intensity = air.hemi[2];
    this.sun.color.setHex(air.sun[0]);
    this.sun.intensity = air.sun[1];
    this.sun.position.set(...air.from).multiplyScalar(k);
    this.fill.intensity = air.fill;
    this.back.intensity = air.back;
    camera.near = 50;
    camera.far = 3000 * k;
    camera.left = camera.bottom = -960 * k;
    camera.right = camera.top = 960 * k;
    camera.updateProjectionMatrix();
    this.sun.shadow.normalBias = (air.bias ?? 0.43) * Math.max(1, k * 0.8);
    this.sun.shadow.needsUpdate = true;
  }

  selectMap(map: ArenaMap, root: THREE.Group): void {
    if (this.map) disposeTree(this.map);
    this.map = root;
    this.scene.add(root);
    this.light(map.id, map.half);
    this.applyQuality(this.quality);
  }

  /** Draw a scene once at almost no size, hidden parts included, so nothing in
   * it compiles or uploads for the first time in the middle of a fight. */
  warm(scene: THREE.Scene, camera: THREE.Camera): void {
    const gl = this.renderer, hidden: THREE.Object3D[] = [], culled: THREE.Object3D[] = [];
    const viewport = gl.getViewport(new THREE.Vector4());
    scene.traverse(node => {
      if (!node.visible) { hidden.push(node); node.visible = true; }
      if (node.frustumCulled) { culled.push(node); node.frustumCulled = false; }
    });
    try {
      gl.setViewport(0, 0, 4, 4);
      gl.render(scene, camera);
    } finally {
      for (const node of hidden) node.visible = false;
      for (const node of culled) node.frustumCulled = true;
      gl.setViewport(viewport);
    }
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
    // Exercise hidden rigs, effects, the selected arena and every gun in the real display
    // format, but rasterize only a few pixels before presenting the lobby.
    this.warm(this.scene, this.camera);
    gl.clearDepth();
    this.warm(view, viewCamera);
    // Re-bake the selected arena without the hidden warm-up meshes.
    this.sun.shadow.needsUpdate = true;
    this.renderLobby(lobby, lobbyCamera);
  }

  spawnBots(bots: readonly Bot[]): void {
    this.botShadows = new THREE.InstancedMesh(new THREE.CircleGeometry(16, 12).rotateX(-Math.PI / 2),
      groundDecalMaterial(0x000000, 0.34), bots.length);
    this.botShadows.count = 0;
    this.botShadows.frustumCulled = false;
    this.botShadows.renderOrder = 1;
    this.botShadows.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.scene.add(this.botShadows);
    for (const bot of bots) {
      const rig = createHostile(bot.id, bot.weapon, bot.kind);
      batchCharacter(rig);
      rig.root.scale.setScalar(CHARACTER_WORLD_SCALE * bot.height / 72);
      rig.root.visible = false;
      this.signals.push(new ThreatSignals(this.scene, bot));
      this.scene.add(rig.root);
      this.botRigs.push(rig);
    }
  }

  syncBots(bots: readonly Bot[], alpha: number, dt: number, hideId = -1): void {
    const shadows = this.botShadows;
    if (!shadows) return;
    shadows.count = 0;
    for (let i = 0; i < bots.length; i++) {
      const bot = bots[i]!;
      const rig = this.botRigs[i]!;
      const mesh = rig.root;
      const dying = bot.active && !bot.alive && bot.deathTime < 1.4;
      mesh.visible = bot.active && (bot.alive || dying) && bot.id !== hideId;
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
      shadows.setMatrixAt(shadows.count++, this.shadowMatrix.makeTranslation(x, y + GROUND_DECAL_Y, z));
      this.signals[i]!.update(bot, rig);
      this.updateHitFlash(rig, dt);
    }
    if (shadows.count) shadows.instanceMatrix.needsUpdate = true;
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
    const ratio = mobilePixelRatio() * this.resolution;
    if (this.renderer.getPixelRatio() !== ratio) this.renderer.setPixelRatio(ratio);
    // Scrolling the visual viewport only moves the canvas. Don't reallocate it.
    const size = this.renderer.getSize(this.surface);
    if (size.x === w && size.y === h) return;
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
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

  dispose(lobby: THREE.Scene, view?: THREE.Scene): void {
    if (view) disposeTree(view);
    disposeTree(this.scene, lobby);
    this.map = undefined;
    this.renderer.dispose();
  }
}
