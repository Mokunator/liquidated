import * as THREE from 'three';
import { SEATS } from '../../net/protocol.ts';

const ROW = 48, WIDTH = 384;

/** Names over players' heads, all in one draw. They keep their size on screen,
 * and sit over walls: whether one may be seen at all is the caller's decision. */
export class Nameplates {
  readonly mesh: THREE.InstancedMesh<THREE.PlaneGeometry, THREE.ShaderMaterial>;
  private readonly atlas = document.createElement('canvas');
  private readonly ink: CanvasRenderingContext2D;
  private readonly texture: THREE.CanvasTexture;
  private readonly labels = new Array<string>(SEATS).fill('');
  private readonly info = new THREE.InstancedBufferAttribute(new Float32Array(SEATS * 4), 4).setUsage(THREE.DynamicDrawUsage);
  private readonly tint = new THREE.InstancedBufferAttribute(new Float32Array(SEATS * 3), 3).setUsage(THREE.DynamicDrawUsage);
  private readonly color = new THREE.Color();
  private readonly matrix = new THREE.Matrix4();

  constructor(scene: THREE.Scene) {
    this.atlas.width = WIDTH;
    this.atlas.height = ROW * SEATS;
    this.ink = this.atlas.getContext('2d')!;
    this.texture = new THREE.CanvasTexture(this.atlas);
    this.texture.colorSpace = THREE.SRGBColorSpace;
    this.texture.generateMipmaps = false;
    this.texture.minFilter = THREE.LinearFilter;
    const quad = new THREE.PlaneGeometry(WIDTH / ROW, 1);
    quad.setAttribute('info', this.info);
    quad.setAttribute('tint', this.tint);
    this.mesh = new THREE.InstancedMesh(quad, new THREE.ShaderMaterial({
      transparent: true, depthTest: false, depthWrite: false,
      uniforms: { names: { value: this.texture }, rows: { value: SEATS }, size: { value: 0.07 } },
      vertexShader: `
        attribute vec4 info; attribute vec3 tint; uniform float rows, size;
        varying vec2 at; varying vec2 local; varying vec4 state; varying vec3 side;
        void main() {
          vec4 view = modelViewMatrix * vec4(instanceMatrix[3].xyz, 1.);
          // A little larger up close, never too small to read.
          float reach = size * (.62 + 90. / (180. - min(0., view.z)));
          view.xy += position.xy * reach * -view.z / projectionMatrix[1][1];
          local = uv; at = vec2(uv.x, 1. - (info.x + 1. - uv.y) / rows); state = info; side = tint;
          gl_Position = projectionMatrix * view;
        }`,
      fragmentShader: `
        uniform sampler2D names; varying vec2 at; varying vec2 local; varying vec4 state; varying vec3 side;
        void main() {
          vec4 text = texture2D(names, at);
          vec3 color = mix(vec3(.005, .008, .013), mix(vec3(1.), side, .55), text.r);
          float alpha = text.a;
          // A health bar under the name, once there is something to show.
          vec2 bar = vec2((local.x - .33) / .34, (local.y - .03) / .11);
          if (state.y < .999 && bar.x > 0. && bar.x < 1. && bar.y > 0. && bar.y < 1.) {
            color = bar.x < state.y ? side : vec3(.01, .014, .02);
            alpha = .92;
          }
          gl_FragColor = vec4(color, alpha * state.z);
          #include <colorspace_fragment>
        }`,
    }), SEATS);
    this.mesh.renderOrder = 6;
    this.mesh.frustumCulled = false;
    this.mesh.count = 0;
    scene.add(this.mesh);
  }

  label(id: number, name: string, bot: boolean): void {
    const key = `${name}${bot}`;
    if (this.labels[id] === key) return;
    this.labels[id] = key;
    const c = this.ink, y = id * ROW + ROW * 0.46;
    c.clearRect(0, id * ROW, WIDTH, ROW);
    c.textBaseline = 'middle';
    c.lineJoin = 'round';
    c.font = '700 25px Inter, Arial, sans-serif';
    const tag = bot ? 46 : 0;
    let text = name;
    while (c.measureText(text).width > WIDTH - 24 - tag) text = `${text.slice(0, -2)}…`;
    const w = c.measureText(text).width, x = (WIDTH - w - tag) / 2;
    c.lineWidth = 6;
    c.strokeStyle = '#000000c8';
    c.fillStyle = '#ff0000';
    c.strokeText(text, x, y);
    c.fillText(text, x, y);
    if (bot) {
      c.fillStyle = '#000000a8';
      c.beginPath(); c.roundRect(x + w + 9, y - 11, 37, 21, 4); c.fill();
      c.font = '800 14px Inter, Arial, sans-serif';
      c.fillStyle = '#ff0000';
      c.fillText('BOT', x + w + 13, y + 1);
    }
    this.texture.needsUpdate = true;
  }

  clear(): void { this.mesh.count = 0; }

  add(id: number, x: number, y: number, z: number, color: number, health: number, alpha: number): void {
    const i = this.mesh.count++;
    this.mesh.setMatrixAt(i, this.matrix.makeTranslation(x, y, z));
    this.info.setXYZW(i, id, health, alpha, 0);
    this.color.setHex(color);
    this.tint.setXYZ(i, this.color.r, this.color.g, this.color.b);
  }

  /** `screen` is the height of the view in CSS pixels, so names read the same on a phone. */
  publish(screen: number): void {
    this.mesh.material.uniforms.size!.value = 66 / Math.max(300, screen);
    this.mesh.visible = this.mesh.count > 0;
    if (!this.mesh.visible) return;
    this.mesh.instanceMatrix.needsUpdate = this.info.needsUpdate = this.tint.needsUpdate = true;
  }
}
