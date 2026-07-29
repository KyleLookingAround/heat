import {
  EPS_ISO_HARD_CAP,
  ETA_HARD_CAP,
  K_B_GAME,
  LN2,
  SIGMA_SB,
  T_FLOOR,
  bitEntropy,
  landauerEnergy,
} from './constants.ts';
import { LATENT_ISO_RECOVERY, latentThroughput, phaseBand, rangePenalty } from './fluids.ts';
import { radiate, type Params } from './params.ts';
import type { EntropyLedger, GameState, RadiatorSplit, Routing, TickReport } from './types.ts';

function normalise4(r: Routing): Routing {
  const t = Math.max(0, r.bank) + Math.max(0, r.cool) + Math.max(0, r.compute) + Math.max(0, r.repair);
  if (t <= 0) return { bank: 1, cool: 0, compute: 0, repair: 0 };
  return {
    bank: Math.max(0, r.bank) / t,
    cool: Math.max(0, r.cool) / t,
    compute: Math.max(0, r.compute) / t,
    repair: Math.max(0, r.repair) / t,
  };
}

function normalise3(r: RadiatorSplit): RadiatorSplit {
  const t = Math.max(0, r.condenser) + Math.max(0, r.heatPump) + Math.max(0, r.erasure);
  if (t <= 0) return { condenser: 1, heatPump: 0, erasure: 0 };
  return {
    condenser: Math.max(0, r.condenser) / t,
    heatPump: Math.max(0, r.heatPump) / t,
    erasure: Math.max(0, r.erasure) / t,
  };
}

const ZERO_LEDGER: EntropyLedger = {
  combustion: 0,
  engine: 0,
  casing: 0,
  radiator: 0,
  heatPump: 0,
  parasitic: 0,
  erasure: 0,
  information: 0,
  leak: 0,
  total: 0,
};

/**
 * Efficiency of an n-stage topping/bottoming train between Th and Tc.
 *
 * Each stage spans an equal temperature ratio r = (Tc/Th)^(1/n) and achieves
 * ε_iso of its own Carnot limit; the train composes as the design doc's
 *   η_total = η₁ + η₂ − η₁·η₂
 * generalised to n stages, i.e. 1 − Π(1 − η_i).
 *
 * This is provably ≤ 1 − Tc/Th for ε_iso ≤ 1, and converges to exactly Carnot
 * as n → ∞ with ε_iso = 1. Combined cycle therefore cannot break the audit —
 * it can only claw back more of a limit it never crosses. It pays when Th/Tc
 * is extreme, which is what makes it the hot path's answer to the Demon.
 */
export function trainEfficiency(Th: number, Tc: number, epsIso: number, stages: number): number {
  if (Th <= Tc) return 0;
  const n = Math.max(1, Math.round(stages));
  const r = Math.pow(Tc / Th, 1 / n);
  const perStage = epsIso * (1 - r);
  return 1 - Math.pow(1 - perStage, n);
}

/** Integrity below this starts costing efficiency and leaking heat (§3.2). */
export const SIGMA_DEGRADE = 0.3;

/**
 * Cap a heat transfer so it approaches equilibrium without overshooting it.
 *
 * Radiative coupling is stiff: a well-cooled plant can have a thermal time
 * constant of a few seconds, so the 60 s step used for offline catch-up would
 * otherwise remove several times more energy than the gap actually contains
 * and fling the reservoir straight through the sink to the floor. Heat flows
 * downhill until the two temperatures meet and then stops; clamping at that
 * point is the correct limit, and because it only ever scales the transfer
 * down it cannot make any entropy term negative.
 */
function approachLimit(qJ: number, T: number, Tsink: number, C: number): number {
  const maxJ = Math.abs(T - Tsink) * C;
  return qJ > 0 ? Math.min(qJ, maxJ) : Math.max(qJ, -maxJ);
}

export interface TickOptions {
  /** Coarse steps skip nothing but are integrated less finely. */
  dt: number;
  /** Offline catch-up: no fuel harvesting, you burn what you buffered (§3, P3). */
  offline?: boolean;
  /** Purge the Demon buffer this tick. */
  purge?: boolean;
}

/**
 * One fixed step of the simulation. Headless, deterministic, no render
 * dependency, no wall-clock reads. Mutates `state` and returns what happened.
 */
export function tick(state: GameState, p: Params, opts: TickOptions): TickReport {
  const dt = opts.dt;
  const res = state.reservoirs;
  const buf = state.buffers;
  const mat = state.materials;
  const ctl = state.controls;

  const ledger: EntropyLedger = { ...ZERO_LEDGER };
  const flags = {
    netNegative: false,
    spiral: false,
    starved: false,
    integrityLow: mat.sigma < SIGMA_DEGRADE,
    forcedVent: false,
    demonSaturated: false,
    deadZone: false,
  };

  const routing = normalise4(ctl.routing);
  const split = normalise3(ctl.radiator);
  const tSink = p.tSink;

  // ---- Fuel -------------------------------------------------------------
  if (!opts.offline) {
    buf.fuel = Math.min(p.fuelCap, buf.fuel + p.harvestRate * dt);
  }
  const changingOver = state.progress.changeover > 0;
  const wantBurn = changingOver ? 0 : Math.min(ctl.burnRate, p.maxBurn);
  const burn = Math.min(wantBurn, buf.fuel / dt);
  flags.starved = burn < wantBurn - 1e-12;
  buf.fuel = Math.max(0, buf.fuel - burn * dt);

  const qIn = burn * p.calorific;
  // How much of the fire the working fluid can actually take. Past the top of
  // its range the fluid has dissociated or boiled dry and simply stops
  // absorbing — the rest goes up the stack. This is what caps Th, and it is
  // why the fluid table's "viable Th" column is the real constraint: you
  // cannot run the hot path on steam, you have to commit to sodium.
  const absorbFrac = rangePenalty(p.fluid, res.Th);
  const qAbsorbed = qIn * absorbFrac;
  const qStack = qIn - qAbsorbed;
  // Fuel exergy becomes heat: the absorbed part in a reservoir at Th, the rest
  // straight to sink. Th is read before the reservoir warms, which understates
  // it and so overstates dS — conservative, in the direction the audit wants.
  ledger.combustion +=
    (qAbsorbed * dt) / Math.max(T_FLOOR, res.Th) + (qStack * dt) / Math.max(T_FLOOR, tSink);
  res.Th += (qAbsorbed * dt) / p.Ch;
  if (qStack > 0) state.run.heatDumped += qStack * dt;

  // ---- Casing loss ------------------------------------------------------
  // The hot reservoir is a hot object in a colder universe, so it radiates
  // whether the engine wants it to or not. This is what puts a ceiling on Th:
  // the loss climbs as Th⁴ while fuel heat climbs only as fast as you can buy
  // burners, so past a few thousand kelvin every extra joule goes out of the
  // casing. Without it η would climb toward 1 and the game would be backwards.
  const qCasing = Math.max(0, radiate(p.radEmiss, p.aCasing, res.Th, tSink));
  if (qCasing > 0) {
    const qCasingJ = approachLimit(qCasing * dt, res.Th, tSink, p.Ch);
    ledger.casing += qCasingJ * (1 / Math.max(T_FLOOR, tSink) - 1 / Math.max(T_FLOOR, res.Th));
    res.Th = Math.max(T_FLOOR, res.Th - qCasingJ / p.Ch);
    state.run.heatDumped += qCasingJ;
  }

  // ---- Extraction -------------------------------------------------------
  const degrade = mat.sigma < SIGMA_DEGRADE ? 0.55 + 0.45 * (mat.sigma / SIGMA_DEGRADE) : 1;
  const band = phaseBand(p.fluid, res.Th, res.Tc, p.bandBonus);
  const phaseMult = latentThroughput(p.fluid, band);
  // Isothermal phase change recovers part of the isentropic loss — see the
  // note on LATENT_ISO_RECOVERY. Still hard-capped below unity.
  const isoInBand = p.epsIso + band * LATENT_ISO_RECOVERY * (p.isoCap - p.epsIso);
  const epsIsoEff = Math.min(EPS_ISO_HARD_CAP, isoInBand) * degrade;

  let qExtracted = 0;
  if (!changingOver && res.Th > res.Tc + 1e-9) {
    const raw = p.throughput * (res.Th - res.Tc) * phaseMult;
    // Never draw the hot reservoir below the cold one inside a single step.
    const headroom = ((res.Th - res.Tc) * p.Ch * 0.5) / dt;
    qExtracted = Math.min(raw, headroom);
  }

  const etaCarnot = res.Th > res.Tc ? 1 - res.Tc / res.Th : 0;
  const etaBase = trainEfficiency(res.Th, res.Tc, epsIsoEff, p.stages);

  // ---- Maxwell's Demon: an honest cheat ---------------------------------
  // Bypass beyond Carnot runs a negative entropy balance in the engine term.
  // We size it by what the buffer can actually pay for, at a markup, so the
  // deficit is always covered by the information spent. Nothing is fudged.
  let eta = etaBase;
  let bitsSpent = 0;
  const qExtJ = qExtracted * dt;
  if (ctl.demonBypass > 0 && buf.info > 0 && qExtJ > 0 && etaCarnot > 0) {
    const affordable = buf.info / p.demonWaste;
    const dEtaAffordable = (affordable * K_B_GAME * LN2 * res.Tc) / qExtJ;
    const ceiling = Math.min(ETA_HARD_CAP, etaCarnot + 0.35);
    const dEtaWanted = Math.max(0, ceiling - etaBase) * ctl.demonBypass;
    const dEta = Math.min(dEtaWanted, dEtaAffordable);
    if (dEta > 0) {
      eta = etaBase + dEta;
      // Deficit is nonzero only for the part of η that exceeds Carnot.
      const excess = Math.max(0, eta - Math.max(etaCarnot, etaBase));
      const deficit = (qExtJ * excess) / res.Tc;
      bitsSpent = Math.min(buf.info, (deficit / (K_B_GAME * LN2)) * p.demonWaste);
      buf.info -= bitsSpent;
    }
    flags.demonSaturated = dEtaAffordable < dEtaWanted;
  }
  eta = Math.max(0, Math.min(ETA_HARD_CAP, eta));

  const wGross = eta * qExtracted;
  const qWaste = qExtracted - wGross;

  // Engine entropy: -Q_ext/Th + Q_waste/Tc. Negative only when the Demon is
  // spending, and then only by less than the information term below repays.
  ledger.engine += -(qExtJ / Math.max(T_FLOOR, res.Th)) + (qWaste * dt) / Math.max(T_FLOOR, res.Tc);

  res.Th -= qExtJ / p.Ch;
  res.Tc += (qWaste * dt) / p.Cc;

  // ---- Routing ----------------------------------------------------------
  let rt = routing;
  if (ctl.governor) rt = applyGovernor(rt, res.Tc, ctl.governorSetpoint);

  const pCool = wGross * rt.cool;
  const pCompute = wGross * rt.compute;
  const pRepair = wGross * rt.repair;
  const pBank = wGross * rt.bank;

  // ---- Cooling: heat pumps against Tc -----------------------------------
  const aHp = p.aRad * split.heatPump;
  let tRej = tSink;
  let qLift = 0;
  let coldMade = 0;
  const tcPump = res.Tc;
  if (pCool > 0) {
    // The rejection radiator must shed everything the pump moves, and its
    // temperature floats up to make that happen. Starve it of area and the
    // COP collapses — this is what makes §3.6 a real decision.
    const guessRej = aHp > 1e-6 ? Math.pow(Math.pow(tSink, 4) + (pCool * 3) / (p.radEmiss * SIGMA_SB * aHp), 0.25) : tSink + 400;
    tRej = Math.max(tSink, Math.min(guessRej, tSink + 900));
    const denom = Math.max(tRej - res.Tc, 0.5);
    const cop = (p.epsHp * res.Tc) / denom;
    const wanted = cop * pCool;
    const maxLift = ((res.Tc - T_FLOOR) * p.Cc) / dt;
    qLift = Math.max(0, Math.min(wanted, maxLift));

    const qRej = qLift + pCool;
    ledger.heatPump += -((qLift * dt) / Math.max(T_FLOOR, res.Tc)) + (qRej * dt) / Math.max(T_FLOOR, tRej);
    res.Tc -= (qLift * dt) / p.Cc;
    state.run.heatDumped += qRej * dt;

    // Cold-exergy accrues only when you are holding below your passive sink,
    // i.e. when cold has to be manufactured rather than found (Act V).
    if (res.Tc < tSink) {
      coldMade = p.coldEff * qLift * (tSink / Math.max(T_FLOOR, res.Tc) - 1) * dt;
      buf.cold += coldMade;
    }
  }
  flags.deadZone = res.Tc > tSink && res.Tc - tSink < 12 && qWaste > 0;

  // ---- Compute: sorting fills the buffer --------------------------------
  // Bits created are bounded by the Landauer content of the energy dissipated,
  // times a sorter efficiency < 1. That bound is what keeps the pair
  // (parasitic + information) non-negative.
  let bitsSorted = 0;
  const tcSort = res.Tc;
  if (pCompute > 0) {
    const perBit = K_B_GAME * res.Tc * LN2;
    bitsSorted = perBit > 0 ? (p.epsSort * pCompute * dt) / perBit : 0;
    const room = Math.max(0, p.infoCap - buf.info);
    bitsSorted = Math.min(bitsSorted, room);
    buf.info += bitsSorted;
  }

  // ---- Repair -----------------------------------------------------------
  if (pRepair > 0) {
    mat.sigma = Math.min(1, mat.sigma + p.repairEff * pRepair * dt);
  }

  // ---- Parasitic heat ---------------------------------------------------
  // Compute, repair and the standing plant load all end up as heat in the
  // cold reservoir. This is Q_parasitic in §2.2 and the engine of the spiral.
  const pOverhead = p.overhead;
  const wasteCompute = pCompute;
  const wasteRepair = pRepair * 0.35;
  const parasiticW = wasteCompute + wasteRepair + pOverhead;
  ledger.parasitic += (parasiticW * dt) / Math.max(T_FLOOR, res.Tc);
  res.Tc += (parasiticW * dt) / p.Cc;

  // Flow leaks once the hardware is compromised (§3.2). Only ever down the
  // gradient: extraction and parasitics can push Tc past Th inside a step,
  // and a leak that ran uphill would be a free entropy decrease.
  if (mat.sigma < SIGMA_DEGRADE && res.Th > res.Tc) {
    const leakW = (1 - mat.sigma / SIGMA_DEGRADE) * 0.12 * Math.max(0, qExtracted);
    if (leakW > 0) {
      ledger.leak += leakW * dt * (1 / Math.max(T_FLOOR, res.Tc) - 1 / Math.max(T_FLOOR, res.Th));
      res.Th -= (leakW * dt) / p.Ch;
      res.Tc += (leakW * dt) / p.Cc;
    }
  }

  // ---- Information decay ------------------------------------------------
  // dI/dt = -k · Tc · I. Hot running erases the buffer whether you like it
  // or not: the Demon is a cold-path weapon for two reinforcing reasons.
  let bitsDecayed = 0;
  if (buf.info > 0) {
    const keep = Math.exp(-p.noiseK * res.Tc * dt);
    bitsDecayed = buf.info * (1 - keep);
    buf.info -= bitsDecayed;
  }

  // ---- Landauer erasure -------------------------------------------------
  let bitsErased = 0;
  if (opts.purge && buf.info > 0) {
    bitsErased = buf.info;
    buf.info = 0;
    const energy = landauerEnergy(bitsErased, res.Tc);
    // A dedicated cold-plate radiator can dump some of it straight to sink;
    // whatever it cannot handle lands in Tc immediately, as it should.
    const aEr = p.aRad * split.erasure;
    const directCap = Math.max(0, radiate(p.radEmiss, aEr, res.Tc, tSink)) * dt;
    const direct = Math.min(energy, directCap);
    const intoTc = energy - direct;
    ledger.erasure += direct / Math.max(T_FLOOR, tSink) + intoTc / Math.max(T_FLOOR, res.Tc);
    res.Tc += intoTc / p.Cc;
    state.run.heatDumped += direct;
  }

  // Information is negentropy: S_info = -k_B·ln2·I. Sorting drives this
  // negative and the parasitic term pays for it; spending, decay and erasure
  // all drive it positive.
  const dInfo = bitsSorted - bitsSpent - bitsDecayed - bitsErased;
  ledger.information += -bitEntropy(dInfo);

  // ---- Condenser --------------------------------------------------------
  // (Tc⁴ − T_sink⁴) is load-bearing: cooling genuinely approaches zero near
  // the sink. That is the dead zone, and it is meant to be felt.
  const aCond = p.aRad * split.condenser;
  const qRad = radiate(p.radEmiss, aCond, res.Tc, tSink);
  const qRadJ = approachLimit(qRad * dt, res.Tc, tSink, p.Cc);
  ledger.radiator += qRadJ * (1 / Math.max(T_FLOOR, tSink) - 1 / Math.max(T_FLOOR, res.Tc));
  res.Tc -= qRadJ / p.Cc;
  if (qRadJ > 0) state.run.heatDumped += qRadJ;

  // ---- Integrity --------------------------------------------------------
  const dSigmaCreep = p.creepK * Math.exp(-p.creepTa / Math.max(T_FLOOR, res.Th)) * dt;
  mat.sigma = Math.max(0, mat.sigma - dSigmaCreep);
  const dSigmaFatigue = accrueFatigue(state, p, res.Th);

  res.Th = Math.max(T_FLOOR, res.Th);
  res.Tc = Math.max(T_FLOOR, res.Tc);

  if (mat.sigma <= 0) {
    flags.forcedVent = true;
    emergencyVent(state, p);
  }

  // ---- Banking ----------------------------------------------------------
  const wNet = pBank - pOverhead;
  buf.work = Math.max(0, buf.work + wNet * dt);
  if (wNet > 0) state.progress.lifetimeWork += wNet * dt;
  flags.netNegative = wNet < 0;
  // The plant always runs net-negative for the first seconds while Th climbs
  // off ambient. A spiral is a failure to recover, not a failure to start.
  flags.spiral = wNet < 0 && buf.work < pOverhead * 60 && state.run.elapsed > 45;

  // ---- Run accounting ---------------------------------------------------
  ledger.total =
    ledger.combustion +
    ledger.engine +
    ledger.casing +
    ledger.radiator +
    ledger.heatPump +
    ledger.parasitic +
    ledger.erasure +
    ledger.information +
    ledger.leak;

  state.run.elapsed += dt;
  state.run.effWorkIntegral += eta * wGross * dt;
  state.run.entropyTotal += ledger.total;
  state.progress.lifetimeEntropy += ledger.total;
  if (eta > state.run.peakEta) state.run.peakEta = eta;
  if (wGross > state.run.peakWork) state.run.peakWork = wGross;
  if (changingOver) state.progress.changeover = Math.max(0, state.progress.changeover - dt);

  return {
    dt,
    qIn,
    qAbsorbed,
    qStack,
    qExtracted,
    qWaste,
    qRad,
    qCasing,
    qLift,
    tRej,
    tcPump,
    tcSort,
    etaCarnot,
    eta,
    etaPlant: qIn > 0 ? wGross / qIn : 0,
    etaBase,
    wGross,
    wNet,
    pCool,
    pCompute,
    pRepair,
    pBank,
    wasteCool: pCool,
    wasteCompute,
    wasteRepair,
    bitsSorted,
    bitsSpent,
    bitsDecayed,
    bitsErased,
    inPhaseBand: band,
    phaseMultiplier: phaseMult,
    coldMade,
    dSigmaCreep,
    dSigmaFatigue,
    tSink,
    ledger,
    flags,
  };
}

/**
 * Cycle fatigue via a reversal detector — a stripped-down rainflow count.
 * Fatigue accrues on thermal *excursions*, not on running hot, which is what
 * puts the Demon's burst/purge rhythm and the material system into genuine
 * tension instead of parallel trees (§3.2).
 */
function accrueFatigue(state: GameState, p: Params, Th: number): number {
  const mat = state.materials;
  const rising = Th > mat.fatigueRef;
  if (mat.fatigueRising === rising) {
    if (rising ? Th > mat.fatigueRef : Th < mat.fatigueRef) mat.fatigueRef = Th;
    return 0;
  }
  const swing = Math.abs(Th - mat.fatigueRef);
  mat.fatigueRising = rising;
  if (swing < 2) return 0;
  const damage = p.fatK * Math.pow(swing / 150, 3);
  mat.fatigueRef = Th;
  mat.sigma = Math.max(0, mat.sigma - damage);
  return damage;
}

/**
 * Emergency vent. Dumps the hot reservoir to the sink instantly.
 * Lose the run's momentum, keep the run (§3.1).
 */
export function emergencyVent(state: GameState, p: Params): void {
  const res = state.reservoirs;
  const target = Math.max(p.tSink, res.Tc);
  const dumped = Math.max(0, (res.Th - target) * p.Ch);
  state.run.heatDumped += dumped;
  // The dump is irreversible: heat leaves at Th and arrives at the sink.
  state.run.entropyTotal += dumped * (1 / Math.max(T_FLOOR, p.tSink) - 1 / Math.max(T_FLOOR, res.Th));
  res.Th = target;
  state.materials.fatigueRef = target;
}

/**
 * The governor holds ratios and floors. It cannot chase a phase band or time
 * a purge — it keeps you alive while you are away, it does not play for you.
 */
function applyGovernor(r: Routing, Tc: number, setpoint: number): Routing {
  if (Tc <= setpoint) return r;
  const urgency = Math.min(0.75, (Tc - setpoint) / 120);
  const floor = Math.max(r.cool, urgency);
  const rest = 1 - floor;
  const others = r.bank + r.compute + r.repair;
  if (others <= 0) return { bank: rest, cool: floor, compute: 0, repair: 0 };
  return {
    bank: (r.bank / others) * rest,
    cool: floor,
    compute: (r.compute / others) * rest,
    repair: (r.repair / others) * rest,
  };
}
