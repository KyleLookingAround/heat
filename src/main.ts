import './style.css';
import { Game } from './sim/game.ts';
import { App } from './ui/app.ts';

const root = document.getElementById('app');
if (!root) throw new Error('#app missing');

const game = Game.fromStorage(window.localStorage, Date.now());
const app = new App(root, game);

// The sim runs on its own fixed timestep inside Game.step. This loop only
// decides when to hand it elapsed time and when to repaint; dropping frames
// cannot change the physics.
let last = performance.now();
function loop(now: number): void {
  const dt = Math.min((now - last) / 1000, 0.5);
  last = now;
  game.step(dt * 1000);
  app.render(dt);
  requestAnimationFrame(loop);
}
requestAnimationFrame(loop);

const persist = () => game.persist(window.localStorage, Date.now());
setInterval(persist, 10_000);
// pagehide is the only lifecycle event iOS Safari reliably fires before it
// discards the page; visibilitychange covers backgrounding on Android.
window.addEventListener('pagehide', persist);
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden') persist();
});

// The save is plain JSON and meant to be pokeable.
Object.assign(window as unknown as Record<string, unknown>, { game });
