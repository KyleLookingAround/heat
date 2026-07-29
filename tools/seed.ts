/**
 * Produce a save file at an arbitrary point in the game, for screenshots and
 * manual testing of the later acts without playing sixty hours first.
 *
 *   npx tsx tools/seed.ts 3 > /tmp/act3.json
 */
import { DT } from '../src/sim/constants.ts';
import { tick } from '../src/sim/engine.ts';
import { deriveParams } from '../src/sim/params.ts';
import { updateAct } from '../src/sim/prestige.ts';
import { serialise } from '../src/sim/save.ts';
import { newGame } from '../src/sim/state.ts';
import type { GameState, SinkTier } from '../src/sim/types.ts';

const act = Number(process.argv[2] ?? 3);

const s: GameState = newGame();

// Jump the economy forward rather than simulating hours of it.
const levels: Record<string, number> = {
  burner: 6, feed: 5, boiler: 7, turbine: 5, harvester: 6, tank: 3, hotMass: 3,
};
if (act >= 2) Object.assign(levels, { radiator: 9, coating: 3, coldMass: 4, heatPump: 4 });
if (act >= 3) Object.assign(levels, { sorter: 5, buffer: 4, shield: 3, alloy: 4, repairRig: 4, bandwidth: 2, stages: 1 });
if (act >= 5) Object.assign(levels, { cryo: 4, radiator: 16, coating: 5, heatPump: 9, sorter: 9, buffer: 8 });
s.upgrades = levels;

s.progress.lifetimeWork = act >= 3 ? 8e8 : act >= 2 ? 6e7 : 0;
s.progress.scrams = act >= 5 ? 6 : act >= 4 ? 2 : 0;
s.progress.sinkTier = (act >= 6 ? 3 : act >= 5 ? 2 : act >= 4 ? 1 : 0) as SinkTier;
s.progress.negentropy = act >= 4 ? 24 : 0;
s.progress.structure = act >= 6 ? 3 : 0;
s.buffers.work = 5e9;
s.buffers.fuel = 4000;
if (act >= 3) {
  s.controls.routing = { bank: 0.55, cool: 0.22, compute: 0.16, repair: 0.07 };
  s.controls.radiator = { condenser: 0.62, heatPump: 0.26, erasure: 0.12 };
  s.controls.demonBypass = 0.6;
}
if (act >= 5) {
  s.progress.fluid = 'helium';
  s.buffers.cold = 4e12;
}
if (act >= 4) {
  s.reservoirs.Tamb = 292.4;
  s.progress.ambRise = 4.25;
  s.negentropyTree = { polish: 3, surface: 4, lean: 3, calorific: 3, sorting: 2, remediation: 2 };
}
updateAct(s);

// Run it long enough to settle into a real operating point.
let p = deriveParams(s);
s.reservoirs.Th = s.reservoirs.Tamb + 40;
s.reservoirs.Tc = s.reservoirs.Tamb + 8;
for (let i = 0; i < 90_000; i++) {
  if (i % 6000 === 0) p = deriveParams(s);
  tick(s, p, { dt: DT, purge: i % 4200 === 0 && i > 0 });
}
s.buffers.work = 5e9;
updateAct(s);

process.stdout.write(serialise(s, Date.now()));
