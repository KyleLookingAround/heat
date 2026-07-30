import { BIT_BUDGET_START, COLLISION_MEAN_SEED, EPSILON_START } from './tuning.ts';
import { ARTIFACTS } from './curation.ts';
import { EPOCHS, nextEpoch } from './epochs.ts';
import { epsilonFloor, memoryCarry, omegaFor, startingEngines } from './negentropy.ts';
import type { EpochId, GameState, Reservoirs } from './types.ts';

export const SAVE_VERSION = 1;

/**
 * The gradient each epoch hands you. Epoch 1's numbers are the spec's §1.1;
 * later epochs inherit progressively colder, more sluggish remnants, because
 * the universe is not restocking.
 */
export const EPOCH_RESERVOIRS: Record<EpochId, Reservoirs> = {
  1: { Th: 1.0e4, Tc: 1.0e2, Ch: 1.0e6, Cc: 4.0e7 },
  2: { Th: 4.0e2, Tc: 8.0e0, Ch: 8.0e6, Cc: 2.0e8 },
  3: { Th: 1.0e1, Tc: 1.0e0, Ch: 4.0e7, Cc: 1.0e9 },
  4: { Th: 1.0e0, Tc: 1.0e0, Ch: 1.0e8, Cc: 1.0e9 },
};

/**
 * Mass each epoch can drop past a horizon.
 *
 * Epoch 1's allowance is deliberately only a fraction of its gate — 1.2e4 of
 * mass is 1.4e8 of entropy against a 1e9 gate — so the Stellar era is still won
 * on the engines. From Epoch 2 the allowance carries the epoch past its gate on
 * its own (1.3e12 → 1.7e24, 1.1e30 → 1.2e60), because by then there is nothing
 * else left with enough orders of magnitude in it.
 */
export const EPOCH_MATTER: Record<EpochId, number> = {
  1: 1.2e4,
  2: 1.3e12,
  3: 1.1e30,
  4: 0,
};

export function newGame(): GameState {
  return {
    version: SAVE_VERSION,
    reservoirs: { ...EPOCH_RESERVOIRS[1] },
    currencies: { W: 0, S: 0, S_loc: 0, omega: 0, S_epochStart: 0 },
    plant: { draw: 1, N: 1, M: 1, epsilon: EPSILON_START, hydrogen: 2.5e12, matter: EPOCH_MATTER[1], infall: 0 },
    demon: {
      enabled: false,
      phase: 'sorting',
      bits: 0,
      capacity: 4096,
      sigma: 260,
      omegaRate: 900,
      lambda: 3,
      erasingLeft: 0,
      sawLandauer: false,
    },
    hole: { M: 0, stored: 0 },
    curation: { budget: BIT_BUDGET_START, kept: ARTIFACTS.map((a) => a.id), ending: null },
    progress: {
      epoch: 1,
      clock: EPOCHS[1].startYear,
      removed: [],
      spends: {},
      tiers: {},
      seen: [],
      seed: null,
      universes: 0,
      nextCollision: COLLISION_MEAN_SEED,
    },
    lastSeen: 0,
  };
}

/**
 * ADVANCE. Design spec §5.1: gated on lifetime entropy, irreversible, and it
 * deletes mechanics rather than granting any.
 *
 * What survives: lifetime entropy, Negentropy, the black hole, and whatever
 * the Negentropy tree has bought back. Everything else is a new regime.
 */
export function advanceEpoch(s: GameState): boolean {
  const to = nextEpoch(s.progress.epoch);
  if (to === null) return false;
  if (s.currencies.S < EPOCHS[to].gate) return false;

  s.currencies.omega += omegaFor(s.currencies.S);

  for (const m of EPOCHS[to].removes) {
    if (!s.progress.removed.includes(m)) s.progress.removed.push(m);
  }
  s.progress.epoch = to;
  s.progress.clock = Math.max(s.progress.clock, EPOCHS[to].startYear);
  s.currencies.S_epochStart = s.currencies.S;

  // Work and local entropy do not persist (§1.2).
  s.currencies.W = 0;
  s.currencies.S_loc = 0;

  s.reservoirs = { ...EPOCH_RESERVOIRS[to] };
  s.plant = {
    draw: 1,
    N: startingEngines(s),
    M: 1,
    epsilon: Math.max(EPSILON_START, epsilonFloor(s)),
    hydrogen: 0,
    matter: EPOCH_MATTER[to],
    infall: 0,
  };
  s.progress.tiers = {};
  s.progress.nextCollision = COLLISION_MEAN_SEED;

  // The demon's buffer carries over only as far as Persistent memory paid for.
  const carry = memoryCarry(s);
  s.demon.bits = s.demon.capacity * carry;
  s.demon.phase = s.demon.bits >= s.demon.capacity ? 'erasing' : 'sorting';
  s.demon.erasingLeft = s.demon.phase === 'erasing' ? s.demon.bits : 0;

  if (to === 4) {
    s.curation.budget = BIT_BUDGET_START;
    s.curation.kept = ARTIFACTS.map((a) => a.id);
    s.curation.ending = null;
  }
  return true;
}

export function hasSeen(s: GameState, id: string): boolean {
  return s.progress.seen.includes(id);
}

export function markSeen(s: GameState, id: string): void {
  if (!s.progress.seen.includes(id)) s.progress.seen.push(id);
}

/**
 * How far the clock has swept through this epoch, 0..1.
 *
 * Deliberately *not* the log-scale gate progress: log10(S)/log10(gate) reads
 * 34% when you hold a millionth of the gate, which would fling the clock a
 * third of the way across the era in the first few seconds. A power of the
 * linear ratio starts at essentially zero, moves visibly throughout, and
 * arrives exactly as the gate opens.
 */
export function clockSweep(s: GameState): number {
  const to = nextEpoch(s.progress.epoch);
  if (to === null) return 1;
  const gate = EPOCHS[to].gate;
  if (gate <= 0) return 1;
  return Math.min(1, Math.pow(Math.max(0, s.currencies.S) / gate, 0.3));
}

/** Progress toward the next epoch's gate, 0..1, on a log scale. */
export function gateProgress(s: GameState): number {
  const to = nextEpoch(s.progress.epoch);
  if (to === null) return 1;
  const gate = EPOCHS[to].gate;
  if (gate <= 0) return 1;
  if (s.currencies.S <= 1) return 0;
  return Math.min(1, Math.log10(s.currencies.S) / Math.log10(gate));
}
