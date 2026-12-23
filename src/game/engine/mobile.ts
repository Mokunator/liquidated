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
    view.w = Math.max(1, Math.round(window.innerWidth));
    view.h = Math.max(1, Math.round(window.innerHeight));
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
  const schedule = () => {
    if (!frame) frame = requestAnimationFrame(() => { frame = 0; resize(); });
  };
  window.addEventListener('resize', schedule, { signal });
  window.addEventListener('orientationchange', schedule, { signal });
  window.addEventListener('pageshow', schedule, { signal });
  document.addEventListener('fullscreenchange', schedule, { signal });
  document.addEventListener('focusin', schedule, { signal });
  document.addEventListener('focusout', schedule, { signal });
  window.visualViewport?.addEventListener('resize', schedule, { signal });
  window.visualViewport?.addEventListener('scroll', schedule, { signal });
  signal.addEventListener('abort', () => cancelAnimationFrame(frame), { once: true });
}

export function isPortrait(): boolean {
  return view.h > view.w;
}

export function mobilePixelRatio(): number {
  const cap = isTouchDevice() ? 1.5 : 1.75;
  return Math.min(window.devicePixelRatio || 1, cap);
}
