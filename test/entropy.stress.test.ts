import { describe, expect, it } from 'vitest';
import { tick } from '../src/sim/engine.ts';
import { audit } from '../src/sim/ledger.ts';
import { deriveParams } from '../src/sim/params.ts';
import type { Params } from '../src/sim/params.ts';
import { pick, randomState, randomiseControls, rng } from './helpers.ts';
import type { GameState } from '../src/sim/types.ts';

/**
 * The P0 gate, from the design doc's phase table:
 *
 *   "dS ≥ 0 holds across 10⁶ ticks of randomised input"
 *
 * Randomised state, randomised routing churn, randomised timesteps, purges
 * and vents fired at arbitrary moments, all four fluids, all four sink tiers.
 * If this passes, every later system has a correctness oracle to be checked
 * against and the balance conversations stop being about vibes (§11).
 */
const TICKS = Number(process.env.AUDIT_TICKS ?? 1_000_000);

describe(`P0 gate — dS ≥ 0 across ${TICKS.toLocaleString()} randomised ticks`, () => {
  it('never records a negative entropy production', () => {
    const r = rng(0x5eed);
    let s: GameState = randomState(r);
    let p: Params = deriveParams(s);
    let worst = Infinity;
    let worstAt = -1;
    let violations = 0;
    let firstFailure = '';
    let bypassTicks = 0;
    let purgeTicks = 0;
    let pumpTicks = 0;

    for (let i = 0; i < TICKS; i++) {
      // Re-roll the whole world periodically so the walk does not settle into
      // one comfortable corner of the state space and stay there.
      if (i % 5000 === 0) {
        s = randomState(r);
        p = deriveParams(s);
      } else if (i % 250 === 0) {
        randomiseControls(s, r);
        p = deriveParams(s);
      }

      const purge = r() < 0.01;
      const dt = pick(r, [0.1, 0.1, 0.1, 0.1, 1, 10, 60]);
      const rep = tick(s, p, { dt, purge });

      if (rep.bitsSpent > 0) bypassTicks++;
      if (rep.bitsErased > 0) purgeTicks++;
      if (rep.qLift > 0) pumpTicks++;

      if (rep.ledger.total < worst) {
        worst = rep.ledger.total;
        worstAt = i;
      }
      const bad = audit(rep.ledger);
      if (bad.length) {
        violations++;
        if (!firstFailure) {
          firstFailure = `tick ${i}: ${JSON.stringify(bad)} ledger=${JSON.stringify(rep.ledger)} res=${JSON.stringify(s.reservoirs)}`;
        }
      }
    }

    // The state space must actually have been explored.
    expect(bypassTicks, 'Demon bypass never fired').toBeGreaterThan(TICKS / 200);
    expect(purgeTicks, 'erasure never fired').toBeGreaterThan(TICKS / 500);
    expect(pumpTicks, 'heat pumps never fired').toBeGreaterThan(TICKS / 50);

    expect(firstFailure).toBe('');
    expect(violations).toBe(0);
    expect(worst, `most negative tick total was at index ${worstAt}`).toBeGreaterThan(-1e-9);
  }, 600_000);
});
