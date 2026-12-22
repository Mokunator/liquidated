export function isTouchDevice(): boolean {
  return navigator.maxTouchPoints > 0 || 'ontouchstart' in window;
}

export interface ViewportSize {
  w: number;
  h: number;
  x: number;
  y: number;
}

export function viewportSize(): ViewportSize {
  const vv = window.visualViewport;
  if (vv) {
    return {
      w: Math.max(1, Math.round(vv.width)),
      h: Math.max(1, Math.round(vv.height)),
      x: Math.round(vv.offsetLeft),
      y: Math.round(vv.offsetTop),
    };
  }
  return {
    w: Math.max(1, window.innerWidth),
    h: Math.max(1, window.innerHeight),
    x: 0,
    y: 0,
  };
}

export function applyViewportCss(): ViewportSize {
  const view = viewportSize();
  const root = document.documentElement;
  root.style.setProperty('--app-w', `${view.w}px`);
  root.style.setProperty('--app-h', `${view.h}px`);
  root.style.setProperty('--app-x', `${view.x}px`);
  root.style.setProperty('--app-y', `${view.y}px`);
  return view;
}

export function isPortrait(): boolean {
  const view = viewportSize();
  return view.h > view.w;
}

export function mobilePixelRatio(): number {
  const cap = isTouchDevice() ? 1.5 : 1.75;
  return Math.min(window.devicePixelRatio || 1, cap);
}
