import { Game } from './game/Game.ts';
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

const boot = document.getElementById('boot');
let game: Game | undefined;
try {
  game = new Game(canvas);
  game.start();
  boot?.remove();
} catch (error) {
  game?.dispose();
  ui.remove();
  if (boot) boot.textContent = error instanceof Error && /WebGL/i.test(error.message)
    ? 'WebGL 2 is unavailable. Enable hardware acceleration and reload.'
    : 'Could not start LIQUIDATED. Reload to try again.';
  throw error;
}
if (import.meta.hot) import.meta.hot.dispose(() => {
  game?.dispose();
  ui.remove();
});
