import {
  DEMON_PHI,
  K_B,
  KAPPA,
  LN2,
  POLLUTION_EXPONENT,
  PROTON_DECAY_RATE,
  T_FLOOR,
} from './constants.ts';
import { stepDemon } from './demon.ts';
import { EPOCHS, mechanicsAt } from './epochs.ts';
import { ACCRETION_EFFICIENCY, BH_C2, accrete, capacity, evaporate } from './holes.ts';
import { fusionRate, infallRate } from './upgrades.ts';
import type { GameState, MechanicId, TickReport } from './types.ts';

/** Heat drawn per engine per tick before the throughput multiplier. */
export const Q0 = 2.0e4;

/** Hawking energy converted to Work at this rate. Epoch 3's whole economy. */
export const HAWKING_WORK = 0.35;

/** Radiation carries more entropy than the horizon loses. Schwarzschild ≈ 4/3. */
export const HAWKING_ENTROPY_GAIN = 1 / 3;

/** Mean seconds between brown dwarf collisions in Epoch 2. §5.4 */
export const COLLISION_MEAN = 210;
/** Heat one collision delivers to the hot reservoir. */
export const COLLISION_HEAT = 2.2e8;

/**
 * Cold temperature including your own accumulated exhaust. §2.2
 *
 * This is the pressure valve of the whole design: sitting idle and letting
 * S_loc pile up warms the sink you are rejecting into, so efficiency visibly
 * sags and you have to put the entropy somewhere. That somewhere is §4.
 */
export function effectiveTc(s: GameState): number {
  return s.reservoirs.Tc + KAPPA * Math.pow(Math.max(0, s.currencies.S_loc), POLLUTION_EXPONENT);
}

function emptyReport(dt: number): TickReport {
  return {
    dt,
    dQ: 0,
    fusion: 0,
    dW: 0,
    dS: 0,
    etaCarnot: 0,
    etaActual: 0,
    TcEffective: 0,
    pollution: 0,
    bitsSorted: 0,
    demonHeat: 0,
    bitsErased: 0,
    eraseEnergy: 0,
    eraseEntropy: 0,
    hawkingMass: 0,
    hawkingEnergy: 0,
    hawkingReturn: 0,
    accreted: 0,
    accretionEntropy: 0,
    bitsDecayed: 0,
    collision: 0,
    flags: {
      erasing: false,
      fusionDead: false,
      gradientDead: false,
      pollutionCritical: false,
      holeEvaporating: false,
      overCommitted: false,
    },
  };
}

export interface TickOptions {
  dt: number;
  /** Deterministic 0..1 draw, for the Poisson collision process. */
  random?: () => number;
}

/**
 * One tick. Headless, deterministic given its inputs, no wall-clock reads.
 *
 * Entropy bookkeeping is the load-bearing part, so every contribution is
 * signed and non-negative by construction:
 *
 *   engines    ΔQ·(1−ε)·(1/Tc − 1/Th)          zero only for a perfect engine
 *   fusion     Q/Th                            ordered fuel becoming heat
 *   sorting    (1−φ)·bits·k·ln2                measurement at φ < 1
 *   erasure    λ·bits·k·ln2                    overhead above Landauer
 *   Hawking    ⅓·|ΔS_horizon|                  radiation out-entropies the hole
 *   decay      bits·k·ln2                      information destroyed
 *
 * The demon's two halves deserve a note. Sorting moves heat the wrong way, so
 * its *thermal* term is negative — but the register now holds that many bits of
 * random measurement outcome, worth +k·ln2 each, and since the demon only moves
 * φ < 1 of what a bit licenses, the sum is positive. Erasure then dumps
 * bits·k·ln2·(1+λ) of thermal entropy while resetting a register worth
 * bits·k·ln2, netting λ·bits·k·ln2. Drive λ to zero and erasure becomes
 * entropy-neutral overall while remaining irreducibly k·ln2 per bit in heat.
 * That is the Landauer limit stated exactly: you can stop wasting, you cannot
 * stop paying.
 */
export function tick(s: GameState, opts: TickOptions): TickReport {
  const dt = opts.dt;
  const r = emptyReport(dt);
  const live = mechanicsAt(s.progress.epoch);
  const res = s.reservoirs;
  const cur = s.currencies;

  const TcEff = effectiveTc(s);
  r.TcEffective = TcEff;
  r.pollution = TcEff - res.Tc;
  r.flags.pollutionCritical = r.pollution > res.Tc;

  // Total entropy, and the part of it that is loose in your own environment.
  // Anything that falls past a horizon counts toward the score but is not in
  // the room with you any more, so it cannot warm the sink you reject into.
  let dS = 0;
  let dLocal = 0;

  // ---- Fusion: the Stellar era's reason to exist ------------------------
  if (live.has('fusion')) {
    const want = fusionRate(s) * dt;
    const burnt = Math.min(want, s.plant.hydrogen);
    s.plant.hydrogen = Math.max(0, s.plant.hydrogen - burnt);
    if (burnt > 0) {
      res.Th += burnt / res.Ch;
      const e = burnt / Math.max(T_FLOOR, res.Th);
      dS += e;
      dLocal += e;
      r.fusion = burnt;
    }
    r.flags.fusionDead = s.plant.hydrogen <= 0;
  }

  // ---- Brown dwarf collisions: sparse, punctuated, a windfall ----------
  if (live.has('collisions')) {
    s.progress.nextCollision -= dt;
    if (s.progress.nextCollision <= 0) {
      const heat = COLLISION_HEAT * Math.pow(1.6, s.progress.spends['collisionRate'] ?? 0);
      res.Th += heat / res.Ch;
      const e = heat / Math.max(T_FLOOR, res.Th);
      dS += e;
      dLocal += e;
      r.collision = heat;
      const u = opts.random ? opts.random() : 0.5;
      // Exponential inter-arrival, so the wait is memoryless and genuinely lonely.
      s.progress.nextCollision = -Math.log(Math.max(1e-9, u)) * COLLISION_MEAN;
    }
  }

  // ---- The demon --------------------------------------------------------
  if (live.has('demon')) {
    const step = stepDemon(s, dt, TcEff, res.Th);
    r.bitsSorted = step.bitsSorted;
    r.demonHeat = step.heatMoved;
    r.bitsErased = step.bitsErased;
    r.eraseEnergy = step.energySpent;
    r.flags.erasing = step.erasing;

    if (step.heatMoved > 0) {
      // Heat back up the gradient, and the register that paid for it.
      res.Tc = Math.max(T_FLOOR, res.Tc - step.heatMoved / res.Cc);
      res.Th += step.heatMoved / res.Ch;
      const e = (1 - DEMON_PHI) * step.bitsSorted * K_B * LN2;
      dS += e;
      dLocal += e;
    }
    if (step.bitsErased > 0) {
      // The Landauer heat lands in the cold reservoir immediately.
      res.Tc += step.energySpent / res.Cc;
      r.eraseEntropy = step.bitsErased * K_B * LN2;
      const e = Math.max(0, s.demon.lambda) * step.bitsErased * K_B * LN2;
      dS += e;
      dLocal += e;
    }
    if (step.hitLandauer) s.demon.sawLandauer = true;
  }

  // ---- Heat engines -----------------------------------------------------
  if (live.has('heatEngines') && res.Th > TcEff) {
    const etaCarnot = 1 - TcEff / res.Th;
    const draw = Math.min(1, Math.max(0, s.plant.draw));
    const dQwanted = draw * s.plant.N * Q0 * s.plant.M * dt;
    // Never draw the hot side below the cold side inside one step.
    const headroom = Math.max(0, (res.Th - TcEff) * res.Ch * 0.5);
    const dQ = Math.min(dQwanted, headroom);
    const eta = s.plant.epsilon * etaCarnot;
    const dW = eta * dQ;

    r.etaCarnot = etaCarnot;
    r.etaActual = eta;
    r.dQ = dQ;
    r.dW = dW;

    // ΔQ(1−ε)(1/Tc − 1/Th), which is the §2.1 expression simplified. Evaluated
    // at the temperatures the heat was actually drawn and rejected at, before
    // the reservoirs move — using the post-update Th understates it.
    const e =
      dQ * (1 - s.plant.epsilon) * (1 / Math.max(T_FLOOR, TcEff) - 1 / Math.max(T_FLOOR, res.Th));
    dS += e;
    dLocal += e;

    cur.W += dW;
    res.Th -= dQ / res.Ch;
    res.Tc += (dQ - dW) / res.Cc;
  } else if (live.has('heatEngines')) {
    r.flags.gradientDead = true;
  }

  // ---- Accretion: mass in ----------------------------------------------
  if (live.has('holes') && s.plant.matter > 0) {
    const open = Math.min(1, Math.max(0, s.plant.infall));
    const acc = accrete(s, open * infallRate(s) * dt);
    r.accreted = acc.dM;
    r.accretionEntropy = acc.entropy;
    // Score only. It is on the far side of a horizon; it is not your problem.
    dS += acc.entropy;

    if (live.has('hawking') && acc.dM > 0) {
      // §4.3, the reversal: the hole you spent two epochs fearing is now the
      // only thing generating power, and it pays on the way in.
      const energy = acc.dM * BH_C2 * ACCRETION_EFFICIENCY;
      cur.W += energy;
      r.dW += energy;
      r.hawkingEnergy += energy;
    }
  }

  // ---- Black holes: radiation out --------------------------------------
  if (live.has('holes') && s.hole.M > 0) {
    const before = capacity(s.hole);
    const ev = evaporate(s, dt);
    r.hawkingMass = ev.dM;
    r.hawkingEnergy = ev.energy;
    r.hawkingReturn = ev.returned;
    const lost = Math.max(0, before - capacity(s.hole));
    const e = HAWKING_ENTROPY_GAIN * lost;
    dS += e;
    // Radiation comes back out into your environment, unlike what fell in.
    dLocal += e;
    r.flags.holeEvaporating = ev.dM > 0 && s.hole.M > 0;

    if (live.has('hawking')) {
      // §4.3, the reversal: the mechanic you feared is now the only economy.
      cur.W += ev.energy * HAWKING_WORK;
      r.dW += ev.energy * HAWKING_WORK;
    } else if (ev.energy > 0) {
      // Before Epoch 3 it is simply more waste heat, arriving uninvited.
      res.Tc += ev.energy / res.Cc;
    }
  }

  // ---- Proton decay -----------------------------------------------------
  if (live.has('curation')) {
    const lost = s.curation.budget * PROTON_DECAY_RATE * dt;
    s.curation.budget = Math.max(0, s.curation.budget - lost);
    r.bitsDecayed = lost;
    dS += lost * K_B * LN2;
    dLocal += lost * K_B * LN2;
  }

  // ---- Commit -----------------------------------------------------------
  res.Th = Math.max(T_FLOOR, res.Th);
  res.Tc = Math.max(T_FLOOR, res.Tc);
  r.dS = dS;
  cur.S += dS;
  cur.S_loc += Math.min(dLocal, dS);
  s.progress.clock += EPOCHS[s.progress.epoch].tickYears;

  return r;
}

/** Which mechanics are live right now. Convenience for the UI. */
export function liveMechanics(s: GameState): Set<MechanicId> {
  return mechanicsAt(s.progress.epoch);
}
