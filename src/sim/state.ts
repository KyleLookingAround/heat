import { T_AMB_BASE } from './constants.ts';
import type { GameState } from './types.ts';

export const SAVE_VERSION = 4;

export function newGame(): GameState {
  return {
    version: SAVE_VERSION,
    reservoirs: { Th: T_AMB_BASE, Tc: T_AMB_BASE, Tamb: T_AMB_BASE },
    buffers: { work: 0, info: 0, fuel: 600, cold: 0 },
    materials: { sigma: 1, fatigueRef: T_AMB_BASE, fatigueRising: true },
    controls: {
      routing: { bank: 1, cool: 0, compute: 0, repair: 0 },
      radiator: { condenser: 1, heatPump: 0, erasure: 0 },
      burnRate: 0.5,
      demonBypass: 0,
      governor: false,
      governorSetpoint: 340,
    },
    upgrades: {},
    negentropyTree: {},
    structureTree: {},
    run: {
      elapsed: 0,
      effWorkIntegral: 0,
      heatDumped: 0,
      entropyTotal: 0,
      peakEta: 0,
      peakWork: 0,
    },
    progress: {
      act: 1,
      scrams: 0,
      recurrences: 0,
      negentropy: 0,
      structure: 0,
      sinkTier: 0,
      fluid: 'water',
      changeover: 0,
      ambRise: 0,
      lifetimeWork: 0,
      lifetimeEntropy: 0,
      seen: [],
    },
    lastSeen: 0,
  };
}

/** Reset only what a Scram resets. T_amb, trees and unlocks survive. */
export function resetRun(state: GameState, keepFuelFraction = 0.25): void {
  const p = state.progress;
  state.reservoirs.Th = state.reservoirs.Tamb;
  state.reservoirs.Tc = state.reservoirs.Tamb;
  state.buffers.work = 0;
  state.buffers.info = 0;
  state.buffers.fuel = Math.max(state.buffers.fuel * keepFuelFraction, 600);
  state.materials.sigma = 1;
  state.materials.fatigueRef = state.reservoirs.Tamb;
  state.materials.fatigueRising = true;
  state.upgrades = {};
  state.controls.routing = { bank: 1, cool: 0, compute: 0, repair: 0 };
  state.controls.radiator = { condenser: 1, heatPump: 0, erasure: 0 };
  state.controls.demonBypass = 0;
  state.controls.burnRate = 0.5;
  state.run = { elapsed: 0, effWorkIntegral: 0, heatDumped: 0, entropyTotal: 0, peakEta: 0, peakWork: 0 };
  p.changeover = 0;
  p.fluid = 'water';
}

export function hasSeen(state: GameState, id: string): boolean {
  return state.progress.seen.includes(id);
}

export function markSeen(state: GameState, id: string): void {
  if (!state.progress.seen.includes(id)) state.progress.seen.push(id);
}
