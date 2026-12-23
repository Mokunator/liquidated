export function isTouchDevice(): boolean {
  return navigator.maxTouchPoints > 0 || 'ontouchstart' in window;
}

export interface ViewportSize {
  w: number;
  h: number;
  x: number;
  y: number;
  /** Visible game pixels per CSS pixel in a pointer event. */
  scale: number;
}

const view: ViewportSize = { w: 1, h: 1, x: 0, y: 0, scale: 1 };

export function viewportSize(): Readonly<ViewportSize> {
  return view;
}

/** Safari and home-screen iOS sometimes report a viewport smaller than the glass. */
function touchFillSize(): { w: number; h: number } {
  const vv = window.visualViewport;
  const root = document.documentElement;
  let w = Math.max(window.innerWidth, root.clientWidth, vv?.width ?? 0);
  let h = Math.max(window.innerHeight, root.clientHeight, vv?.height ?? 0);
  const canvas = document.getElementById('game');
  // Lobby CSS stretches the canvas to the viewport. That laid-out box is the
  // size the menu actually occupies, even when the first measurement was short.
  if (document.body.classList.contains('lobby') && canvas?.clientWidth && canvas.clientHeight) {
    w = canvas.clientWidth;
    h = canvas.clientHeight;
  }
  return { w: Math.max(1, Math.round(w)), h: Math.max(1, Math.round(h)) };
}

export function applyViewportCss(): ViewportSize {
  const vv = window.visualViewport;
  // Pinching divides visualViewport dimensions by the page scale. Browser bars
  // and keyboards genuinely reduce the available height; a zoom must not.
  const zoom = document.body.classList.contains('touch') ? vv?.scale || 1 : 1;
  const browsing = zoom !== 1 && document.body.classList.contains('lobby');
  const typing = document.activeElement instanceof HTMLInputElement || document.activeElement instanceof HTMLTextAreaElement;
  // iOS Safari can report a visual viewport shorter than the page the menu
  // actually occupies. Use the layout viewport unless a pinch or keyboard
  // has changed the visible area.
  if (document.body.classList.contains('touch') && zoom === 1 && !typing) {
    const fill = touchFillSize();
    view.w = fill.w;
    view.h = fill.h;
    view.x = 0;
    view.y = 0;
  } else {
    view.w = Math.max(1, Math.round(vv?.width ? vv.width * zoom : window.innerWidth));
    view.h = Math.max(1, Math.round(vv?.height ? vv.height * zoom : window.innerHeight));
    view.x = browsing ? 0 : vv?.offsetLeft ?? 0;
    view.y = browsing ? 0 : vv?.offsetTop ?? 0;
  }
  // Leave menu zoom alone. In a match, keep the entire canvas and HUD in
  // frame even if Safari had already zoomed before the player tapped Play.
  view.scale = browsing ? 1 : zoom;
  const root = document.documentElement;
  root.style.setProperty('--app-w', `${view.w}px`);
  root.style.setProperty('--app-h', `${view.h}px`);
  root.style.setProperty('--app-x', `${view.x}px`);
  root.style.setProperty('--app-y', `${view.y}px`);
  root.style.setProperty('--app-transform', view.scale === 1 ? 'none' : `scale(${1 / view.scale})`);
  return view;
}

/** Browser chrome, orientation and page scale can all change in a single frame. */
export function watchViewport(resize: () => void, signal: AbortSignal): void {
  let frame = 0;
  const timers: number[] = [];
  const schedule = () => {
    if (!frame) frame = requestAnimationFrame(() => { frame = 0; resize(); });
  };
  // iOS often reports the old size on the first resize, then never sends another.
  const settle = () => {
    schedule();
    timers.splice(0).forEach(id => clearTimeout(id));
    for (const ms of [60, 180, 400, 900]) timers.push(window.setTimeout(schedule, ms));
  };
  window.addEventListener('resize', settle, { signal });
  window.addEventListener('orientationchange', settle, { signal });
  window.addEventListener('pageshow', settle, { signal });
  document.addEventListener('visibilitychange', settle, { signal });
  document.addEventListener('fullscreenchange', settle, { signal });
  document.addEventListener('focusin', schedule, { signal });
  document.addEventListener('focusout', settle, { signal });
  window.visualViewport?.addEventListener('resize', settle, { signal });
  window.visualViewport?.addEventListener('scroll', schedule, { signal });
  settle();
  signal.addEventListener('abort', () => {
    cancelAnimationFrame(frame);
    timers.forEach(id => clearTimeout(id));
  }, { once: true });
}

export function isPortrait(): boolean {
  return view.h > view.w;
}

export function mobilePixelRatio(): number {
  const cap = isTouchDevice() ? 1.5 : 1.75;
  return Math.min(window.devicePixelRatio || 1, cap);
}
