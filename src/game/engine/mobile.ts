export function isTouchDevice(): boolean {
  return navigator.maxTouchPoints > 0 || 'ontouchstart' in window;
}

export interface ViewportSize {
  w: number;
  h: number;
  x: number;
  y: number;
}

const view: ViewportSize = { w: 1, h: 1, x: 0, y: 0 };

export function viewportSize(): Readonly<ViewportSize> {
  return view;
}

export function applyViewportCss(): ViewportSize {
  const vv = window.visualViewport;
  view.w = Math.max(1, Math.round(vv?.width ?? window.innerWidth));
  view.h = Math.max(1, Math.round(vv?.height ?? window.innerHeight));
  view.x = Math.round(vv?.offsetLeft ?? 0);
  view.y = Math.round(vv?.offsetTop ?? 0);
  const root = document.documentElement;
  root.style.setProperty('--app-w', `${view.w}px`);
  root.style.setProperty('--app-h', `${view.h}px`);
  root.style.setProperty('--app-x', `${view.x}px`);
  root.style.setProperty('--app-y', `${view.y}px`);
  return view;
}

export function isPortrait(): boolean {
  return view.h > view.w;
}

export function mobilePixelRatio(): number {
  const cap = isTouchDevice() ? 1.5 : 1.75;
  return Math.min(window.devicePixelRatio || 1, cap);
}
