import * as THREE from 'three';
import { RARITY_COLORS, type Item } from '../cosmetics/catalog.ts';
import { exhibit } from '../cosmetics/exhibit.ts';
import { disposeTree } from '../engine/resources.ts';
import { sceneTime } from '../engine/sceneTime.ts';

const SIZE = 208;

/** Item pictures, drawn by the game itself instead of shipped as eighty files.
 * They borrow a corner of the main canvas just before a frame is drawn there. */
export class Thumbnails {
  private readonly gl: THREE.WebGLRenderer;
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.PerspectiveCamera(24, 1, 0.1, 60);
  private readonly backdrop: THREE.ShaderMaterial;
  private readonly done = new Map<string, HTMLCanvasElement>();
  private readonly queue = new Map<string, { item: Item; dye: number; targets: Set<HTMLCanvasElement> }>();
  private readonly viewport = new THREE.Vector4();
  private readonly watcher: IntersectionObserver;
  private readonly waiting = new WeakMap<Element, () => void>();

  constructor(gl: THREE.WebGLRenderer) {
    this.gl = gl;
    const key = new THREE.DirectionalLight(0xffe6c4, 3.3), rim = new THREE.DirectionalLight(0xffdc9f, 3.4), fill = new THREE.DirectionalLight(0x9fd2ff, 1.7);
    key.position.set(2.2, 3.6, 4);
    rim.position.set(-2.4, 2.6, -3.8);
    fill.position.set(-3, 0.8, 2.4);
    this.backdrop = new THREE.ShaderMaterial({
      depthTest: false, depthWrite: false, uniforms: { tint: { value: new THREE.Color() } },
      vertexShader: 'varying vec2 p; void main() { p = position.xy; gl_Position = vec4(position.xy, 1., 1.); }',
      fragmentShader: `varying vec2 p; uniform vec3 tint;
        void main() {
          float d = length(p * vec2(.82, .9) - vec2(0., -.22));
          vec3 c = mix(tint * .5 + .012, tint * .055 + vec3(.0045, .0065, .0105), smoothstep(0., 1.12, d));
          c += tint * .1 * smoothstep(.018, .0, abs(fract((p.x + p.y * .55) * 2.4) - .5) - .012) * smoothstep(.2, 1.1, d);
          gl_FragColor = vec4(c, 1.);
          #include <colorspace_fragment>
        }`,
    });
    const back = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.backdrop);
    back.frustumCulled = false;
    back.renderOrder = -10;
    this.scene.add(back, key, rim, fill, new THREE.HemisphereLight(0xe5f1ff, 0x5f6d7c, 1.5));
    this.watcher = new IntersectionObserver(entries => {
      for (const { target, isIntersecting } of entries) {
        if (!isIntersecting) continue;
        this.watcher.unobserve(target);
        this.waiting.get(target)?.();
      }
    }, { rootMargin: '160px' });
  }

  /** Fill a canvas now if the picture exists, or as soon as it is needed on screen. */
  paint(target: HTMLCanvasElement, item: Item, dye = 1): void {
    const id = item.slot === 'hair' ? `${item.id}${dye}` : item.id, ready = this.done.get(id);
    target.width = target.height = SIZE;
    if (ready) { target.getContext('2d')!.drawImage(ready, 0, 0); return; }
    this.waiting.set(target, () => {
      const made = this.done.get(id);
      if (made) { target.getContext('2d')!.drawImage(made, 0, 0); return; }
      const job = this.queue.get(id) ?? { item, dye, targets: new Set() };
      job.targets.add(target);
      this.queue.set(id, job);
    });
    this.watcher.observe(target);
  }

  get busy(): boolean { return this.queue.size > 0; }

  /** Call right before drawing a frame. Spends a few milliseconds at most. */
  step(budget = 7): void {
    if (!this.queue.size) return;
    const until = performance.now() + budget;
    for (const [id, { item, dye, targets }] of this.queue) {
      this.queue.delete(id);
      const picture = this.render(item, dye);
      this.done.set(id, picture);
      for (const target of targets) target.getContext('2d')!.drawImage(picture, 0, 0);
      if (performance.now() >= until) break;
    }
  }

  private render(item: Item, dye: number): HTMLCanvasElement {
    const { gl, scene, camera } = this, { root, y, height, yaw } = exhibit(item, dye);
    root.rotation.y = yaw;
    scene.add(root);
    this.backdrop.uniforms.tint!.value.setHex(RARITY_COLORS[item.rarity]);
    const far = height * 0.56 / Math.tan(camera.fov * Math.PI / 360);
    camera.position.set(0, y + far * 0.1, far);
    camera.lookAt(0, y, 0);
    const shadows = gl.shadowMap.enabled, ratio = gl.getPixelRatio(), time = sceneTime.value;
    gl.shadowMap.enabled = false;
    gl.getViewport(this.viewport);
    const px = SIZE / ratio, picture = document.createElement('canvas');
    sceneTime.value = 3.7;
    gl.setViewport(0, 0, px, px);
    gl.setScissor(0, 0, px, px);
    gl.setScissorTest(true);
    gl.clear();
    gl.render(scene, camera);
    picture.width = picture.height = SIZE;
    picture.getContext('2d')!.drawImage(gl.domElement, 0, gl.domElement.height - SIZE, SIZE, SIZE, 0, 0, SIZE, SIZE);
    gl.setScissorTest(false);
    gl.setViewport(this.viewport);
    gl.shadowMap.enabled = shadows;
    sceneTime.value = time;
    disposeTree(root);
    return picture;
  }

  dispose(): void {
    this.watcher.disconnect();
    this.queue.clear();
    this.done.clear();
    disposeTree(this.scene);
  }
}
