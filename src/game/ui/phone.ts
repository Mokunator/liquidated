import { el } from './dom.ts';

interface InstallPrompt extends Event {
  prompt(): Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

/** Chromium offers a one-use prompt after engagement. Safari always needs the share sheet. */
function installButtons(signal: AbortSignal): void {
  const buttons = document.querySelectorAll<HTMLButtonElement>('[data-install]');
  const help = el<HTMLDialogElement>('install-help');
  const apple = /iPhone|iPad|iPod/.test(navigator.userAgent) ||
    (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
  el(apple ? 'install-apple' : 'install-android').classList.remove('hidden');
  let prompt: InstallPrompt | undefined;
  window.addEventListener('beforeinstallprompt', event => {
    event.preventDefault();
    prompt = event as InstallPrompt;
  }, { signal });
  const installed = () => {
    prompt = undefined;
    if (help.open) help.close();
    buttons.forEach(button => button.classList.add('hidden'));
  };
  window.addEventListener('appinstalled', installed, { signal });
  const install = async () => {
    if (!prompt) { help.showModal(); return; }
    const request = prompt;
    prompt = undefined;
    try {
      await request.prompt();
      if ((await request.userChoice).outcome === 'accepted') installed();
    } catch {
      if (!signal.aborted) help.showModal();
    }
  };
  for (const button of buttons) {
    button.classList.remove('hidden');
    button.addEventListener('click', install, { signal });
  }
}

/** Fullscreen has to be requested on the actual Play tap, before login or matchmaking. */
export class PhoneScreen {
  private readonly app = window.matchMedia('(display-mode: standalone), (display-mode: fullscreen)').matches ||
    !!(navigator as Navigator & { standalone?: boolean }).standalone;
  private readonly expand = el<HTMLInputElement>('fullscreen');
  private playing = false;
  private expanded = false;
  private locked = false;

  constructor(signal: AbortSignal) {
    if (!this.app) {
      installButtons(signal);
      if (document.fullscreenEnabled) {
        el('fullscreen-setting').classList.remove('hidden');
        this.expand.checked = localStorage.getItem('liquidated.fullscreen') !== '0';
        this.expand.addEventListener('change', () => {
          localStorage.setItem('liquidated.fullscreen', this.expand.checked ? '1' : '0');
        }, { signal });
      }
    }
    signal.addEventListener('abort', () => this.leave(), { once: true });
  }

  async enter(): Promise<void> {
    if (this.playing) return;
    this.playing = true;
    try {
      if (!this.app && !document.fullscreenElement) {
        if (!document.fullscreenEnabled || !this.expand.checked) return;
        // The HUD and touch controls are siblings of the canvas.
        await document.documentElement.requestFullscreen({ navigationUI: 'hide' });
        this.expanded = true;
      }
      const orientation: ScreenOrientation & { lock?(mode: 'landscape'): Promise<void> } = screen.orientation;
      if (this.playing && orientation?.lock) {
        await orientation.lock('landscape');
        this.locked = true;
      }
    } catch { /* Browser tabs without immersive mode still support manual rotation. */ }
    // The player might have cancelled while the OS was handling the request.
    if (!this.playing) this.leave();
  }

  leave(): void {
    this.playing = false;
    if (this.locked) {
      try { screen.orientation.unlock(); } catch { /* Already inactive on pagehide. */ }
    }
    if (this.expanded && document.fullscreenElement === document.documentElement) {
      void document.exitFullscreen().catch(() => {});
    }
    this.expanded = this.locked = false;
  }
}
