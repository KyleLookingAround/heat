// One tick of the world. Pure: (state) -> state.

import type { GameEvent, GameState } from './types.ts';
import * as C from './config.ts';
import * as E from './economy.ts';
import { stepHydrology } from './hydrology.ts';

/** A segment must be dry this long before overtopping counts as a new flood. */
const FLOOD_EVENT_GAP = 24;

export function tick(s: GameState): GameState {
  const relief = E.gaugeDecayRelief(s.progress.records);
  const hydro = stepHydrology(s.segments, s.weather, s.tick, relief);

  const prod = E.production({ ...s, segments: hydro.segments });

  let { coin, hats, stone } = s.resources;
  const newEvents: GameEvent[] = [];

  // --- Flood consequences --------------------------------------------------
  let drowned = 0;
  let excessTotal = 0;
  for (const f of hydro.floods) {
    excessTotal += f.excess;
    const before = s.segments[f.index];
    const seg = hydro.segments[f.index];

    if (seg.cellar && hats > 0) {
      const share = seg.cellar.capacity / Math.max(1, prod.storage);
      drowned += hats * share * C.FLOOD_HAT_LOSS;
    }

    // Only announce a flood once, not every tick it continues.
    if (before.ticksSinceFlood > FLOOD_EVENT_GAP) {
      const blind = seg.cover === 'culverted' && !seg.gauge;
      newEvents.push({
        tick: s.tick,
        kind: 'flood',
        text: blind
          ? `Span ${pad(f.index)} is under water. Nobody was watching it.`
          : `Span ${pad(f.index)} overtopped by ${f.excess.toFixed(2)}m.`,
      });
    }
  }
  if (drowned > 0) hats = Math.max(0, hats - drowned);

  // --- Production ----------------------------------------------------------
  coin += prod.coin;
  stone += prod.stone;
  hats = Math.min(prod.storage, hats + prod.hats);

  // --- Export --------------------------------------------------------------
  const sold = Math.min(hats, prod.exportRate);
  hats -= sold;
  coin += sold * C.HAT_PRICE;

  const floodsSurvived =
    s.progress.floodsSurvived + newEvents.filter((e) => e.kind === 'flood').length;

  return {
    tick: s.tick + 1,
    segments: hydro.segments,
    weather: hydro.weather,
    resources: { coin, hats, stone },
    progress: {
      ...s.progress,
      hatsExportedTotal: s.progress.hatsExportedTotal + sold,
      floodsSurvived,
      floodExcessTotal: s.progress.floodExcessTotal + excessTotal,
    },
    events: newEvents.length ? [...newEvents, ...s.events].slice(0, 60) : s.events,
  };
}

function pad(i: number): string {
  return String(i + 1).padStart(2, '0');
}

/** Run n ticks. Used by tests and by catch-up after a background tab. */
export function run(s: GameState, n: number): GameState {
  let cur = s;
  for (let i = 0; i < n; i++) cur = tick(cur);
  return cur;
}
