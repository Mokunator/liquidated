import type { Game } from './game/Game.ts';
import type { Preview } from './game/preview.ts';
import { GameAudio } from './game/audio/audio.ts';
import { Input } from './game/engine/input.ts';
import { applyViewportCss, isTouchDevice } from './game/engine/mobile.ts';
import { Account } from './game/persistence/account.ts';
import { bindLanding } from './landing.ts';
import icons from './game/ui/icons.svg?raw';
import menus from './game/ui/menus.html?raw';
import hud from './game/ui/hud.html?raw';
import touch from './game/ui/touch.html?raw';

const canvas = document.querySelector<HTMLCanvasElement>('#game');
if (!canvas) throw new Error('Missing #game canvas');

// Both routes share one renderer and one UI tree, including during sign-in.
const ui = document.createElement('div');
ui.id = 'ui';
ui.innerHTML = icons + menus + hud + touch;
document.body.append(ui);
const choices = ui.querySelector<HTMLTemplateElement>('#style-choices')!;
ui.querySelectorAll('.styles').forEach(container => container.append(choices.content.cloneNode(true)));

const boot = document.getElementById('boot')!;
const lifetime = new AbortController();
const { signal } = lifetime;
const account = new Account(signal);
const input = new Input(canvas);
input.mobile = isTouchDevice();
document.body.classList.toggle('touch', input.mobile);
applyViewportCss();
const audio = new GameAudio();
let game: Game | undefined;
let preview: Preview | undefined;
let bundle: Promise<typeof import('./game/Game.ts')> | undefined;
const preload = () => bundle ??= import('./game/Game.ts');

function dispose(): void {
  if (signal.aborted) return;
  if (game) game.dispose();
  else {
    lifetime.abort();
    preview?.stop();
    preview?.renderer.dispose(preview.lobby.scene);
    input.dispose();
    audio.dispose();
  }
  ui.remove();
}

function failed(error: unknown): void {
  if (signal.aborted) return;
  dispose();
  boot.classList.remove('hidden');
  boot.textContent = error instanceof Error && /WebGL/i.test(error.message)
    ? 'WebGL 2 is unavailable. Enable hardware acceleration and reload.'
    : 'Could not start LIQUIDATED. Reload to try again.';
  console.error(error);
}

const stage = import('./game/preview.ts').then(({ Preview }) => {
  if (!signal.aborted) preview = new Preview(canvas, input.mobile);
}).catch(failed);

async function enter(): Promise<void> {
  boot.classList.remove('hidden');
  try {
    const [{ Game }] = await Promise.all([preload(), stage]);
    if (!preview || signal.aborted) return;
    preview.stop();
    game = new Game({ lifetime, preview, input, audio, account });
    game.start();
    boot.classList.add('hidden');
  } catch (error) { failed(error); }
}

if (document.body.classList.contains('landing')) {
  // The join and sign-in controls work before any Three.js download completes.
  boot.classList.add('hidden');
  ui.addEventListener('pointerdown', () => { void preload().catch(failed); }, { once: true, signal });
  bindLanding(enter, signal, account, {
    arm() {
      if (!input.mobile) void input.requestLock();
      audio.startMusic('combat');
    },
    cancel() {
      if (input.pointerLocked) document.exitPointerLock();
      audio.stopMusic();
    },
    join() { game?.join(); },
  });
  window.addEventListener('pagehide', e => { if (!e.persisted && !game) dispose(); }, { signal });
} else void enter();
if (import.meta.hot) import.meta.hot.dispose(dispose);
