import './ui/hud.css';
import { Game } from './game/game';

const worldRoot = document.getElementById('world-root') as HTMLElement;
const labelContainer = document.getElementById('beacon-labels') as HTMLElement;
const hudRoot = document.getElementById('hud') as HTMLElement;

const game = new Game(worldRoot, labelContainer, hudRoot);
game.attachScanner();

function loop(now: number): void {
  game.tick(now);
  requestAnimationFrame(loop);
}
requestAnimationFrame(loop);
