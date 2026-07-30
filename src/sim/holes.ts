import type { BlackHole, GameState } from './types.ts';

/**
 * Bekenstein–Hawking scaling, in game units. Design spec §4.
 *
 *   S ∝ A ∝ M²      capacity is superlinear in mass
 *   T ∝ 1/M         small holes are hot
 *   lifetime ∝ M³   small holes are brief
 *
 * The superlinear capacity is the point: every unit of mass you feed the hole
 * makes it disproportionately hungrier, so there is a real reason to over-build
 * it early even though the mass could have been engines instead.
 */
export const BH_S_COEFF = 1.0;
export const BH_T_COEFF = 1e6;
/** dM/dt = −BH_EVAP / M², which integrates to lifetime = M³ / (3·BH_EVAP). */
export const BH_EVAP = 1e3;
/** Energy per unit mass. Stands in for c². */
export const BH_C2 = 1e5;
/** Work per unit mass, when feeding the hole. */
export const BH_FEED_COST = 4e2;
/**
 * Fraction of infalling mass-energy released as radiation.
 *
 * §4.3 asks Hawking radiation to be Epoch 3's only energy source. It cannot be:
 * evaporation goes as 1/M², so a horizon built from the epoch's mass allowance
 * radiates something like 1e-28 of a unit per tick — indistinguishable from
 * nothing on any clock the game can display, which is exactly why the real
 * universe has to wait until 1e100 years for it to matter. Accretion is the
 * mechanism that actually makes black holes the brightest objects there are,
 * at a few tens of percent of mc² against fusion's 0.7%. So the horizon still
 * becomes the thing you farm, as the spec intends — it is just the infall that
 * pays, not the evaporation. Evaporation keeps its other job: making a small
 * hole a liability that hands your banked entropy back (§4.2).
 */
export const ACCRETION_EFFICIENCY = 0.1;

export function capacity(h: BlackHole): number {
  return BH_S_COEFF * h.M * h.M;
}

export function hawkingTemperature(h: BlackHole): number {
  return h.M > 0 ? BH_T_COEFF / h.M : 0;
}

/** Remaining lifetime in seconds, at the current mass. */
export function lifetime(h: BlackHole): number {
  return h.M > 0 ? (h.M * h.M * h.M) / (3 * BH_EVAP) : 0;
}

/** Mass lost to Hawking radiation over `dt`. */
export function massLoss(h: BlackHole, dt: number): number {
  if (h.M <= 0) return 0;
  const rate = BH_EVAP / (h.M * h.M);
  return Math.min(h.M, rate * dt);
}

export function freeCapacity(h: BlackHole): number {
  return Math.max(0, capacity(h) - h.stored);
}

/**
 * Bank local entropy. §4.1: this removes it from S_loc — so Tc falls and
 * efficiency recovers — while leaving lifetime S completely untouched. You are
 * not undoing anything. You are moving the mess somewhere it stops bothering
 * you, which is all anyone has ever done with entropy.
 */
export function deposit(s: GameState, amount: number): number {
  const moved = Math.min(Math.max(0, amount), s.currencies.S_loc, freeCapacity(s.hole));
  if (moved <= 0) return 0;
  s.currencies.S_loc -= moved;
  s.hole.stored += moved;
  return moved;
}

/** Spend Work to grow the hole. Mass you would rather have spent on engines. */
export function feed(s: GameState, work: number): number {
  const spend = Math.min(work, s.currencies.W);
  if (spend <= 0) return 0;
  s.currencies.W -= spend;
  const dM = spend / BH_FEED_COST;
  s.hole.M += dM;
  return dM;
}

export interface Accretion {
  dM: number;
  /** Entropy the horizon gained. Nearly all of it is generated, not carried in. */
  entropy: number;
}

/**
 * Drop matter past the horizon.
 *
 * The infalling matter's own entropy is negligible beside the area it becomes,
 * so essentially the whole horizon gain is entropy generated here. This is the
 * single most entropy-productive thing available in the game, which is correct:
 * it is the most entropy-productive thing available in the universe.
 */
export function accrete(s: GameState, mass: number): Accretion {
  const dM = Math.min(Math.max(0, mass), s.plant.matter);
  if (dM <= 0) return { dM: 0, entropy: 0 };
  const before = capacity(s.hole);
  s.plant.matter -= dM;
  s.hole.M += dM;
  return { dM, entropy: Math.max(0, capacity(s.hole) - before) };
}

export interface EvaporationStep {
  dM: number;
  /** Energy radiated away this tick. */
  energy: number;
  /** Stored entropy handed back to S_loc as the horizon shrinks. */
  returned: number;
}

/**
 * Evaporation. §4.2 and §4.3.
 *
 * As the hole shrinks its capacity falls as M², so entropy it was holding
 * comes back — and it comes back into S_loc, where it warms the sink. A small
 * hole is therefore a liability that is actively undoing your cooling. A large
 * one is effectively eternal.
 *
 * The energy is a separate matter. In the Stellar and Degenerate eras it is
 * simply more waste heat. In Epoch 3 it is the only energy there is.
 */
export function evaporate(s: GameState, dt: number): EvaporationStep {
  const h = s.hole;
  if (h.M <= 0) return { dM: 0, energy: 0, returned: 0 };

  const dM = massLoss(h, dt);
  if (dM <= 0) return { dM: 0, energy: 0, returned: 0 };

  const before = capacity(h);
  h.M = Math.max(0, h.M - dM);
  const after = capacity(h);

  // Whatever no longer fits behind the horizon is back in the room with you.
  let returned = 0;
  if (h.stored > after) {
    returned = h.stored - after;
    h.stored = after;
    s.currencies.S_loc += returned;
  }
  void before;

  return { dM, energy: dM * BH_C2, returned };
}
