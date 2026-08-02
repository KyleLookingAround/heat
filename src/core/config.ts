// Every tunable number in the game. Kept together so balance is one file.

export const TICK_MS = 250;
export const TICKS_PER_SECOND = 1000 / TICK_MS;

export const SEGMENT_COUNT = 12;

// --- Channel geometry -------------------------------------------------------

/** Natural bank height. How deep the water can get before it's in the street. */
export const BANK_FREEBOARD = 4.6;
/**
 * A culvert roof sits lower than the natural banks. Covering the river does not
 * just blind you — it physically lowers the ceiling on how much water fits.
 */
export const SOFFIT_FREEBOARD = 2.6;

/** Depth-units a segment can pass downstream per tick, open channel. */
export const BASE_CAPACITY = 1.6;
/** A culvert is a constriction. This is the second half of the trap. */
export const CULVERT_CAPACITY_FACTOR = 0.62;

/** Routing coefficient: outflow = min(K * depth, capacity). */
export const ROUTING_K = 0.55;

// --- Siltation --------------------------------------------------------------

export const SILT_RATE = 0.0009;
export const SILT_CULVERT_FACTOR = 1.8;
/**
 * Flow strength (outflow / BASE_CAPACITY) above which water scours the bed.
 *
 * This sits deliberately just ABOVE CULVERT_CAPACITY_FACTOR. A culvert's
 * outflow is capped at 0.62 of base capacity by its own constriction, so it can
 * never reach 0.68 however hard it runs — it is physically incapable of
 * cleaning itself. An open channel in storm reaches ~0.9 and flushes out.
 * Change one of these two numbers and you break the central mechanic.
 */
export const SCOUR_THRESHOLD = 0.68;
export const SCOUR_RATE = 0.02;
export const SILT_MAX = 2.2;

// --- Weather ----------------------------------------------------------------

/** Ticks rain spends crossing the catchment before it reaches town. */
export const CATCHMENT_LAG = 6;
export const CALM_INTENSITY = 0.42;
export const STORM_INTENSITY = 1.45;
export const REGIME_MIN = 70;
export const REGIME_MAX = 190;
/** Chance a new regime is a storm rather than calm. */
export const STORM_CHANCE = 0.34;

// --- Gauges -----------------------------------------------------------------

export const GAUGE_DECAY = 0.0022;
/** Metres of error a wholly uncalibrated gauge can report. Soffit is 2.6m. */
export const DRIFT_MAX = 1.6;
/** Ticks per drift cycle. Long, so the error wanders instead of jittering. */
export const DRIFT_PERIOD = 55;

// --- Flooding ---------------------------------------------------------------

export const DAMAGE_PER_METRE = 0.34;
export const REPAIR_RATE = 0.0016;
export const FLOOD_HAT_LOSS = 0.45;

// --- Economy ----------------------------------------------------------------

export const COST_GROWTH = 1.15;
export const CULVERT_COST_GROWTH = 1.22;

/**
 * An open span earns a little on its own — water power, fishing, washing.
 * Small, but it is the counterweight to covering: every span you roof over is
 * a guaranteed trickle traded for risky land income. It also guarantees the
 * player can never be locked out of earning entirely.
 */
export const OPEN_SPAN_INCOME = 0.12;

export const HAT_PRICE = 2.4;
export const BASE_EXPORT_RATE = 2.0;
export const VIADUCT_EXPORT_MULTIPLIER = 3.0;

export const BASE_STORAGE = 120;
export const CELLAR_STORAGE = 90;
/**
 * Cellars keep yielding. Stockport's sandstone cellars were cut out gradually,
 * and without an ongoing source the stone economy dead-ends long before the
 * viaduct's 300 — you end up rich in coin with nothing you can buy.
 */
export const CELLAR_STONE_RATE = 0.06;
export const UPPERBANKS_OUTPUT_MULTIPLIER = 1.6;

export const REPAIR_COST_PER_POINT = 180;

// --- Prestige ---------------------------------------------------------------

/** Records earned = sqrt(total hats exported / this). */
export const RECORDS_DIVISOR = 900;
/** Each record slows gauge decay by this factor, multiplicatively capped. */
export const RECORDS_DECAY_RELIEF = 0.055;
export const RECORDS_MAX_RELIEF = 0.7;
