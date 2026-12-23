import type { Game } from './game/Game.ts';
import type { Preview } from './game/preview.ts';
import { GameAudio } from './game/audio/audio.ts';
import { Input } from './game/engine/input.ts';
import { applyViewportCss, isTouchDevice, watchViewport } from './game/engine/mobile.ts';
import { Account } from './game/persistence/account.ts';
import { PhoneScreen } from './game/ui/phone.ts';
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

const boot = document.getElementById('boot')!;
const lifetime = new AbortController();
const { signal } = lifetime;
const account = new Account(signal);
const input = new Input(canvas);
input.mobile = isTouchDevice();
document.body.classList.toggle('touch', input.mobile);
const phone = input.mobile ? new PhoneScreen(signal) : undefined;
applyViewportCss();
watchViewport(applyViewportCss, signal);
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
    game = new Game({ lifetime, preview, input, audio, account, phone });
    game.start();
    boot.classList.add('hidden');
  } catch (error) { failed(error); }
}

/** A match somebody was invited to, or was in before reloading. */
function invited(): string {
  return (new URLSearchParams(location.search).get('join') ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8);
}

if (document.body.classList.contains('landing')) {
  // The join and sign-in controls work before any Three.js download completes.
  boot.classList.add('hidden');
  ui.addEventListener('pointerdown', () => { void preload().catch(failed); }, { once: true, signal });
  bindLanding(enter, signal, account, invited(), {
    arm() {
      if (phone) void phone.enter();
      else void input.requestLock();
      audio.unlock();
    },
    cancel() {
      phone?.leave();
      if (input.pointerLocked) document.exitPointerLock();
      audio.stopMusic();
    },
    join(target) { game?.join(target); },
  });
  window.addEventListener('pagehide', e => { if (!e.persisted && !game) dispose(); }, { signal });
} else if (invited()) {
  // Pointer lock needs a click, so an invite always goes through the front page.
  location.replace(`/?join=${invited()}`);
} else void enter();
if (import.meta.hot) import.meta.hot.dispose(dispose);
