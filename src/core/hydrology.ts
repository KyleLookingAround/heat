// The hydrology core. Pure functions over segment arrays.
//
// Water enters at segment 0 from the catchment and routes downstream. Each
// segment can only pass so much per tick; anything it cannot pass, it holds.
// Anything it cannot hold goes over the top and into the town.

import type { Segment, Weather } from './types.ts';
import { drift, hash2, rand } from './rng.ts';
import * as C from './config.ts';

export type FloodEvent = {
  readonly index: number;
  /** Metres of water above the lip. */
  readonly excess: number;
};

export type HydrologyResult = {
  readonly segments: readonly Segment[];
  readonly weather: Weather;
  readonly floods: readonly FloodEvent[];
  /** Discharge leaving the bottom of town this tick. */
  readonly discharge: number;
};

/** Height of the lip water must clear to reach the street, net of silt. */
export function freeboardOf(seg: Segment): number {
  const lip = seg.cover === 'culverted' ? C.SOFFIT_FREEBOARD : C.BANK_FREEBOARD;
  return Math.max(0.4, lip - seg.silt);
}

/** How much this segment can pass downstream per tick, net of silt. */
export function capacityOf(seg: Segment): number {
  const base =
    seg.cover === 'culverted'
      ? C.BASE_CAPACITY * C.CULVERT_CAPACITY_FACTOR
      : C.BASE_CAPACITY;
  const lip = seg.cover === 'culverted' ? C.SOFFIT_FREEBOARD : C.BANK_FREEBOARD;
  const blocked = Math.min(1, seg.silt / lip);
  return Math.max(0.2, base * (1 - blocked));
}

/** What a segment will actually pass this tick given its current depth. */
export function outflowOf(seg: Segment): number {
  return Math.min(C.ROUTING_K * seg.depth, capacityOf(seg), seg.depth);
}

// ---------------------------------------------------------------------------
// Weather
// ---------------------------------------------------------------------------

export function stepWeather(w: Weather, tick: number): Weather {
  let intensity = w.intensity;
  let regimeTicks = w.regimeTicks - 1;

  if (regimeTicks <= 0) {
    const roll = hash2(w.seed, tick);
    const isStorm = roll < C.STORM_CHANCE;
    intensity = isStorm ? C.STORM_INTENSITY : C.CALM_INTENSITY;
    const span = C.REGIME_MAX - C.REGIME_MIN;
    regimeTicks = Math.floor(C.REGIME_MIN + hash2(w.seed ^ 0x5bf03635, tick) * span);
    // Storms are short and violent; calm spells run long.
    if (isStorm) regimeTicks = Math.floor(regimeTicks * 0.35);
  }

  // Rain varies within a regime so no two storms look alike.
  const variation = 0.65 + rand(w.seed + tick * 7919) * 0.7;
  const fresh = Math.max(0, intensity * variation);

  const catchment = [fresh, ...w.catchment.slice(0, C.CATCHMENT_LAG - 1)];

  return { catchment, intensity, regimeTicks, seed: w.seed };
}

/** Rain that has finished crossing the moors and is arriving now. */
export function inflowFrom(w: Weather): number {
  return w.catchment[w.catchment.length - 1] ?? 0;
}

// ---------------------------------------------------------------------------
// Routing
// ---------------------------------------------------------------------------

export function stepHydrology(
  segments: readonly Segment[],
  weather: Weather,
  tick: number,
  /** <1 slows calibration loss — what the town learned from previous floods. */
  gaugeDecayMultiplier: number = 1,
): HydrologyResult {
  const nextWeather = stepWeather(weather, tick);
  const inflowHead = inflowFrom(nextWeather);

  const floods: FloodEvent[] = [];
  const out: Segment[] = [];

  let carried = inflowHead;
  let discharge = 0;

  for (let i = 0; i < segments.length; i++) {
    const seg = segments[i];
    const capacity = capacityOf(seg);
    const outflow = outflowOf(seg);

    let depth = seg.depth + carried - outflow;
    carried = outflow;

    if (i === segments.length - 1) discharge = outflow;

    // Overtopping. Water above the lip leaves the channel and enters the town.
    const lip = freeboardOf(seg);
    let damage = seg.damage;
    let ticksSinceFlood = seg.ticksSinceFlood + 1;

    if (depth > lip) {
      const excess = depth - lip;
      depth = lip;
      damage = Math.min(1, damage + excess * C.DAMAGE_PER_METRE);
      ticksSinceFlood = 0;
      floods.push({ index: i, excess });
    } else {
      damage = Math.max(0, damage - C.REPAIR_RATE);
    }

    // Siltation depends on how fast the water is actually moving, measured
    // against a fixed reference — not against the segment's own capacity. That
    // distinction is the whole mechanic:
    //
    // An open channel in flood exceeds the scour threshold and flushes itself
    // clean. A culvert is throttled below that threshold by its own
    // constriction, so it can NEVER self-clean, no matter how hard it runs. It
    // silts up forever and the only cure is paying a gang to go in blind.
    //
    // This is not a hardcoded penalty on culverts. It falls out of the geometry.
    const flowStrength = outflow / C.BASE_CAPACITY;
    const culverted = seg.cover === 'culverted';
    let silt = seg.silt;
    if (flowStrength > C.SCOUR_THRESHOLD) {
      silt = Math.max(0, silt - C.SCOUR_RATE * (flowStrength - C.SCOUR_THRESHOLD) * 5);
    } else {
      const dep = C.SILT_RATE * (culverted ? C.SILT_CULVERT_FACTOR : 1);
      silt = Math.min(C.SILT_MAX, silt + dep * (1 - flowStrength));
    }

    // Gauge stress is a different quantity: a gauge in a channel running at its
    // own limit takes a hammering regardless of absolute velocity.
    const flowRatio = capacity > 0 ? outflow / capacity : 0;

    // Gauges drift out of calibration faster in silted, hard-running channels.
    let gauge = seg.gauge;
    if (gauge) {
      const stress = (1 + flowRatio) * (1 + silt);
      const loss = C.GAUGE_DECAY * stress * gaugeDecayMultiplier;
      const condition = Math.max(0, gauge.condition - loss);
      gauge = { condition, seed: gauge.seed };
    }

    out.push({
      ...seg,
      depth: Math.max(0, depth),
      silt,
      damage,
      gauge,
      ticksSinceFlood,
    });
  }

  return { segments: out, weather: nextWeather, floods, discharge };
}

// ---------------------------------------------------------------------------
// Observation
// ---------------------------------------------------------------------------

/**
 * What a gauge says the depth is.
 *
 * A well-kept gauge tells the truth. A neglected one does not fail loudly —
 * it reports a plausible number that is quietly, smoothly wrong. The error
 * grows with the square of neglect, so gauges feel fine, then feel fine, then
 * are suddenly worthless.
 */
export function gaugeReading(seg: Segment, tick: number): number {
  if (!seg.gauge) return seg.depth;
  const neglect = 1 - seg.gauge.condition;
  const magnitude = neglect * neglect * C.DRIFT_MAX;
  const error = drift(seg.gauge.seed, tick / C.DRIFT_PERIOD) * magnitude;
  return Math.max(0, seg.depth + error);
}
