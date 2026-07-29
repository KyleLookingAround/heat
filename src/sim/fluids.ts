/**
 * Working fluids. Design doc §3.5.
 *
 * The hot/cold axis is a commitment, not a slider: swapping requires a
 * drain/refill downtime during which the engine makes nothing.
 */

export type FluidId = 'water' | 'sco2' | 'sodium' | 'helium';

export interface Fluid {
  id: FluidId;
  name: string;
  short: string;
  /** Usable hot-side range, K. Outside it the engine degrades. */
  ThMin: number;
  ThMax: number;
  /** Heat capacity multipliers applied to the base C_h / C_c. */
  chMult: number;
  ccMult: number;
  /** Boiling point, K. null means no latent band — no phase bonus. */
  Tboil: number | null;
  /** Latent heat multiplier on Q_extracted inside the band. */
  latentMult: number;
  /** Half-width of the band at zero upgrades, K. */
  bandWidth: number;
  /** Multiplier on throughput coefficient — thin fluids move heat faster. */
  throughputMult: number;
  /** Creep multiplier: some fluids are harder on the hardware. */
  creepMult: number;
  /** Seconds of downtime to change into this fluid. */
  changeover: number;
  /** Structure/act gate. */
  unlockAct: number;
  character: string;
}

export const FLUIDS: Record<FluidId, Fluid> = {
  water: {
    id: 'water',
    name: 'Water / Steam',
    short: 'H₂O',
    ThMin: 373,
    ThMax: 650,
    chMult: 1.0,
    ccMult: 1.0,
    Tboil: 373.15,
    latentMult: 2.5,
    bandWidth: 8,
    throughputMult: 1.0,
    creepMult: 1.0,
    changeover: 0,
    unlockAct: 1,
    character: 'Forgiving. High capacity, wide latent band, nothing exotic.',
  },
  sco2: {
    id: 'sco2',
    name: 'Supercritical CO₂',
    short: 'sCO₂',
    ThMin: 550,
    ThMax: 900,
    chMult: 0.65,
    ccMult: 0.8,
    Tboil: null,
    latentMult: 1,
    bandWidth: 0,
    throughputMult: 1.45,
    creepMult: 0.85,
    changeover: 90,
    unlockAct: 3,
    character: 'Steady. No phase band to chase, no phase band to lose.',
  },
  sodium: {
    id: 'sodium',
    name: 'Liquid Sodium',
    short: 'Na',
    ThMin: 700,
    ThMax: 1500,
    chMult: 0.42,
    ccMult: 0.7,
    Tboil: 1156,
    latentMult: 4.0,
    bandWidth: 9,
    throughputMult: 2.1,
    creepMult: 2.4,
    changeover: 150,
    unlockAct: 3,
    character: 'The hot path. Enormous throughput, eats hardware.',
  },
  helium: {
    id: 'helium',
    name: 'Helium',
    short: 'He',
    ThMin: 4,
    ThMax: 300,
    chMult: 0.16,
    ccMult: 0.22,
    Tboil: 4.222,
    latentMult: 3.2,
    bandWidth: 0.6,
    throughputMult: 0.75,
    creepMult: 0.35,
    changeover: 240,
    unlockAct: 5,
    character: 'Endgame cold work. Tiny capacities — everything moves fast.',
  },
};

export const FLUID_ORDER: FluidId[] = ['water', 'sco2', 'sodium', 'helium'];

/**
 * Latent-heat multiplier on Q_extracted. Design doc §2.3.
 *
 * A real cycle changes phase twice — it boils at the hot end and condenses at
 * the cold end — and either one moves enormously more heat per kelvin than a
 * sensible-heat-only cycle does. So the band is checked against *both*
 * reservoirs and the nearer one wins. That is what makes the mechanic land
 * the way the doc describes it: sodium's 1156 K band is a hot-side target for
 * the hot path, while water's 373 K and helium's 4.2 K are condenser-side
 * targets that ambient drift is constantly nudging you off the edge of.
 *
 * Full bonus inside ±width, then a linear shoulder out to ±2·width, so you
 * watch the band slipping rather than falling off a cliff with no warning.
 */
export function phaseBand(fluid: Fluid, Th: number, Tc: number, widthBonus: number): number {
  if (fluid.Tboil === null || fluid.latentMult <= 1) return 0;
  const w = fluid.bandWidth * (1 + widthBonus);
  if (w <= 0) return 0;
  const d = Math.min(Math.abs(Th - fluid.Tboil), Math.abs(Tc - fluid.Tboil));
  if (d <= w) return 1;
  if (d >= 2 * w) return 0;
  return (2 * w - d) / w;
}

/** Throughput multiplier on Q_extracted inside the band. Design doc §2.3. */
export function latentThroughput(fluid: Fluid, band: number): number {
  return 1 + band * (fluid.latentMult - 1);
}

/**
 * The band's efficiency payoff, as a fraction of the gap between the current
 * ε_iso and its cap.
 *
 * The design doc gives the band as a multiplier on Q_extracted alone, but at
 * steady state Q_extracted is pinned by the fuel you burn — so a throughput
 * bonus on its own just drags Th down toward Tc and *costs* you efficiency.
 * The mechanic only does what §2.3 wants it to do if it also pays where phase
 * change actually pays in a real cycle: heat exchanged at constant temperature
 * raises the mean temperature of heat addition (or lowers that of rejection),
 * which recovers more of the Carnot limit. So the band buys back part of the
 * isentropic loss, and that is the reason to chase it.
 */
export const LATENT_ISO_RECOVERY = 0.6;

/**
 * How well the fluid works at this hot-side temperature, 0–1.
 *
 * Outside its range the fluid does not politely lose a fraction of its
 * throughput — it dissociates, or it has not boiled yet. The falloff is
 * therefore hard enough that pushing Th far past ThMax is pointless rather
 * than merely inefficient. This is what makes the Act III fluid fork a real
 * decision instead of a cosmetic one: you cannot run the hot path on steam,
 * you have to commit to sodium and wear the creep.
 */
export function rangePenalty(fluid: Fluid, Th: number): number {
  if (Th >= fluid.ThMin && Th <= fluid.ThMax) return 1;
  const over = Th > fluid.ThMax ? Th - fluid.ThMax : fluid.ThMin - Th;
  const span = Math.max(40, (fluid.ThMax - fluid.ThMin) * 0.3);
  const x = over / span;
  return 1 / (1 + x * x);
}
