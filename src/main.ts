import './ui/hud.css';
import { Game } from './game/game';

const worldRoot = document.getElementById('world-root') as HTMLElement;
const labelContainer = document.getElementById('beacon-labels') as HTMLElement;
const hudRoot = document.getElementById('hud') as HTMLElement;
const backdropRoot = document.getElementById('backdrop') as HTMLElement | null;

const game = new Game(worldRoot, labelContainer, hudRoot, backdropRoot);
game.attachScanner();

let fatalLogged = false;
function loop(now: number): void {
  try {
    game.tick(now);
  } catch (err) {
    // A single bad frame must never freeze the app — log once, keep going.
    if (!fatalLogged) { fatalLogged = true; console.error('KLAKickers frame error:', err); }
  }
  requestAnimationFrame(loop);
}
requestAnimationFrame(loop);
