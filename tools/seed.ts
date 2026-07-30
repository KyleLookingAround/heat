/**
 * Produce a save at an arbitrary point, for looking at the later epochs without
 * playing eight hours first.
 *
 *   npx tsx tools/seed.ts 3 > save.json
 */
import { ARTIFACTS } from '../src/sim/curation.ts';
import { EPOCHS } from '../src/sim/epochs.ts';
import { serialise } from '../src/sim/save.ts';
import { advanceEpoch, EPOCH_MATTER, newGame } from '../src/sim/state.ts';
import type { EpochId } from '../src/sim/types.ts';

const target = Math.min(4, Math.max(1, Number(process.argv[2] ?? 2))) as EpochId;
const s = newGame();

// Walk the gates rather than fabricating a state, so everything the epoch
// transition does — deletions, resets, Negentropy — actually happened.
for (let e = 2; e <= target; e++) {
  s.currencies.S = EPOCHS[e as EpochId].gate * 1.4;
  advanceEpoch(s);
}

s.currencies.W = 4e9;
s.demon.enabled = target <= 2;
s.hole.M = target >= 3 ? 8e11 : 3e4;
s.hole.stored = s.hole.M * s.hole.M * 0.35;
s.plant.matter = EPOCH_MATTER[target] * 0.6;
s.plant.infall = 0.4;
s.plant.N = 240;
s.plant.M = 64;
s.plant.epsilon = 0.46;
s.progress.tiers = { engine: 40, throughput: 6, quality: 4, radiator: 9, infall: 4, buffer: 3, sort: 3, erasure: 9 };
if (target >= 2) s.demon.lambda = 3 / 2 ** 9;
if (target === 4) {
  s.curation.budget = 58000;
  s.curation.kept = ARTIFACTS.map((a) => a.id);
}
process.stdout.write(serialise(s, Date.now()));
