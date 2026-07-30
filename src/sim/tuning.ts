/**
 * Balance numbers, kept apart from the physics so they can be retuned without
 * touching anything the entropy audit depends on.
 *
 * Target pacing, design spec §2.3: Epoch 1 exhausts in 25–35 minutes of active
 * play. `npm run balance` measures it against the real sim.
 */

/** Starting engine quality. Deliberately poor — irreversibility is the score. */
export const EPSILON_START = 0.04;

/** Seconds until the first brown dwarf collision in a fresh Degenerate era. */
export const COLLISION_MEAN_SEED = 45;

/** Epoch 4's opening bit budget, before proton decay starts eating it. */
export const BIT_BUDGET_START = 65536;

/** Work required before the demon can be switched on at all. */
export const DEMON_UNLOCK_WORK = 2.4e3;

/** Work required before the black hole panel appears. */
export const HOLE_UNLOCK_WORK = 8e3;
