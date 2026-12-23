import { viewportSize } from './engine/mobile.ts';
import { Renderer } from './engine/renderer.ts';
import { LobbyScene } from './ui/lobby.ts';

/** Start the existing hangar independently of the play bundle. Hand the same
 * WebGL context and scene to Game after login rather than starting a second GL. */
export class Preview {
  readonly renderer: Renderer;
  readonly lobby: LobbyScene;
  private readonly lifetime = new AbortController();
  private frame = 0;
  private last = 0;

  constructor(canvas: HTMLCanvasElement, touch: boolean) {
    this.renderer = new Renderer(canvas);
    const { w, h } = viewportSize();
    this.lobby = new LobbyScene(w / h, this.renderer.renderer.capabilities.getMaxAnisotropy(), touch);
    if (!document.body.classList.contains('landing')) return;
    const { signal } = this.lifetime;
    window.addEventListener('resize', this.resize, { signal });
    window.visualViewport?.addEventListener('resize', this.resize, { signal });
    window.visualViewport?.addEventListener('scroll', this.resize, { signal });
    this.resize();
    this.frame = requestAnimationFrame(this.animate);
  }

  private resize = (): void => {
    this.renderer.resize();
    const { w, h, x, y } = viewportSize(), box = document.querySelector('#landing .stage')!.getBoundingClientRect();
    this.lobby.setAspect(w / h);
    this.lobby.setStage((box.left - x) / w, (box.top - y) / h, (box.right - x) / w, (box.bottom - y) / h);
  };

  private animate = (now: number): void => {
    this.frame = requestAnimationFrame(this.animate);
    if (document.hidden || now - this.last < 1000 / 60 - 1) return;
    this.lobby.update(Math.min(0.05, (now - this.last) / 1000));
    this.last = now;
    this.renderer.renderLobby(this.lobby.scene, this.lobby.camera);
  };

  stop(): void {
    cancelAnimationFrame(this.frame);
    this.lifetime.abort();
  }
}
