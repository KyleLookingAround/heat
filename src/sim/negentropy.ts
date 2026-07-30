import { OMEGA_K } from './constants.ts';
import { EPOCHS, MECHANIC_LABELS, nextEpoch } from './epochs.ts';
import type { EpochId, GameState, MechanicId } from './types.ts';

/**
 * Design spec §5.2.
 *
 *   Ω = floor( k · (log₁₀ S)² )
 *
 * Entropy spans a hundred orders of magnitude, so a sqrt curve is useless.
 * Logs give something flat, legible and controllable across absurd magnitudes:
 * 1e9 → 81, 1e24 → 576, 1e60 → 3600, 1e100 → 10000.
 */
export function omegaFor(S: number): number {
  if (!(S > 1)) return 0;
  return Math.floor(OMEGA_K * Math.pow(Math.log10(S), 2));
}

export interface Spend {
  id: string;
  name: string;
  base: number;
  growth: number;
  max: number | null;
  blurb: string;
}

/**
 * §5.3. Ω is *preserved information*, so every purchase is framed as
 * recovering something rather than building something new.
 */
export const SPENDS: Spend[] = [
  {
    id: 'schematics',
    name: 'Recovered schematics',
    base: 40,
    growth: 1.9,
    max: null,
    blurb: 'Begin each epoch with 4 more engines already standing.',
  },
  {
    id: 'calibration',
    name: 'Retained calibration',
    base: 90,
    growth: 2.4,
    max: 8,
    blurb: 'A permanent floor under ε. You never start from nothing again.',
  },
  {
    id: 'memory',
    name: 'Persistent memory',
    base: 120,
    growth: 2.6,
    max: 6,
    blurb: "The demon's buffer carries over, at 40% capacity per level.",
  },
  {
    id: 'collisionRate',
    name: 'Predicted trajectories',
    base: 70,
    growth: 2.1,
    max: 8,
    blurb: 'Brown dwarf collisions arrive 1.6× heavier. The Degenerate era is less lonely.',
  },
  {
    id: 'reconstruct',
    name: 'Reconstructed mechanic',
    base: 900,
    growth: 4,
    max: 3,
    blurb:
      'Buy back one panel this epoch deleted, at a third of its former power. The most expensive thing there is, and the only way anything ever comes back.',
  },
];

export function spendCost(sp: Spend, level: number): number {
  return Math.ceil(sp.base * Math.pow(sp.growth, level));
}

export function levelOf(s: GameState, id: string): number {
  return s.progress.spends[id] ?? 0;
}

export function buySpend(s: GameState, id: string): boolean {
  const sp = SPENDS.find((x) => x.id === id);
  if (!sp) return false;
  const level = levelOf(s, id);
  if (sp.max !== null && level >= sp.max) return false;
  const cost = spendCost(sp, level);
  if (s.currencies.omega < cost) return false;
  s.currencies.omega -= cost;
  s.progress.spends[id] = level + 1;
  return true;
}

/** The ε floor bought by Retained calibration. */
export function epsilonFloor(s: GameState): number {
  const n = levelOf(s, 'calibration');
  return n === 0 ? 0 : 1 - Math.pow(0.72, n);
}

/** Engines you start an epoch with, from Recovered schematics. */
export function startingEngines(s: GameState): number {
  return 1 + 4 * levelOf(s, 'schematics');
}

/** Fraction of demon buffer that survives an epoch boundary. */
export function memoryCarry(s: GameState): number {
  return Math.min(1, 0.4 * levelOf(s, 'memory'));
}

/**
 * A reconstructed mechanic runs at a third of its former power. Which one you
 * get back is fixed per level, cheapest-to-reconstruct first, so the choice is
 * how far you go rather than what you cherry-pick.
 */
const RECONSTRUCT_ORDER: MechanicId[] = ['radiators', 'demon', 'heatEngines'];

export function reconstructed(s: GameState): MechanicId[] {
  return RECONSTRUCT_ORDER.slice(0, levelOf(s, 'reconstruct'));
}

export const RECONSTRUCT_POWER = 1 / 3;

export interface AdvancePreview {
  available: boolean;
  from: EpochId;
  to: EpochId | null;
  omegaGain: number;
  /** Exactly what you are about to lose, spelled out. §5.1 */
  losing: string[];
  reason: string;
}

export function previewAdvance(s: GameState): AdvancePreview {
  const to = nextEpoch(s.progress.epoch);
  const omegaGain = omegaFor(s.currencies.S);
  if (to === null) {
    return { available: false, from: s.progress.epoch, to: null, omegaGain, losing: [], reason: 'There is no next epoch. This is the end of time.' };
  }
  const gate = EPOCHS[to].gate;
  const losing = EPOCHS[to].removes.map((m) => MECHANIC_LABELS[m]);
  if (s.currencies.S < gate) {
    return {
      available: false,
      from: s.progress.epoch,
      to,
      omegaGain,
      losing,
      reason: `Requires S ≥ ${gate.toExponential(0)}. You have ${s.currencies.S.toExponential(2)}.`,
    };
  }
  return { available: true, from: s.progress.epoch, to, omegaGain, losing, reason: '' };
}
