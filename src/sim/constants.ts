/**
 * Physical and scaled constants.
 *
 * Where a constant is real, it is real. Where it has been scaled to make the
 * game legible at human timescales, it says so and carries its true value
 * alongside — the ledger panel surfaces both. Design doc §8, "Landauer scaling
 * out of relevance": players who know the physics will check, so don't pretend.
 */

/** Stefan-Boltzmann constant, W·m⁻²·K⁻⁴. Real. */
export const SIGMA_SB = 5.670374419e-8;

/** Boltzmann constant, J·K⁻¹. Real — reported, never used for game maths. */
export const K_B_TRUE = 1.380649e-23;

/**
 * Scaled Boltzmann constant, J·K⁻¹·bit⁻¹.
 *
 * With the true k_B, erasing the entire Demon buffer at 300 K costs on the
 * order of 1e-17 J and the whole Information system vanishes into rounding.
 * The game runs on a scaled constant so that Landauer erasure is a real cost
 * you can feel. Every entropy term in the ledger uses this same value, so the
 * dS ≥ 0 audit remains exact — it is a change of units, not a change of law.
 */
export const K_B_GAME = 1.0e-3;

export const LN2 = Math.LN2;

/** Energy to erase one bit at temperature T, in joules. E = k_B · T · ln2. */
export function landauerEnergy(bits: number, T: number): number {
  return bits * K_B_GAME * T * LN2;
}

/** Entropy carried by n bits of sorted state, J·K⁻¹. Information is negentropy. */
export function bitEntropy(bits: number): number {
  return bits * K_B_GAME * LN2;
}

/** Cosmic microwave background temperature, K. The floor. Real. */
export const T_CMB = 2.72548;

/** Absolute floor for any temperature the sim will divide by. */
export const T_FLOOR = 0.05;

/** Isentropic efficiency can be bought up but never reaches unity. */
export const EPS_ISO_HARD_CAP = 0.92;

/** No engine in the game may report an efficiency above this, Demon included. */
export const ETA_HARD_CAP = 0.98;

/** Fixed simulation timestep, seconds. Design doc §9. */
export const DT = 0.1;

/** Coarse timestep used for offline catch-up, seconds. */
export const DT_OFFLINE = 60;

/** Baseline ambient at the start of a Recurrence cycle, K. */
export const T_AMB_BASE = 288.15;

/**
 * Hard ceiling on how far T_amb may rise within a single Recurrence cycle.
 * Guard rail against unwinnable saves (§8).
 */
export const T_AMB_MAX_RISE = 90;

/** Tolerance for the entropy audit. Floating point, not physics. */
export const AUDIT_EPSILON = 1e-9;
