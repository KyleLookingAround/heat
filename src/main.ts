import './style.css';
import { Game } from './sim/game.ts';
import { App } from './ui/app.ts';

const root = document.getElementById('app');
if (!root) throw new Error('#app missing');

const game = Game.fromStorage(window.localStorage, Date.now());
const app = new App(root, game);

// The simulation runs on its own fixed timestep inside Game.step; this loop
// only decides *when* to hand it real elapsed time and when to repaint.
// Render is fully decoupled — dropping frames never changes the physics.
let last = performance.now();
function loop(now: number): void {
  const dt = (now - last) / 1000;
  last = now;
  game.step(dt * 1000);
  app.render(dt);
  requestAnimationFrame(loop);
}
requestAnimationFrame(loop);

// Persist regularly, and on the way out, so offline catch-up has a mark to
// measure from.
setInterval(() => game.persist(window.localStorage, Date.now()), 10_000);
window.addEventListener('pagehide', () => game.persist(window.localStorage, Date.now()));
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden') game.persist(window.localStorage, Date.now());
});

// Hand the sim to the console. Saves are meant to be legible and pokeable.
Object.assign(window as unknown as Record<string, unknown>, { game });
