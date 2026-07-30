import { EPSILON_CAP } from './constants.ts';
import type { GameState, MechanicId } from './types.ts';

export interface Upgrade {
  id: string;
  name: string;
  /** The mechanic this belongs to. When the mechanic goes, so does this. */
  mechanic: MechanicId;
  base: number;
  growth: number;
  /** null means unlimited tiers. */
  max: number | null;
  /**
   * Last epoch this can be bought in, if it retires early. The aperture retires
   * after Epoch 2: §5.5 wants Epoch 3 to be one panel with one lever, and an
   * aperture you can widen with the income the aperture itself generates is a
   * runaway that ends the epoch in seconds.
   */
  maxEpoch?: 1 | 2 | 3 | 4;
  blurb: string;
  apply: (s: GameState) => void;
}

/**
 * Design spec §2.3. Standard 1.15 exponential on the spam-buy item, steep
 * tiered curves on the multipliers. The novelty is in what the numbers mean,
 * not the shapes.
 */
export const UPGRADES: Upgrade[] = [
  {
    id: 'engine',
    name: 'Heat engine',
    mechanic: 'heatEngines',
    base: 10,
    growth: 1.15,
    max: null,
    blurb: 'One more engine on the gradient. N += 1.',
    apply: (s) => {
      s.plant.N += 1;
    },
  },
  {
    id: 'throughput',
    name: 'Throughput tier',
    mechanic: 'starEngines',
    base: 1e2,
    growth: 5.5,
    max: null,
    blurb: 'Doubles heat drawn per engine. Doubles the rate you destroy the gradient.',
    apply: (s) => {
      s.plant.M *= 2;
    },
  },
  {
    id: 'quality',
    name: 'Engine quality (ε)',
    mechanic: 'heatEngines',
    base: 1e3,
    growth: 4,
    max: null,
    blurb:
      'Closes 18% of the remaining gap to a perfect engine. A perfect engine would generate no entropy and there would be no game — so this asymptotes, and each tier costs four times the last.',
    apply: (s) => {
      s.plant.epsilon = Math.min(EPSILON_CAP, s.plant.epsilon + (1 - s.plant.epsilon) * 0.18);
    },
  },
  {
    id: 'radiator',
    name: 'Radiator',
    mechanic: 'radiators',
    base: 5e2,
    growth: 1.9,
    max: null,
    blurb: 'Grows the cold reservoir 1.35×. A bigger sink warms more slowly.',
    apply: (s) => {
      s.reservoirs.Cc *= 1.35;
    },
  },
  {
    id: 'fusion',
    name: 'Fusion rate',
    mechanic: 'fusion',
    base: 2.5e2,
    growth: 3.6,
    max: null,
    blurb:
      'Doubles the heat fusion returns to the hot reservoir. There is a finite amount of hydrogen and this is the era in which it exists.',
    apply: () => {
      /* read from tier count in deriveParams */
    },
  },

  {
    id: 'infall',
    name: 'Infall aperture',
    mechanic: 'holes',
    base: 8e2,
    growth: 4.2,
    max: null,
    maxEpoch: 2,
    blurb:
      'Triples the mass you can drop past the horizon per second. Area is entropy, and this is the widest door there is.',
    apply: () => {
      /* read from tier count in infallRate */
    },
  },

  // ---- Demon, §3.2. Three axes that trade against each other. ----
  {
    id: 'buffer',
    name: 'Demon buffer',
    mechanic: 'demon',
    base: 4e3,
    growth: 2.4,
    max: null,
    blurb: 'Doubles buffer capacity. Fewer wipes — but each one is longer and costs more at once.',
    apply: (s) => {
      s.demon.capacity *= 2;
    },
  },
  {
    id: 'sort',
    name: 'Sort rate (σ)',
    mechanic: 'demon',
    base: 6e3,
    growth: 2.7,
    max: null,
    blurb: 'Sorts 1.6× faster. More gradient restored, and the buffer fills sooner.',
    apply: (s) => {
      s.demon.sigma *= 1.6;
    },
  },
  {
    id: 'erasure',
    name: 'Erasure efficiency (λ→0)',
    mechanic: 'demon',
    base: 2e4,
    growth: 3.2,
    // Twelve halvings take λ from 3 to below the snap threshold and it lands
    // exactly on zero. There is no thirteenth tier, because there is nowhere
    // for it to go: this is the Landauer limit, and the upgrade list ends here.
    max: 12,
    blurb:
      'Halves the overhead above the Landauer bound. λ can reach zero. It cannot go below it, and no amount of Work will change that.',
    apply: (s) => {
      const next = s.demon.lambda * 0.5;
      s.demon.lambda = next < 1e-3 ? 0 : next;
    },
  },
  {
    id: 'wipe',
    name: 'Wipe rate (ω)',
    mechanic: 'demon',
    base: 1.2e4,
    growth: 3.4,
    max: null,
    blurb: 'Erases 1.7× faster. Shortens the stall, changes nothing about its cost.',
    apply: (s) => {
      s.demon.omegaRate *= 1.7;
    },
  },
];

export function tierOf(s: GameState, id: string): number {
  return s.progress.tiers[id] ?? 0;
}

export function costOf(u: Upgrade, tier: number): number {
  return u.base * Math.pow(u.growth, tier);
}

export function upgradeById(id: string): Upgrade | undefined {
  return UPGRADES.find((u) => u.id === id);
}

/** Fusion heat per tick, from its tier count and remaining hydrogen. */
export function fusionRate(s: GameState): number {
  // At a held operating point the engines can only draw what the stars supply,
  // so this — not throughput — is the Stellar era's real economy. Rate doubles
  // per tier while cost grows 3.6×, so each tier takes ~1.8× as long to afford
  // as the last and the epoch paces itself.
  return 1.0e4 * Math.pow(2.0, tierOf(s, 'fusion'));
}

/** Mass per second the aperture can swallow. */
/**
 * Base infall rate per epoch.
 *
 * Epoch 3 starts enormous on purpose. By then the universe is falling in on its
 * own and §5.5 wants exactly one lever with a solvable optimum — so the dial
 * itself is the decision, not the Work needed to widen it. Opening it wide
 * scores now; holding it back leaves mass behind the horizon to radiate later.
 */
export const EPOCH_INFALL_BASE: Record<number, number> = {
  1: 0.5,
  2: 3.0e4,
  // Fully open, this drains the Black Hole era's whole mass allowance in about
  // eight hours. Nothing widens it; the dial is the entire decision.
  3: 4.0e25,
  4: 0,
};

export function infallRate(s: GameState): number {
  // Rate triples per tier while cost grows 4.2×, so the aperture — not the mass
  // allowance — is what paces an epoch. Without that the allowance is a
  // free-entropy button and the epoch is over in seconds.
  const base = EPOCH_INFALL_BASE[s.progress.epoch] ?? 0;
  return base * Math.pow(3.0, tierOf(s, 'infall'));
}

export function available(u: Upgrade, s: GameState, live: Set<MechanicId>): boolean {
  if (!live.has(u.mechanic)) return false;
  if (u.maxEpoch !== undefined && s.progress.epoch > u.maxEpoch) return false;
  return true;
}

export function buy(s: GameState, id: string, live: Set<MechanicId>): boolean {
  const u = upgradeById(id);
  if (!u || !available(u, s, live)) return false;
  const tier = tierOf(s, id);
  if (u.max !== null && tier >= u.max) return false;
  const cost = costOf(u, tier);
  if (s.currencies.W < cost) return false;
  s.currencies.W -= cost;
  s.progress.tiers[id] = tier + 1;
  u.apply(s);
  return true;
}
