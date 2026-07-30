import { MAX_OFFLINE, MIN_OFFLINE, TAU_OFFLINE, T_FLOOR } from './constants.ts';
import { EPOCHS, mechanicsAt, nextEpoch } from './epochs.ts';
import { gateProgress } from './state.ts';
import type { GameState } from './types.ts';

export interface OfflineResult {
  /** Real seconds away. */
  absence: number;
  /** Fractional change in Th − Tc. Negative, always. */
  gradientDelta: number;
  /** Entropy the decay generated. */
  entropyGained: number;
  /** Gate progress before and after, 0..1. */
  thresholdBefore: number;
  thresholdAfter: number;
}

/**
 * Offline progress, inverted. Design spec §6.
 *
 * The universe decays while you are away:
 *
 *   Th → Tc + (Th − Tc)·exp(−t/τ)
 *
 * so you return to *less production* and *more progress toward the next
 * epoch*. There is no way to know whether logging off helped or hurt you, and
 * the game does not tell you — the return screen is deltas only, no judgement.
 *
 * The entropy is computed exactly rather than approximated: relaxing two finite
 * reservoirs toward each other generates
 *
 *   ΔS = Ch·ln(Th′/Th) + Cc·ln(Tc′/Tc)
 *
 * which is non-negative whenever the heat ran downhill, and is the closed form
 * the spec's exponential decay implies.
 */
export function catchUp(s: GameState, nowMs: number): OfflineResult | null {
  const absence = (nowMs - s.lastSeen) / 1000;
  if (!Number.isFinite(absence) || absence < MIN_OFFLINE || s.lastSeen === 0) {
    s.lastSeen = nowMs;
    return null;
  }

  const t = Math.min(absence, MAX_OFFLINE);
  const res = s.reservoirs;
  const live = mechanicsAt(s.progress.epoch);
  const thresholdBefore = gateProgress(s);

  const gradBefore = Math.max(0, res.Th - res.Tc);
  let entropy = 0;

  if (gradBefore > T_FLOOR && live.has('heatEngines')) {
    const ThBefore = res.Th;
    const TcBefore = res.Tc;

    // Relax the hot side toward the cold side.
    const ThAfter = Math.max(T_FLOOR, res.Tc + gradBefore * Math.exp(-t / TAU_OFFLINE));
    const moved = (ThBefore - ThAfter) * res.Ch;
    const TcAfter = TcBefore + moved / res.Cc;

    res.Th = ThAfter;
    res.Tc = TcAfter;

    entropy =
      res.Ch * Math.log(Math.max(T_FLOOR, ThAfter) / Math.max(T_FLOOR, ThBefore)) +
      res.Cc * Math.log(Math.max(T_FLOOR, TcAfter) / Math.max(T_FLOOR, TcBefore));
    entropy = Math.max(0, entropy);

    s.currencies.S += entropy;
    s.currencies.S_loc += entropy;
  }

  // Cosmic time passes at the epoch's scale whether or not you were watching.
  s.progress.clock += (t / 0.1) * EPOCHS[s.progress.epoch].tickYears;

  const gradAfter = Math.max(0, res.Th - res.Tc);
  s.lastSeen = nowMs;

  return {
    absence,
    gradientDelta: gradBefore > 0 ? gradAfter / gradBefore - 1 : 0,
    entropyGained: entropy,
    thresholdBefore,
    thresholdAfter: gateProgress(s),
  };
}

/** Whether there is a next gate to report progress against. */
export function hasGate(s: GameState): boolean {
  return nextEpoch(s.progress.epoch) !== null;
}
