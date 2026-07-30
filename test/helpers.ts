import { EPOCH_ORDER } from '../src/sim/epochs.ts';
import { newGame } from '../src/sim/state.ts';
import type { EpochId, GameState } from '../src/sim/types.ts';

/** mulberry32 — seeded so a failing case is reproducible. */
export function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function range(r: () => number, lo: number, hi: number): number {
  return lo + r() * (hi - lo);
}

export function pick<T>(r: () => number, xs: readonly T[]): T {
  return xs[Math.floor(r() * xs.length) % xs.length];
}

/**
 * A deliberately hostile state: temperatures at the edges of anything the sim
 * should ever see, arbitrary plant, arbitrary demon phase, arbitrary epoch.
 * The entropy invariant has to hold here, not only where a player would go.
 */
export function randomState(r: () => number): GameState {
  const s = newGame();
  s.progress.epoch = pick(r, EPOCH_ORDER) as EpochId;
  s.reservoirs.Tc = Math.max(1e-3, range(r, 0.5, 2e3));
  s.reservoirs.Th = Math.max(1e-3, range(r, 0.5, 4e4));
  s.reservoirs.Ch = range(r, 1e4, 1e9);
  s.reservoirs.Cc = range(r, 1e4, 1e10);
  s.currencies.W = range(r, 0, 1e10);
  s.currencies.S = range(r, 0, 1e30);
  s.currencies.S_loc = range(r, 0, 1e11);
  s.plant.draw = r();
  s.plant.N = Math.floor(range(r, 0, 4000));
  s.plant.M = Math.pow(2, Math.floor(range(r, 0, 22)));
  s.plant.epsilon = range(r, 1e-4, 0.998);
  s.plant.hydrogen = r() < 0.3 ? 0 : range(r, 0, 1e12);
  s.plant.matter = r() < 0.3 ? 0 : range(r, 0, 1e20);
  s.plant.infall = r();

  s.demon.enabled = r() < 0.7;
  s.demon.capacity = Math.pow(2, Math.floor(range(r, 8, 22)));
  s.demon.bits = range(r, 0, s.demon.capacity);
  s.demon.sigma = range(r, 0, 1e5);
  s.demon.omegaRate = range(r, 1, 1e5);
  s.demon.lambda = r() < 0.35 ? 0 : range(r, 0, 6);
  if (r() < 0.4) {
    s.demon.phase = 'erasing';
    s.demon.erasingLeft = range(r, 0, s.demon.capacity);
  }

  if (r() < 0.6) {
    s.hole.M = range(r, 1, 1e6);
    s.hole.stored = range(r, 0, 1e-2 * s.hole.M * s.hole.M);
  }
  s.curation.budget = range(r, 0, 1e5);
  for (const id of ['fusion', 'engine', 'throughput', 'quality', 'radiator']) {
    if (r() < 0.6) s.progress.tiers[id] = Math.floor(range(r, 0, 14));
  }
  return s;
}

export function sane(x: number): boolean {
  return Number.isFinite(x);
}
