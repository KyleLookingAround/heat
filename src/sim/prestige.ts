import { T_AMB_BASE, T_AMB_MAX_RISE } from './constants.ts';
import { FLUIDS, type FluidId } from './fluids.ts';
import { SINKS } from './params.ts';
import { resetRun } from './state.ts';
import type { GameState, SinkTier } from './types.ts';

/** Scale reference for the efficiency-work integral, J. */
const NEGENTROPY_REF = 6.0e8;
/** Scale reference for heat dumped to ambient, J. */
const RATCHET_REF = 4.0e10;
/** Kelvin of ambient rise at the reference heat dump. */
const RATCHET_K = 2.4;
/** Cold-exergy reference for Structure, J. */
const STRUCTURE_REF = 5.0e13;

export interface ScramPreview {
  available: boolean;
  negentropy: number;
  ambRise: number;
  reason: string;
}

/**
 * What a Scram is worth.
 *
 * Negentropy comes from ∫ η·W dt, not from elapsed time — an elegant cold run
 * and a brutal hot run can both score well, which is the whole point of P5.
 * The ambient rise comes from heat actually dumped, so the reward and the
 * punishment are measured off two genuinely different quantities.
 */
export function previewScram(s: GameState): ScramPreview {
  const negentropy = Math.floor(3 * Math.pow(s.run.effWorkIntegral / NEGENTROPY_REF, 0.6));
  const scrubbers = s.negentropyTree['scrubbers'] ?? 0;
  const rawRise = RATCHET_K * Math.pow(s.run.heatDumped / RATCHET_REF, 0.5) * Math.max(0.2, 1 - 0.12 * scrubbers);
  const headroom = Math.max(0, T_AMB_MAX_RISE - s.progress.ambRise);
  const ambRise = Math.min(rawRise, headroom);

  if (s.progress.act < 3) {
    return { available: false, negentropy: 0, ambRise, reason: 'Scram is not armed until Act III.' };
  }
  if (negentropy < 1) {
    return { available: false, negentropy, ambRise, reason: 'This run has not earned a full unit of Negentropy yet.' };
  }
  return { available: true, negentropy, ambRise, reason: '' };
}

/**
 * Scram. Vent everything, take the Negentropy, and wear the ambient rise.
 * Always available once armed, always escapes — including out of a spiral.
 */
export function scram(s: GameState): ScramPreview {
  const preview = previewScram(s);
  if (!preview.available) return preview;

  s.progress.negentropy += preview.negentropy;
  s.reservoirs.Tamb += preview.ambRise;
  s.progress.ambRise += preview.ambRise;
  s.progress.scrams += 1;
  resetRun(s);
  updateAct(s);
  return preview;
}

export interface RecurrencePreview {
  available: boolean;
  structure: number;
  reason: string;
}

/**
 * Heat death: you stop fighting, everything equalises, and there is no more
 * gradient to run an engine on. Poincaré does the rest.
 */
export function previewRecurrence(s: GameState): RecurrencePreview {
  const structure = 1 + Math.floor(Math.log2(s.buffers.cold / STRUCTURE_REF + 1));
  if (s.progress.act < 6) {
    return { available: false, structure, reason: 'Recurrence is not reachable before Act VI.' };
  }
  const { Th, Tc, Tamb } = s.reservoirs;
  if (Th - Tc > 2) {
    return { available: false, structure, reason: `Reservoirs are still ${(Th - Tc).toFixed(1)} K apart. Let them equalise.` };
  }
  if (Math.abs(Tc - Tamb) > 2) {
    return { available: false, structure, reason: 'The cold reservoir has not reached ambient. Stop cooling and wait.' };
  }
  return { available: true, structure, reason: '' };
}

/** Hard reset. T_amb, the sink ladder, the fluids and the Negentropy tree all go. */
export function recurrence(s: GameState): RecurrencePreview {
  const preview = previewRecurrence(s);
  if (!preview.available) return preview;

  s.progress.structure += preview.structure;
  s.progress.recurrences += 1;
  s.progress.negentropy = 0;
  s.negentropyTree = {};
  s.progress.ambRise = 0;
  s.reservoirs.Tamb = T_AMB_BASE;
  s.buffers.cold = 0;
  s.progress.sinkTier = Math.min(3, s.structureTree['headStart'] ?? 0) as SinkTier;
  resetRun(s);
  s.progress.act = 1;
  updateAct(s);
  return preview;
}

/** Act thresholds. One new system at a time, and Act I is deliberately bare. */
export function updateAct(s: GameState): number {
  const p = s.progress;
  let act = 1;
  if (p.lifetimeWork >= 2.5e6) act = 2;
  if (p.lifetimeWork >= 2.0e8) act = 3;
  if (p.scrams >= 1) act = Math.max(act, 4);
  if (p.sinkTier >= 2 && p.scrams >= 4) act = Math.max(act, 5);
  if (p.sinkTier >= 3 && s.buffers.cold > 0) act = Math.max(act, 6);
  p.act = Math.max(p.act === 1 ? 1 : p.act, act);
  // Acts never regress within a Recurrence, but a hard reset starts over.
  p.act = act > p.act ? act : p.act;
  return p.act;
}

export function sinkCost(tier: SinkTier): number {
  return SINKS[tier].cost;
}

export function canClimbSink(s: GameState): boolean {
  const next = (s.progress.sinkTier + 1) as SinkTier;
  if (next > 3) return false;
  if (s.progress.act < 4) return false;
  return s.buffers.work >= SINKS[next].cost;
}

export function climbSink(s: GameState): boolean {
  if (!canClimbSink(s)) return false;
  const next = (s.progress.sinkTier + 1) as SinkTier;
  s.buffers.work -= SINKS[next].cost;
  s.progress.sinkTier = next;
  updateAct(s);
  return true;
}

/**
 * Swapping fluids costs a drain and refill during which the engine makes
 * nothing. The hot/cold axis is a commitment, not a slider (§3.5).
 */
export function swapFluid(s: GameState, id: FluidId): boolean {
  const fluid = FLUIDS[id];
  if (s.progress.act < fluid.unlockAct) return false;
  if (s.progress.fluid === id) return false;
  if (s.progress.changeover > 0) return false;
  s.progress.fluid = id;
  s.progress.changeover = fluid.changeover;
  return true;
}
