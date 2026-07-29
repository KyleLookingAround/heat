import { FLUID_ORDER } from '../src/sim/fluids.ts';
import { deriveParams, type Params } from '../src/sim/params.ts';
import { newGame } from '../src/sim/state.ts';
import type { GameState, SinkTier } from '../src/sim/types.ts';

/** mulberry32 — small, fast, and seeded, so a failing case is reproducible. */
export function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function pick<T>(r: () => number, xs: readonly T[]): T {
  return xs[Math.floor(r() * xs.length) % xs.length];
}

export function range(r: () => number, lo: number, hi: number): number {
  return lo + r() * (hi - lo);
}

const UPGRADE_IDS = [
  'burner', 'feed', 'boiler', 'turbine', 'harvester', 'tank', 'hotMass',
  'radiator', 'coating', 'coldMass', 'heatPump', 'bandwidth', 'stages',
  'sorter', 'buffer', 'shield', 'alloy', 'repairRig', 'cryo',
];

const TREE_IDS = ['polish', 'surface', 'lean', 'calorific', 'flow', 'sorting', 'capacity', 'quiet'];

/**
 * A deliberately hostile state: temperatures at the edges of what the sim
 * should ever see, arbitrary upgrade levels, arbitrary fluids and sinks.
 * The audit has to hold here, not just in the states a player would reach.
 */
export function randomState(r: () => number): GameState {
  const s = newGame();
  s.reservoirs.Tamb = range(r, 200, 380);
  s.reservoirs.Tc = Math.max(0.5, range(r, 1, 900));
  s.reservoirs.Th = Math.max(0.5, range(r, 1, 2200));
  s.buffers.work = range(r, 0, 1e9);
  s.buffers.info = range(r, 0, 5e5);
  s.buffers.fuel = range(r, 0, 5000);
  s.buffers.cold = range(r, 0, 1e9);
  s.materials.sigma = r();
  s.materials.fatigueRef = range(r, 1, 2000);
  s.materials.fatigueRising = r() < 0.5;
  s.progress.fluid = pick(r, FLUID_ORDER);
  s.progress.sinkTier = Math.floor(r() * 4) as SinkTier;
  s.progress.act = 1 + Math.floor(r() * 6);
  for (const id of UPGRADE_IDS) if (r() < 0.7) s.upgrades[id] = Math.floor(r() * 12);
  for (const id of TREE_IDS) if (r() < 0.4) s.negentropyTree[id] = Math.floor(r() * 8);
  if (r() < 0.3) s.structureTree['secondDemon'] = Math.floor(r() * 3);
  if (r() < 0.3) s.structureTree['foundry'] = Math.floor(r() * 4);
  randomiseControls(s, r);
  return s;
}

export function randomiseControls(s: GameState, r: () => number): void {
  s.controls.routing = { bank: r(), cool: r(), compute: r(), repair: r() };
  s.controls.radiator = { condenser: r(), heatPump: r(), erasure: r() };
  s.controls.burnRate = range(r, 0, 12);
  s.controls.demonBypass = r() < 0.5 ? 0 : r();
  s.controls.governor = r() < 0.3;
  s.controls.governorSetpoint = range(r, 200, 500);
}

export function paramsFor(s: GameState): Params {
  return deriveParams(s);
}

/** True if a number is finite and not absurd — catches NaN blow-ups early. */
export function sane(x: number): boolean {
  return Number.isFinite(x);
}
