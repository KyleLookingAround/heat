// Player actions. Every one is a pure (state, action) -> state transition that
// either succeeds or returns the state untouched.

import type { BuildingKind, GameEvent, GameState, Segment, Unlock } from './types.ts';
import * as C from './config.ts';
import * as E from './economy.ts';
import { hash2 } from './rng.ts';

export type Action =
  | { readonly type: 'cover'; readonly index: number }
  | { readonly type: 'gauge'; readonly index: number }
  | { readonly type: 'recalibrate'; readonly index: number }
  | { readonly type: 'dredge'; readonly index: number }
  | { readonly type: 'excavate'; readonly index: number }
  | { readonly type: 'repair'; readonly index: number }
  | { readonly type: 'build'; readonly index: number; readonly kind: BuildingKind }
  | { readonly type: 'unlock'; readonly id: Unlock }
  | { readonly type: 'commitRecords' };

function log(s: GameState, kind: GameEvent['kind'], text: string): readonly GameEvent[] {
  return [{ tick: s.tick, kind, text }, ...s.events].slice(0, 60);
}

function replaceSegment(s: GameState, index: number, next: Segment): readonly Segment[] {
  return s.segments.map((seg, i) => (i === index ? next : seg));
}

function spend(s: GameState, coin: number, stone: number): GameState['resources'] {
  return { ...s.resources, coin: s.resources.coin - coin, stone: s.resources.stone - stone };
}

export function apply(s: GameState, action: Action): GameState {
  switch (action.type) {
    case 'cover': {
      const seg = s.segments[action.index];
      if (!seg || seg.cover === 'culverted') return s;
      if (!E.hasUnlock(s, 'underbanks')) return s;
      const cost = E.culvertCost(s);
      if (!E.canAfford(s, cost)) return s;
      return {
        ...s,
        resources: spend(s, cost.coin, cost.stone),
        segments: replaceSegment(s, action.index, { ...seg, cover: 'culverted' }),
        events: log(
          s,
          'cover',
          `Span ${pad(action.index)} roofed over. The water is still there.`,
        ),
      };
    }

    case 'gauge': {
      const seg = s.segments[action.index];
      if (!seg || seg.gauge) return s;
      const cost = E.gaugeCost(s);
      if (!E.canAfford(s, cost)) return s;
      const gauge = { condition: 1, seed: hash2(s.tick, action.index * 7717) * 1e6 };
      return {
        ...s,
        resources: spend(s, cost.coin, cost.stone),
        segments: replaceSegment(s, action.index, { ...seg, gauge }),
        events: log(s, 'gauge', `Gauge sunk at span ${pad(action.index)}.`),
      };
    }

    case 'recalibrate': {
      const seg = s.segments[action.index];
      if (!seg || !seg.gauge) return s;
      if (s.resources.coin < E.RECALIBRATE_COST) return s;
      return {
        ...s,
        resources: spend(s, E.RECALIBRATE_COST, 0),
        segments: replaceSegment(s, action.index, {
          ...seg,
          gauge: { ...seg.gauge, condition: 1 },
        }),
        events: log(s, 'gauge', `Gauge ${pad(action.index)} recalibrated.`),
      };
    }

    case 'dredge': {
      const seg = s.segments[action.index];
      if (!seg || seg.silt <= 0.001) return s;
      const cost = E.dredgeCost(seg);
      if (s.resources.coin < cost) return s;
      return {
        ...s,
        resources: spend(s, cost, 0),
        segments: replaceSegment(s, action.index, { ...seg, silt: Math.max(0, seg.silt - 0.9) }),
        events: log(s, 'note', `Span ${pad(action.index)} dredged.`),
      };
    }

    case 'excavate': {
      const seg = s.segments[action.index];
      if (!seg || seg.cellar) return s;
      if (s.resources.coin < E.EXCAVATE_COST) return s;
      return {
        ...s,
        resources: {
          ...s.resources,
          coin: s.resources.coin - E.EXCAVATE_COST,
          stone: s.resources.stone + E.EXCAVATE_STONE_YIELD,
        },
        segments: replaceSegment(s, action.index, {
          ...seg,
          cellar: { capacity: C.CELLAR_STORAGE },
        }),
        events: log(
          s,
          'build',
          `Cellar cut into the sandstone under span ${pad(action.index)}.`,
        ),
      };
    }

    case 'repair': {
      const seg = s.segments[action.index];
      if (!seg || seg.damage <= 0.001) return s;
      const cost = E.repairCost(seg);
      if (s.resources.coin < cost) return s;
      return {
        ...s,
        resources: spend(s, cost, 0),
        segments: replaceSegment(s, action.index, { ...seg, damage: 0 }),
        events: log(s, 'build', `Span ${pad(action.index)} made good.`),
      };
    }

    case 'build': {
      const seg = s.segments[action.index];
      if (!seg) return s;
      const spec = E.BUILDINGS[action.kind];
      if (spec.requires && !E.hasUnlock(s, spec.requires)) return s;
      const upper = E.hasUnlock(s, 'upperbanks');
      if (seg.buildings.length >= E.plotCapacity(seg, upper)) return s;
      const cost = E.buildingCost(s, action.kind);
      if (!E.canAfford(s, cost)) return s;
      const storey = E.storeyFor(seg, upper);
      return {
        ...s,
        resources: spend(s, cost.coin, cost.stone),
        segments: replaceSegment(s, action.index, {
          ...seg,
          buildings: [...seg.buildings, { kind: action.kind, storey }],
        }),
        events: log(s, 'build', `${spec.label} raised on span ${pad(action.index)}.`),
      };
    }

    case 'unlock': {
      const spec = E.UNLOCKS.find((u) => u.id === action.id);
      if (!spec || !E.unlockAvailable(s, spec)) return s;
      if (!E.canAfford(s, spec)) return s;
      return {
        ...s,
        resources: spend(s, spec.coin, spec.stone),
        progress: { ...s.progress, unlocked: [...s.progress.unlocked, spec.id] },
        events: log(s, 'unlock', `${spec.label} — opened.`),
      };
    }

    case 'commitRecords': {
      const gained = E.pendingRecords(s);
      if (gained < 1) return s;
      return resetTown(s, s.progress.records + gained, s.progress.floodsSurvived);
    }
  }
}

function pad(i: number): string {
  return String(i + 1).padStart(2, '0');
}

// ---------------------------------------------------------------------------
// World construction
// ---------------------------------------------------------------------------

export function freshSegment(index: number): Segment {
  return {
    index,
    cover: 'open',
    depth: 0.6,
    silt: 0,
    gauge: null,
    buildings: [],
    cellar: null,
    damage: 0,
    ticksSinceFlood: 9999,
  };
}

export function newGame(seed: number = 20260802): GameState {
  return {
    tick: 0,
    segments: Array.from({ length: C.SEGMENT_COUNT }, (_, i) => freshSegment(i)),
    weather: {
      catchment: Array.from({ length: C.CATCHMENT_LAG }, () => C.CALM_INTENSITY),
      intensity: C.CALM_INTENSITY,
      regimeTicks: 90,
      seed,
    },
    resources: { coin: 80, hats: 0, stone: 0 },
    progress: {
      unlocked: [],
      records: 0,
      hatsExportedTotal: 0,
      floodsSurvived: 0,
      floodExcessTotal: 0,
    },
    events: [
      {
        tick: 0,
        kind: 'note',
        text: 'The Tame and the Goyt meet here and become the Mersey. For now you can see it.',
      },
    ],
  };
}

/** Keep what the town learned; lose everything it built. */
export function resetTown(s: GameState, records: number, floods: number): GameState {
  const base = newGame(s.weather.seed + 1);
  return {
    ...base,
    progress: {
      unlocked: [],
      records,
      hatsExportedTotal: 0,
      floodsSurvived: floods,
      floodExcessTotal: 0,
    },
    events: [
      {
        tick: 0,
        kind: 'note',
        text:
          records > 0
            ? `The surveyors kept their notes. ${records} record${records === 1 ? '' : 's'} carried forward.`
            : 'Started again.',
      },
    ],
  };
}
