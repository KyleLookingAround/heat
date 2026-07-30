import { DEMON_PHI, K_B, LN2, T_FLOOR } from './constants.ts';
import type { Demon, GameState } from './types.ts';

/**
 * Heat the demon moves from cold to hot per sorted bit.
 *
 * Design spec §3 asserts the demon is "provably a net loss". Rather than
 * assert it with a tuned number, derive it. One bit of sorted information
 * permits at most k·ln2 of entropy reduction elsewhere, so the largest heat
 * transfer Tc → Th a bit can license is the δ that satisfies
 *
 *     δ · (1/Tc − 1/Th) = k · ln2
 *
 * We move φ of that, with φ < 1. Then per bit the ledger is exactly
 *
 *     transfer   −φ · k · ln2      (gradient restored, entropy falls)
 *     erasure    +k · ln2          (irreducible, Landauer)
 *     net        +(1 − φ) · k · ln2   > 0
 *
 * The demon therefore restores gradient and still loses, by a margin that no
 * upgrade can touch, because φ is not an upgradeable quantity. Note also that
 * δ *grows* as the gradient closes: sorting a nearly-equilibrated system moves
 * more heat per bit, which is why the demon stays useful right to the end.
 */
export function demonDelta(Tc: number, Th: number): number {
  const gap = 1 / Math.max(T_FLOOR, Tc) - 1 / Math.max(T_FLOOR, Th);
  if (gap <= 0) return 0;
  return (DEMON_PHI * K_B * LN2) / gap;
}

/** The Landauer bound: the least energy that can erase one bit at Tc. */
export function landauerPerBit(Tc: number): number {
  return K_B * Tc * LN2;
}

/** What erasing `bits` actually costs, including the overhead λ. §3.1 */
export function eraseEnergy(bits: number, Tc: number, lambda: number): number {
  return bits * landauerPerBit(Tc) * (1 + Math.max(0, lambda));
}

/** The entropy erasure makes. Irreducible — λ does not appear. §3.1 */
export function eraseEntropy(bits: number): number {
  return bits * K_B * LN2;
}

/** How long a full wipe will stall the demon for, seconds. */
export function eraseDuration(d: Demon): number {
  return d.omegaRate > 0 ? d.capacity / d.omegaRate : Infinity;
}

export interface DemonStep {
  bitsSorted: number;
  heatMoved: number;
  bitsErased: number;
  energySpent: number;
  entropyMade: number;
  /** True while the wipe is stalling the demon. */
  erasing: boolean;
  /** True the first time the player is at the Landauer floor with λ = 0. */
  hitLandauer: boolean;
}

const ZERO: DemonStep = {
  bitsSorted: 0,
  heatMoved: 0,
  bitsErased: 0,
  energySpent: 0,
  entropyMade: 0,
  erasing: false,
  hitLandauer: false,
};

/**
 * One tick of the demon. Sorts, fills, then must erase — and during the wipe
 * it restores nothing at all, which is the whole tension of §3.2: a bigger
 * buffer means rarer but longer and more expensive stalls.
 *
 * The wipe is paid for out of Work as it proceeds. If Work runs out mid-wipe
 * the demon is genuinely stuck: it cannot sort, because its memory is full,
 * and it cannot forget, because forgetting costs energy it does not have.
 */
export function stepDemon(s: GameState, dt: number, Tc: number, Th: number): DemonStep {
  const d = s.demon;
  if (!d.enabled) return { ...ZERO };

  const out: DemonStep = { ...ZERO };

  if (d.phase === 'erasing') {
    out.erasing = true;
    const wanted = Math.min(d.erasingLeft, d.omegaRate * dt);
    const perBit = landauerPerBit(Tc) * (1 + Math.max(0, d.lambda));
    const affordable = perBit > 0 ? s.currencies.W / perBit : wanted;
    const bits = Math.max(0, Math.min(wanted, affordable));

    if (bits > 0) {
      const energy = bits * perBit;
      s.currencies.W = Math.max(0, s.currencies.W - energy);
      d.erasingLeft -= bits;
      d.bits = Math.max(0, d.bits - bits);
      out.bitsErased = bits;
      out.energySpent = energy;
      out.entropyMade = eraseEntropy(bits);
    }

    if (d.erasingLeft <= 1e-9) {
      d.phase = 'sorting';
      d.erasingLeft = 0;
      d.bits = 0;
    }
    // λ at zero means the cost above is exactly the Landauer bound, and there
    // is nowhere further to go. Worth stopping the game over, once.
    if (d.lambda <= 0 && !d.sawLandauer) out.hitLandauer = true;
    return out;
  }

  // Sorting.
  const room = Math.max(0, d.capacity - d.bits);
  const bits = Math.min(room, d.sigma * dt);
  if (bits > 0) {
    d.bits += bits;
    out.bitsSorted = bits;
    out.heatMoved = bits * demonDelta(Tc, Th);
  }
  if (d.bits >= d.capacity - 1e-9) {
    d.phase = 'erasing';
    d.erasingLeft = d.bits;
  }
  return out;
}
