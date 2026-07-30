/**
 * THE LAST GRADIENT — constants.
 *
 * Game units throughout. Temperatures, energies and heat capacities are in
 * arbitrary consistent units; `K_B` is a scaled Boltzmann constant declared
 * on screen rather than hidden, because with the real 1.38e-23 the entire
 * Landauer system would vanish into rounding and §3's teaching moment with it.
 */

/** Real-time seconds per simulation tick. Design spec §2.1. */
export const DT = 0.1;

/** Scaled Boltzmann constant. Reported in-game alongside the true value. */
export const K_B = 1.0;
/** The real one, for the label only. Never used in game maths. */
export const K_B_TRUE = 1.380649e-23;

export const LN2 = Math.LN2;

/** Nothing divides by a temperature below this. */
export const T_FLOOR = 1e-6;

/** ε asymptotes toward this and never reaches it. The second law as a paywall. */
export const EPSILON_CAP = 0.999;

/**
 * Fraction of the Landauer-permitted maximum heat the demon actually moves
 * per sorted bit. Strictly below 1, which is what makes the demon provably a
 * net entropy gain no matter how it is upgraded (see `demonDelta`).
 */
export const DEMON_PHI = 0.72;

/** Local entropy → cold pollution. §2.2: Tc_eff = Tc + κ · S_loc^0.6 */
export const KAPPA = 0.0004;
export const POLLUTION_EXPONENT = 0.6;

/** Offline gradient decay time constant, real seconds. §6. */
export const TAU_OFFLINE = 6 * 3600;

/** Absolute cap on offline catch-up, real seconds. */
export const MAX_OFFLINE = 48 * 3600;
/** Below this, nothing happens — tab-switching is not a mechanic. */
export const MIN_OFFLINE = 30;

/** Negentropy award coefficient. §5.2: Ω = floor(k · (log₁₀ S)²) */
export const OMEGA_K = 1;

/** Floating-point slack for the entropy audit. Not physics. */
export const AUDIT_EPSILON = 1e-9;

/** Epoch 4: proton decay eats the bit budget at this fraction per tick. */
export const PROTON_DECAY_RATE = 2.6e-5;

/** Starting bit budget in Epoch 4, before anything is stored. */
export const BIT_BUDGET_START = 65536;
