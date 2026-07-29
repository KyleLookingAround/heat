import { DT_OFFLINE, SIGMA_SB } from './constants.ts';
import { tick } from './engine.ts';
import { addLedger, emptyLedger } from './ledger.ts';
import { deriveParams, type Params } from './params.ts';
import type { EntropyLedger, GameState } from './types.ts';

export interface OfflineResult {
  /** Wall-clock seconds that elapsed. */
  elapsed: number;
  /** Seconds actually simulated before the tank ran dry. */
  simulated: number;
  workGained: number;
  fuelBurned: number;
  ambientDrift: number;
  ranDry: boolean;
  ledger: EntropyLedger;
}

/** Nothing accrues below this, to stop tab-switching from being a mechanic. */
const MIN_OFFLINE = 30;
/** Absolute ceiling on catch-up, seconds. Twelve hours. */
const MAX_OFFLINE = 12 * 3600;
/** Hard cap on integrator steps so a stiff plant cannot hang the load. */
const MAX_STEPS = 40_000;
/** Never integrate more finely than this offline, however stiff it gets. */
const MIN_STEP = 0.5;

/**
 * Largest timestep that still resolves the plant's thermal response.
 *
 * Radiative coupling is stiff and gets stiffer the bigger the radiator: the
 * cold reservoir's time constant is C_c / (dQ_rad/dTc) = C_c / (4·ε·σ·A·Tc³),
 * which for a late-game plant is a few seconds — far shorter than the 60 s
 * the design doc suggests for coarse catch-up. Stepping past it does not just
 * lose accuracy, it flings the reservoir through the sink and craters the
 * player's plant while they are not even watching. So take the nominal coarse
 * step only when the plant can actually absorb it.
 */
function stableStep(state: GameState, p: Params): number {
  const { Tc, Th } = state.reservoirs;
  const kCold = 4 * p.radEmiss * SIGMA_SB * p.aRad * Tc * Tc * Tc;
  const kHot = 4 * p.radEmiss * SIGMA_SB * p.aCasing * Th * Th * Th + p.throughput;
  const tauCold = p.Cc / Math.max(1e-6, kCold);
  const tauHot = p.Ch / Math.max(1e-6, kHot);
  const tau = Math.min(tauCold, tauHot);
  return Math.max(MIN_STEP, Math.min(DT_OFFLINE, tau * 0.4));
}

/**
 * Offline catch-up. Design doc §3 (P3) and §9.
 *
 * There is no closed form for the cooling ODE worth trusting, so this runs the
 * real sim on coarse steps — 60 s where the plant is slow enough to take it,
 * shorter where the radiator makes it stiff (see `stableStep`). Crucially it
 * runs with `offline: true`, which
 * disables fuel harvesting: while you were away you were radiating and burning
 * what was in the tank, and when the tank emptied you stopped. That makes fuel
 * buffer capacity the offline-duration upgrade, rather than bolting a separate
 * idle mechanic onto the side of the game.
 */
export function catchUp(state: GameState, nowMs: number): OfflineResult | null {
  const elapsed = (nowMs - state.lastSeen) / 1000;
  const ledger = emptyLedger();
  if (!Number.isFinite(elapsed) || elapsed < MIN_OFFLINE || state.lastSeen === 0) {
    state.lastSeen = nowMs;
    return null;
  }

  const budget = Math.min(elapsed, MAX_OFFLINE);
  const workBefore = state.buffers.work;
  const fuelBefore = state.buffers.fuel;
  const ambBefore = state.reservoirs.Tamb;

  let simulated = 0;
  let ranDry = false;
  let params = deriveParams(state);
  let sinceRederive = 0;
  let steps = 0;

  while (simulated < budget && steps < MAX_STEPS) {
    const dt = Math.min(stableStep(state, params), budget - simulated);
    steps++;
    const report = tick(state, params, { dt, offline: true });
    addLedger(ledger, report.ledger);
    simulated += dt;
    sinceRederive += dt;
    // The fluid can change state and integrity can cross thresholds; refresh
    // derived params periodically rather than every coarse step.
    if (sinceRederive >= 600) {
      params = deriveParams(state);
      sinceRederive = 0;
    }
    if (state.buffers.fuel <= 0 && report.qIn <= 0) {
      ranDry = true;
      // Keep radiating: the plant cools toward sink whether you are here or not.
      let cooled = 0;
      const remaining = budget - simulated;
      for (let i = 0; i < 2000 && cooled < remaining; i++) {
        const step = Math.min(stableStep(state, params), remaining - cooled);
        const r = tick(state, params, { dt: step, offline: true });
        addLedger(ledger, r.ledger);
        cooled += step;
      }
      simulated += cooled;
      break;
    }
  }

  state.lastSeen = nowMs;
  return {
    elapsed,
    simulated,
    workGained: state.buffers.work - workBefore,
    fuelBurned: Math.max(0, fuelBefore - state.buffers.fuel),
    ambientDrift: state.reservoirs.Tamb - ambBefore,
    ranDry,
    ledger,
  };
}
