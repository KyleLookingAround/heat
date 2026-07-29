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
    bandWidth: 6,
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
 * Latent-heat multiplier on Q_extracted for a hot-side temperature.
 *
 * Full bonus inside ±width, then a linear shoulder out to ±2·width so the
 * player can see the band slipping away rather than falling off a cliff.
 */
export function phaseMultiplier(fluid: Fluid, Th: number, widthBonus: number): number {
  if (fluid.Tboil === null || fluid.latentMult <= 1) return 1;
  const w = fluid.bandWidth * (1 + widthBonus);
  if (w <= 0) return 1;
  const d = Math.abs(Th - fluid.Tboil);
  if (d <= w) return fluid.latentMult;
  if (d >= 2 * w) return 1;
  const t = (2 * w - d) / w;
  return 1 + (fluid.latentMult - 1) * t;
}

/**
 * How well the fluid works at this hot-side temperature, 0–1.
 * Outside the usable range the engine does not stop, it just gets bad.
 */
export function rangePenalty(fluid: Fluid, Th: number): number {
  if (Th >= fluid.ThMin && Th <= fluid.ThMax) return 1;
  const over = Th > fluid.ThMax ? Th - fluid.ThMax : fluid.ThMin - Th;
  const span = Math.max(50, (fluid.ThMax - fluid.ThMin) * 0.35);
  return Math.max(0.15, 1 - over / span);
}
