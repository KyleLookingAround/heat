// The membrane between what is true and what the player knows.
//
// The shell renders ObservedState and nothing else. If a number is not in here,
// the player has not earned the right to see it.

import type { GameState, ObservedSegment, ObservedState, Reading } from './types.ts';
import { capacityOf, freeboardOf, gaugeReading } from './hydrology.ts';
import { production } from './economy.ts';

export function readingFor(s: GameState, index: number): Reading {
  const seg = s.segments[index];

  // An open channel needs no instrument. You walk to the parapet and look.
  if (seg.cover === 'open') return { kind: 'seen', depth: seg.depth };

  if (!seg.gauge) return { kind: 'unknown' };

  return {
    kind: 'gauged',
    reading: gaugeReading(seg, s.tick),
    condition: seg.gauge.condition,
  };
}

export function observe(s: GameState): ObservedState {
  const prod = production(s);

  const segments: ObservedSegment[] = s.segments.map((seg, i) => ({
    index: i,
    cover: seg.cover,
    reading: readingFor(s, i),
    freeboard: freeboardOf(seg),
    capacity: capacityOf(seg),
    buildings: seg.buildings,
    cellar: seg.cellar,
    damage: seg.damage,
    ticksSinceFlood: seg.ticksSinceFlood,
    hasGauge: seg.gauge !== null,
    // Silt is measured with a pole from a boat. You cannot do that in a culvert.
    siltVisible: seg.cover === 'open' ? seg.silt : null,
  }));

  return {
    tick: s.tick,
    segments,
    catchment: s.weather.catchment,
    resources: s.resources,
    progress: s.progress,
    events: s.events,
    labour: { used: prod.labourUsed, total: prod.labourTotal },
    hatRate: prod.hats,
    coinRate: prod.coin,
    storage: prod.storage,
  };
}
