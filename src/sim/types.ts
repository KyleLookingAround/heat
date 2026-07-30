export type EpochId = 1 | 2 | 3 | 4;

/**
 * Every mechanic the game can contain. Epochs *remove* these — the id set is
 * how the UI knows which panels to delete, and how the sim knows what to stop
 * simulating. Design spec §0: each epoch has fewer mechanics than the last.
 */
export type MechanicId =
  | 'fusion'
  | 'starEngines'
  | 'radiators'
  | 'heatEngines'
  | 'demon'
  | 'holes'
  | 'collisions'
  | 'hawking'
  | 'production'
  | 'curation';

export interface Reservoirs {
  /** Hot reservoir temperature. */
  Th: number;
  /** Cold reservoir temperature, before pollution. */
  Tc: number;
  /** Hot heat capacity. */
  Ch: number;
  /** Cold heat capacity. Radiators grow this. */
  Cc: number;
}

export interface Currencies {
  /** Work. Spendable, does not survive an epoch. */
  W: number;
  /** Lifetime entropy. Monotonic, never resets. The headline number. */
  S: number;
  /** Local entropy. A subset of S, viewed as a problem: it warms the sink. */
  S_loc: number;
  /** Negentropy. Preserved information, survives everything. */
  omega: number;
  /** Entropy banked at the moment the current epoch began. */
  S_epochStart: number;
}

export interface Plant {
  /**
   * Fraction of installed capacity actually drawing heat, 0..1.
   *
   * Not in the design spec, and necessary. Every purchase is permanent, so
   * without a throttle a player who over-buys throughput drains Th onto Tc in
   * minutes and the run is dead with no way back — engines cannot be sold. The
   * dial also turns the core loop into the control problem the game wants:
   * draw below supply and the hot side builds, draw above it and you are
   * spending the gradient faster than the stars can replace it.
   */
  draw: number;
  /** Engine count. */
  N: number;
  /** Throughput multiplier, doubled per tier. */
  M: number;
  /** Engine quality, 0 < ε < 1. */
  epsilon: number;
  /** Hydrogen remaining for fusion. Epoch 1 only. */
  hydrogen: number;
  /**
   * Mass available to drop into the black hole, this epoch.
   *
   * Not in the spec, and the gates do not work without it. §5.1 asks for
   * 1e9 → 1e24 → 1e60 lifetime entropy, and no arrangement of finite heat
   * reservoirs reaches those magnitudes — you would need Cc to jump fifteen and
   * then thirty-six orders of magnitude between epochs for no stated reason.
   * Bekenstein–Hawking entropy is the answer the physics already gives: S ∝ M²
   * means a horizon is the highest-entropy thing matter can become, which is
   * precisely why the real universe's entropy budget is black-hole dominated.
   * So each epoch has a mass allowance, and dropping it past a horizon is what
   * carries the score across the orders of magnitude the spec asks for.
   */
  matter: number;
  /** Fraction of infall capacity currently open, 0..1. */
  infall: number;
}

/** §3 — the demon is a three-state machine: sorting, erasing, or stalled. */
export type DemonPhase = 'sorting' | 'erasing' | 'idle';

export interface Demon {
  enabled: boolean;
  phase: DemonPhase;
  /** Bits currently held. */
  bits: number;
  /** Buffer capacity in bits. */
  capacity: number;
  /** Sort rate, bits per second. */
  sigma: number;
  /** Erasure rate, bits per second, during a wipe. */
  omegaRate: number;
  /** Erasure inefficiency. Upgradeable toward zero, never below it. */
  lambda: number;
  /** Bits left to erase in the current wipe. */
  erasingLeft: number;
  /** True once the player has been shown the Landauer wall. */
  sawLandauer: boolean;
}

export interface BlackHole {
  /** Mass. Zero means no hole yet. */
  M: number;
  /** Entropy deposited into it, in game entropy units. */
  stored: number;
}

export interface Curation {
  /** Bits remaining. Proton decay shrinks this forever. */
  budget: number;
  /** Which artifacts are still stored. */
  kept: string[];
  /** The artifact that survived, once the run has ended. */
  ending: string | null;
}

export interface Progress {
  epoch: EpochId;
  /** Cosmic time, years. */
  clock: number;
  /** Mechanics removed so far, cumulative. */
  removed: MechanicId[];
  /** Negentropy purchases, by id. */
  spends: Record<string, number>;
  /** Upgrade tier counts, by id. */
  tiers: Record<string, number>;
  /** One-shot events already shown. */
  seen: string[];
  /** Seed constant carried in from a previous universe, if any. */
  seed: string | null;
  /** How many universes have ended before this one. */
  universes: number;
  /** Seconds until the next brown dwarf collision. Epoch 2. */
  nextCollision: number;
}

export interface GameState {
  version: number;
  reservoirs: Reservoirs;
  currencies: Currencies;
  plant: Plant;
  demon: Demon;
  hole: BlackHole;
  curation: Curation;
  progress: Progress;
  /** Wall-clock ms at last save, for the inverted offline calculation. */
  lastSeen: number;
}

/** What one tick did. Rendered, logged and audited. */
export interface TickReport {
  dt: number;
  /** Heat drawn from the hot reservoir this tick. */
  dQ: number;
  /** Heat added to the hot reservoir by fusion. */
  fusion: number;
  /** Work gained. */
  dW: number;
  /** Entropy generated. Never negative. */
  dS: number;
  etaCarnot: number;
  etaActual: number;
  /** Cold temperature after pollution. */
  TcEffective: number;
  /** How much of Tc_eff is your own exhaust. */
  pollution: number;
  /** Bits sorted, and heat the demon moved cold → hot. */
  bitsSorted: number;
  demonHeat: number;
  /** Bits erased, the energy it cost, and the entropy it made. */
  bitsErased: number;
  eraseEnergy: number;
  eraseEntropy: number;
  /** Hawking mass loss and the energy it released. */
  hawkingMass: number;
  hawkingEnergy: number;
  /** Entropy returned to S_loc by an evaporating hole. */
  hawkingReturn: number;
  /** Mass dropped past the horizon this tick, and the entropy that made. */
  accreted: number;
  accretionEntropy: number;
  /** Bits lost to proton decay. */
  bitsDecayed: number;
  /** A collision fired this tick, and what it delivered. */
  collision: number;
  flags: TickFlags;
}

export interface TickFlags {
  /** The demon is stalled mid-wipe and restoring nothing. */
  erasing: boolean;
  /** Hydrogen is gone. */
  fusionDead: boolean;
  /** Gradient effectively closed — no work available. */
  gradientDead: boolean;
  /** Pollution is now the dominant term in Tc_eff. */
  pollutionCritical: boolean;
  /** The hole is small, hot and dumping entropy back at you. */
  holeEvaporating: boolean;
  /** Bit budget cannot cover what is stored. */
  overCommitted: boolean;
}
