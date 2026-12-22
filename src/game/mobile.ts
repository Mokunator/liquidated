export function isTouchDevice(): boolean {
  return navigator.maxTouchPoints > 0 || 'ontouchstart' in window;
}

export function isPortrait(): boolean {
  return window.innerHeight > window.innerWidth;
}

export function mobilePixelRatio(): number {
  const cap = isTouchDevice() ? 1.5 : 1.75;
  return Math.min(window.devicePixelRatio || 1, cap);
}
