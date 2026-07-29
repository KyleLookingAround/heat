import type { FluidId } from './fluids.ts';

/** Where W_gross goes. Fractions, normalised to sum to 1 by the sim. */
export interface Routing {
  bank: number;
  cool: number;
  compute: number;
  repair: number;
}

/** How the finite radiator area is divided. Fractions, normalised. */
export interface RadiatorSplit {
  condenser: number;
  heatPump: number;
  erasure: number;
}

export type SinkTier = 0 | 1 | 2 | 3;

export interface Reservoirs {
  /** Hot reservoir temperature, K. */
  Th: number;
  /** Cold reservoir temperature, K. */
  Tc: number;
  /** Ambient. The ratchet. K. */
  Tamb: number;
}

export interface Buffers {
  /** Banked Work, J. */
  work: number;
  /** Sorted-state buffer, bits. */
  info: number;
  /** Fuel units in the tank. */
  fuel: number;
  /** Manufactured cold-exergy, J. Act V currency. */
  cold: number;
}

export interface Materials {
  /** Material integrity, 0–1. */
  sigma: number;
  /** Reversal detector state for cycle fatigue. */
  fatigueRef: number;
  fatigueRising: boolean;
}

/** Player-facing controls. The moment-to-moment game. */
export interface Controls {
  routing: Routing;
  radiator: RadiatorSplit;
  /** Fuel burn rate, units·s⁻¹. */
  burnRate: number;
  /** 0–1: how hard the Demon spends its buffer on Carnot bypass. */
  demonBypass: number;
  /** Governor holds ratios and floors. It keeps you alive; it doesn't play well. */
  governor: boolean;
  /** Governor's Tc setpoint, K. */
  governorSetpoint: number;
}

/** Purchased upgrade levels, keyed by upgrade id. */
export type Levels = Record<string, number>;

/** Accumulators that decide the value of a Scram. */
export interface RunStats {
  /** Seconds of simulated time in this run. */
  elapsed: number;
  /** ∫ η · W_gross dt — rewards how well you ran, not how long. */
  effWorkIntegral: number;
  /** Total heat delivered to ambient this run, J. Drives the ratchet. */
  heatDumped: number;
  /** Total entropy generated this run, J·K⁻¹. */
  entropyTotal: number;
  peakEta: number;
  peakWork: number;
}

export interface Progress {
  act: number;
  scrams: number;
  recurrences: number;
  negentropy: number;
  structure: number;
  sinkTier: SinkTier;
  fluid: FluidId;
  /** Seconds remaining of fluid changeover downtime. */
  changeover: number;
  /** Cumulative T_amb rise since the last Recurrence. Capped. */
  ambRise: number;
  /** Work banked across all runs, J. Drives act progression. */
  lifetimeWork: number;
  /** Entropy generated across all runs, J·K⁻¹. Never decreases. */
  lifetimeEntropy: number;
  /** Ids of one-shot events already seen, for tutorial gating. */
  seen: string[];
}

export interface GameState {
  version: number;
  reservoirs: Reservoirs;
  buffers: Buffers;
  materials: Materials;
  controls: Controls;
  upgrades: Levels;
  negentropyTree: Levels;
  structureTree: Levels;
  run: RunStats;
  progress: Progress;
  /** Wall-clock ms of the last save, for offline catch-up. */
  lastSeen: number;
}

/** Every entropy-producing process in a tick, J·K⁻¹. Individually inspectable. */
export interface EntropyLedger {
  combustion: number;
  engine: number;
  /** Hot-side casing losses straight to sink. What stops Th running away. */
  casing: number;
  radiator: number;
  heatPump: number;
  parasitic: number;
  erasure: number;
  information: number;
  leak: number;
  total: number;
}

/** Everything a tick computed. Rendered, logged, and audited. */
export interface TickReport {
  dt: number;
  /** Fuel heat released, W. */
  qIn: number;
  /** Of that, what the working fluid could absorb, W. */
  qAbsorbed: number;
  /** And what went up the stack because the fluid is past its range, W. */
  qStack: number;
  /** Heat drawn from the hot reservoir by the engine, W. */
  qExtracted: number;
  /** Heat rejected by the engine into the cold reservoir, W. */
  qWaste: number;
  /** Net radiator flux out of the cold reservoir, W. Negative means heat in. */
  qRad: number;
  /** Hot-side casing loss, W. Rises as Th⁴ and eventually eats everything. */
  qCasing: number;
  /** Heat lifted by the heat pumps, W. */
  qLift: number;
  /** Heat pump rejection temperature, K. */
  tRej: number;
  /**
   * Cold reservoir temperature at the moment the pump ran, and at the moment
   * the sorter ran. Tc moves several times inside one tick; the invariants
   * (COP ≤ Carnot, bits ≤ Landauer) are only checkable against the value that
   * was actually in force, so the report carries them.
   */
  tcPump: number;
  tcSort: number;
  /** Carnot limit for the current reservoirs. */
  etaCarnot: number;
  /** What the engine actually achieved, Demon included. */
  eta: number;
  /**
   * Overall plant efficiency: W_gross / Q_in, counting the fuel that went up
   * the stack and out of the casing as well as the cycle's own losses.
   *
   * This is the number that goes the wrong way as you scale a plant up.
   * Cycle η rises with Th — a hotter boiler against the same condenser really
   * is a better engine — but past the working fluid's range most of the fire
   * stops being absorbed at all, and the fraction of burnt fuel that becomes
   * work collapses. It peaks early and then falls for the rest of the game.
   */
  etaPlant: number;
  /** Efficiency the engine would have had without the Demon. */
  etaBase: number;
  wGross: number;
  wNet: number;
  /** Per-channel power, W. */
  pCool: number;
  pCompute: number;
  pRepair: number;
  pBank: number;
  /** Waste heat each channel put back into the cold reservoir, W. */
  wasteCool: number;
  wasteCompute: number;
  wasteRepair: number;
  /** Bits created and spent this tick. */
  bitsSorted: number;
  bitsSpent: number;
  bitsDecayed: number;
  bitsErased: number;
  /** How deep in the latent-heat band the fluid is, 0–1. */
  inPhaseBand: number;
  phaseMultiplier: number;
  /** Cold-exergy manufactured this tick, J. */
  coldMade: number;
  /** Integrity lost to creep and to fatigue this tick. */
  dSigmaCreep: number;
  dSigmaFatigue: number;
  /** Effective radiative sink temperature, K. */
  tSink: number;
  ledger: EntropyLedger;
  /** Non-fatal conditions worth showing a lamp for. */
  flags: TickFlags;
}

export interface TickFlags {
  netNegative: boolean;
  spiral: boolean;
  starved: boolean;
  integrityLow: boolean;
  forcedVent: boolean;
  demonSaturated: boolean;
  deadZone: boolean;
}
