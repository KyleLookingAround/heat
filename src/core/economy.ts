// Economy core. Pure derivations from state — nothing here mutates.

import type { BuildingKind, GameState, Segment, Unlock } from './types.ts';
import * as C from './config.ts';

export type BuildingSpec = {
  readonly kind: BuildingKind;
  readonly label: string;
  readonly blurb: string;
  readonly coin: number;
  readonly stone: number;
  readonly requires: Unlock | null;
};

export const BUILDINGS: Record<BuildingKind, BuildingSpec> = {
  market: {
    kind: 'market',
    label: 'Market stall',
    blurb: 'Trades on the Underbanks. Small, steady, needs nobody.',
    coin: 60,
    stone: 0,
    requires: null,
  },
  dwelling: {
    kind: 'dwelling',
    label: 'Dwelling',
    blurb: 'Houses three pairs of hands.',
    coin: 90,
    stone: 8,
    requires: null,
  },
  hatworks: {
    kind: 'hatworks',
    label: 'Hatworks',
    blurb: 'Blocks felt for export. Needs four hands to run.',
    coin: 180,
    stone: 20,
    requires: 'hatting',
  },
};

export const OUTPUT = {
  market: { coin: 0.9, hats: 0, labour: 0 },
  dwelling: { coin: 0, hats: 0, labour: -3 },
  hatworks: { coin: 0, hats: 0.5, labour: 4 },
} as const;

export function hasUnlock(s: GameState, u: Unlock): boolean {
  return s.progress.unlocked.includes(u);
}

/** How many buildings a segment can hold, given what the town has unlocked. */
export function plotCapacity(seg: Segment, upperbanks: boolean): number {
  const perStorey = seg.cover === 'culverted' ? 2 : 1;
  return perStorey * (upperbanks ? 2 : 1);
}

export function storeyFor(seg: Segment, upperbanks: boolean): number {
  const perStorey = seg.cover === 'culverted' ? 2 : 1;
  return upperbanks && seg.buildings.length >= perStorey ? 1 : 0;
}

function countKind(s: GameState, kind: BuildingKind): number {
  let n = 0;
  for (const seg of s.segments) {
    for (const b of seg.buildings) if (b.kind === kind) n++;
  }
  return n;
}

export function buildingCost(s: GameState, kind: BuildingKind): { coin: number; stone: number } {
  const spec = BUILDINGS[kind];
  const n = countKind(s, kind);
  const mult = Math.pow(C.COST_GROWTH, n);
  return {
    coin: Math.ceil(spec.coin * mult),
    stone: Math.ceil(spec.stone * mult),
  };
}

export function culvertedCount(s: GameState): number {
  return s.segments.filter((x) => x.cover === 'culverted').length;
}

export function culvertCost(s: GameState): { coin: number; stone: number } {
  const mult = Math.pow(C.CULVERT_COST_GROWTH, culvertedCount(s));
  return { coin: Math.ceil(140 * mult), stone: Math.ceil(30 * mult) };
}

export function gaugeCost(s: GameState): { coin: number; stone: number } {
  const n = s.segments.filter((x) => x.gauge).length;
  return { coin: Math.ceil(55 * Math.pow(1.12, n)), stone: 5 };
}

export const RECALIBRATE_COST = 22;

export function dredgeCost(seg: Segment): number {
  // You cannot get a shovel gang into a culvert easily, and you cannot see
  // what you are digging out.
  return seg.cover === 'culverted' ? 70 : 30;
}

export const EXCAVATE_COST = 45;
export const EXCAVATE_STONE_YIELD = 25;

export function repairCost(seg: Segment): number {
  return Math.ceil(seg.damage * C.REPAIR_COST_PER_POINT);
}

// ---------------------------------------------------------------------------
// Production
// ---------------------------------------------------------------------------

export type Production = {
  readonly coin: number;
  readonly hats: number;
  readonly stone: number;
  readonly labourTotal: number;
  readonly labourUsed: number;
  /** 0..1 — how much of demanded labour is actually available. */
  readonly labourRatio: number;
  readonly storage: number;
  readonly exportRate: number;
};

export function production(s: GameState): Production {
  let coin = 0;
  let hatsRaw = 0;
  let stone = 0;
  let labourTotal = 0;
  let labourUsed = 0;
  let storage = C.BASE_STORAGE;

  for (const seg of s.segments) {
    if (seg.cellar) {
      storage += seg.cellar.capacity;
      stone += C.CELLAR_STONE_RATE;
    }
    // An open channel pays its own small way. Roofing it over stops that.
    if (seg.cover === 'open') coin += C.OPEN_SPAN_INCOME;
    const health = 1 - seg.damage;
    for (const b of seg.buildings) {
      const mult = (b.storey === 1 ? C.UPPERBANKS_OUTPUT_MULTIPLIER : 1) * health;
      const o = OUTPUT[b.kind];
      coin += o.coin * mult;
      hatsRaw += o.hats * mult;
      if (o.labour < 0) labourTotal += -o.labour;
      else labourUsed += o.labour;
    }
  }

  const labourRatio = labourUsed === 0 ? 1 : Math.min(1, labourTotal / labourUsed);
  const hats = hatsRaw * labourRatio;

  const exportRate =
    C.BASE_EXPORT_RATE * (hasUnlock(s, 'viaduct') ? C.VIADUCT_EXPORT_MULTIPLIER : 1);

  return { coin, hats, stone, labourTotal, labourUsed, labourRatio, storage, exportRate };
}

// ---------------------------------------------------------------------------
// Unlocks
// ---------------------------------------------------------------------------

export type UnlockSpec = {
  readonly id: Unlock;
  readonly label: string;
  readonly blurb: string;
  readonly coin: number;
  readonly stone: number;
  readonly culverted: number;
};

export const UNLOCKS: readonly UnlockSpec[] = [
  {
    id: 'underbanks',
    label: 'The Underbanks',
    blurb: 'Roof the first span and put a street on top of it.',
    coin: 150,
    stone: 0,
    culverted: 0,
  },
  {
    id: 'hatting',
    label: 'The hatting trade',
    blurb: 'Felt, blocking, and a reason to want more land than you have.',
    coin: 400,
    stone: 40,
    culverted: 1,
  },
  {
    id: 'upperbanks',
    label: 'The Upperbanks',
    blurb: 'Build a second storey on everything already standing.',
    coin: 2200,
    stone: 120,
    culverted: 3,
  },
  {
    id: 'viaduct',
    label: 'The viaduct',
    blurb:
      'Twenty-seven arches to Manchester. Triples what you can shift — and the ' +
      'surveyors will not sign it off with the river still open.',
    coin: 9000,
    stone: 300,
    culverted: 8,
  },
];

export function canAfford(s: GameState, cost: { coin: number; stone: number }): boolean {
  return s.resources.coin >= cost.coin && s.resources.stone >= cost.stone;
}

export function unlockAvailable(s: GameState, spec: UnlockSpec): boolean {
  if (hasUnlock(s, spec.id)) return false;
  return culvertedCount(s) >= spec.culverted;
}

/** Records are what the town remembers after it drowns. */
export function pendingRecords(s: GameState): number {
  return Math.floor(Math.sqrt(s.progress.hatsExportedTotal / C.RECORDS_DIVISOR));
}

export function gaugeDecayRelief(records: number): number {
  return Math.max(1 - C.RECORDS_MAX_RELIEF, 1 - records * C.RECORDS_DECAY_RELIEF);
}
