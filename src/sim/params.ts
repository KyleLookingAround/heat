import {
  EPS_ISO_HARD_CAP,
  SIGMA_SB,
  T_AMB_BASE,
  T_CMB,
} from './constants.ts';
import { FLUIDS, type Fluid } from './fluids.ts';
import type { GameState, SinkTier } from './types.ts';

/** The sink ladder. Design doc §5, Act IV. */
export interface SinkSpec {
  name: string;
  short: string;
  /** Base radiative sink temperature at baseline ambient, K. */
  base: number;
  /** Effective radiator area multiplier — better coupling, not just colder. */
  areaMult: number;
  /**
   * How much of your own ambient pollution follows you to this sink.
   * Higher tiers decouple you from the mess you made, but never entirely.
   */
  retention: number;
  /** Work cost to climb to this tier. */
  cost: number;
  /** Standing power overhead, W. Orbit is not free. */
  overhead: number;
}

export const SINKS: Record<SinkTier, SinkSpec> = {
  0: { name: 'River Water', short: 'H₂O', base: T_AMB_BASE, areaMult: 1.0, retention: 1.0, cost: 0, overhead: 0 },
  1: { name: 'Atmospheric Stack', short: 'ATM', base: 273.0, areaMult: 2.2, retention: 0.85, cost: 4.0e7, overhead: 400 },
  2: { name: 'Orbital Radiators', short: 'ORB', base: 120.0, areaMult: 4.0, retention: 0.35, cost: 9.0e9, overhead: 4200 },
  3: { name: 'Deep Space', short: 'DS', base: T_CMB, areaMult: 7.0, retention: 0.06, cost: 1.4e12, overhead: 22000 },
};

/**
 * Everything the tick needs, resolved from upgrades, both prestige trees,
 * the working fluid and the sink tier. Recomputed whenever those change —
 * never inside the hot loop.
 */
export interface Params {
  fluid: Fluid;
  /** Heat capacities, J·K⁻¹. */
  Ch: number;
  Cc: number;
  /** Radiator area, m², after sink-tier coupling. */
  aRad: number;
  /**
   * Hot-side casing area, m². Small, and deliberately not upgradeable: it is
   * the term that stops Th diverging and therefore the reason η falls.
   */
  aCasing: number;
  radEmiss: number;
  /** Isentropic efficiency of a single stage. */
  epsIso: number;
  /** The ceiling epsIso is approaching. The phase band buys back part of the gap. */
  isoCap: number;
  /** Combined-cycle stage count. */
  stages: number;
  /** Heat transfer coefficient hot reservoir → engine, W·K⁻¹. */
  throughput: number;
  /** Joules per fuel unit. */
  calorific: number;
  /** Maximum sustainable burn rate, units·s⁻¹. */
  maxBurn: number;
  /** Fuel tank capacity, units. This is the offline-duration upgrade. */
  fuelCap: number;
  /** Fuel harvest rate while online, units·s⁻¹. */
  harvestRate: number;
  /** Heat pump quality, fraction of Carnot COP. */
  epsHp: number;
  /** Demon sorter quality, fraction of the Landauer bound. */
  epsSort: number;
  /** Bits the buffer can hold. */
  infoCap: number;
  /** Thermal noise coefficient: dI/dt = -k · Tc · I. */
  noiseK: number;
  /** Demon overhead multiplier on bits spent. Always > 1. */
  demonWaste: number;
  /** Latent band half-width bonus, fractional. */
  bandBonus: number;
  /** Creep prefactor, s⁻¹. */
  creepK: number;
  /** Creep activation temperature, K. */
  creepTa: number;
  /** Fatigue prefactor per reversal. */
  fatK: number;
  /** Integrity restored per joule of repair power. */
  repairEff: number;
  /** Cold-exergy capture efficiency. */
  coldEff: number;
  /** Standing parasitic load, W. */
  overhead: number;
  /** Effective radiative sink temperature, K. */
  tSink: number;
  /** True once the passive sink has bottomed out at the CMB. */
  atCmbFloor: boolean;
}

function lvl(map: Record<string, number>, id: string): number {
  return map[id] ?? 0;
}

/** Diminishing-returns helper: approaches `cap` from `start` as levels rise. */
function approach(start: number, cap: number, level: number, rate: number): number {
  return cap - (cap - start) * Math.pow(1 - rate, level);
}

export function sinkTemperature(state: GameState): number {
  const spec = SINKS[state.progress.sinkTier];
  const excess = state.reservoirs.Tamb - T_AMB_BASE;
  return Math.max(T_CMB, spec.base + excess * spec.retention);
}

export function deriveParams(state: GameState): Params {
  const u = state.upgrades;
  const n = state.negentropyTree;
  const s = state.structureTree;
  const fluid = FLUIDS[state.progress.fluid];
  const sink = SINKS[state.progress.sinkTier];

  const structThroughput = 1 + 0.25 * lvl(s, 'foundry');
  const structInfo = 1 + 0.5 * lvl(s, 'secondDemon');

  const stages = 1 + lvl(u, 'stages');

  // Isentropic efficiency: bought up, but the cap is a wall you approach and
  // never touch. Negentropy raises how close you may get; it never reaches 1.
  const isoCap = Math.min(EPS_ISO_HARD_CAP, 0.72 + 0.03 * lvl(n, 'polish'));
  const epsIso = approach(0.55, isoCap, lvl(u, 'turbine'), 0.18);

  const aRadRaw = (14 + 6 * lvl(u, 'radiator')) * (1 + 0.15 * lvl(n, 'surface'));
  // Extra combined-cycle stages consume radiator area (§3.4).
  const aRad = (aRadRaw * sink.areaMult) / (1 + 0.18 * (stages - 1));

  const calorific = 4.0e4 * Math.pow(1.55, lvl(u, 'burner')) * (1 + 0.2 * lvl(n, 'calorific'));
  const maxBurn = 0.5 * Math.pow(1.35, lvl(u, 'feed')) * structThroughput;

  const throughput =
    100 * Math.pow(1.42, lvl(u, 'boiler')) * fluid.throughputMult * structThroughput * (1 + 0.12 * lvl(n, 'flow'));

  const massPenalty = 1 + aRadRaw / 900; // more area, more mass, more fuel per K

  return {
    fluid,
    Ch: 2000 * fluid.chMult * Math.pow(1.3, lvl(u, 'hotMass')),
    Cc: 4000 * fluid.ccMult * Math.pow(1.3, lvl(u, 'coldMass')),
    aRad,
    // Grows with plant size, so scaling up never escapes the ceiling — but
    // sub-linearly, so scaling up is still worth doing.
    aCasing: 0.35 * Math.pow(1 + 0.1 * (lvl(u, 'boiler') + lvl(u, 'hotMass')), 0.6) * (1 + 0.25 * (stages - 1)),
    radEmiss: Math.min(0.97, 0.86 + 0.02 * lvl(u, 'coating')),
    epsIso,
    isoCap,
    stages,
    throughput,
    calorific: calorific / massPenalty,
    maxBurn,
    fuelCap: 600 * Math.pow(1.7, lvl(u, 'tank')) * (1 + 0.3 * lvl(s, 'reserve')),
    harvestRate: 0.55 * Math.pow(1.45, lvl(u, 'harvester')),
    epsHp: Math.min(0.85, approach(0.35, 0.85, lvl(u, 'heatPump'), 0.2)),
    epsSort: Math.min(0.95, approach(0.3, 0.9, lvl(u, 'sorter'), 0.22) * (1 + 0.04 * lvl(n, 'sorting'))),
    infoCap: 8000 * Math.pow(1.8, lvl(u, 'buffer')) * structInfo * (1 + 0.25 * lvl(n, 'capacity')),
    noiseK: (2.6e-5 / (1 + 0.35 * lvl(u, 'shield'))) * (1 - 0.06 * lvl(n, 'quiet')),
    demonWaste: Math.max(1.02, 1.45 - 0.03 * lvl(n, 'sorting') - 0.05 * lvl(s, 'secondDemon')),
    bandBonus: 0.25 * lvl(u, 'bandwidth'),
    creepK: (3.0e-4 * fluid.creepMult) / (1 + 0.4 * lvl(u, 'alloy')),
    creepTa: 4000 * (1 + 0.06 * lvl(u, 'alloy')),
    // Each extra stage is another thing to crack (§3.4).
    fatK: (1.2e-4 / (1 + 0.4 * lvl(u, 'alloy'))) * (1 + 0.5 * (stages - 1)),
    repairEff: 2.2e-7 * Math.pow(1.4, lvl(u, 'repairRig')),
    coldEff: Math.min(0.9, 0.25 * Math.pow(1.3, lvl(u, 'cryo'))),
    overhead: (60 + aRadRaw * 3.2 + (stages - 1) * 900 + sink.overhead) * Math.max(0.4, 1 - 0.05 * lvl(n, 'lean')),
    tSink: sinkTemperature(state),
    atCmbFloor: sinkTemperature(state) <= T_CMB + 1e-6,
  };
}

/** Radiated power from a body at T into a sink at Ts through area A. */
export function radiate(emiss: number, area: number, T: number, Ts: number): number {
  return emiss * SIGMA_SB * area * (Math.pow(T, 4) - Math.pow(Ts, 4));
}
