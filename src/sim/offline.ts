import { DT_OFFLINE } from './constants.ts';
import { tick } from './engine.ts';
import { addLedger, emptyLedger } from './ledger.ts';
import { deriveParams } from './params.ts';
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

/**
 * Offline catch-up. Design doc §3 (P3) and §9.
 *
 * There is no closed form for the cooling ODE worth trusting, so this runs the
 * real sim at a coarse 60 s step. Crucially it runs with `offline: true`, which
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

  while (simulated < budget) {
    const dt = Math.min(DT_OFFLINE, budget - simulated);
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
      const remaining = budget - simulated;
      const coolSteps = Math.min(remaining / DT_OFFLINE, 240);
      for (let i = 0; i < coolSteps; i++) {
        const r = tick(state, params, { dt: DT_OFFLINE, offline: true });
        addLedger(ledger, r.ledger);
      }
      simulated += coolSteps * DT_OFFLINE;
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
