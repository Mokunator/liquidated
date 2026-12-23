/** Seconds, shared by every shader that moves by itself: gun skins, water, warning lights. */
export const sceneTime = { value: 0 };
export function advance(dt: number): void { sceneTime.value = (sceneTime.value + dt) % 600; }
