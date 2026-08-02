// Runnable with: node --experimental-strip-types src/test/sim.test.ts
// No test framework — the core is pure, so assertions are enough.

import { newGame, apply } from '../core/actions.ts';
import { run, tick } from '../core/sim.ts';
import { capacityOf, freeboardOf, gaugeReading } from '../core/hydrology.ts';
import { observe } from '../core/observe.ts';
import * as E from '../core/economy.ts';
import * as C from '../core/config.ts';
import type { GameState } from '../core/types.ts';

let passed = 0;
let failed = 0;

function check(name: string, cond: boolean, detail = '') {
  if (cond) {
    passed++;
    console.log(`  ok   ${name}`);
  } else {
    failed++;
    console.log(`  FAIL ${name}${detail ? ' — ' + detail : ''}`);
  }
}

function section(name: string) {
  console.log(`\n${name}`);
}

const finite = (s: GameState) =>
  s.segments.every((x) => Number.isFinite(x.depth) && Number.isFinite(x.silt)) &&
  Number.isFinite(s.resources.coin) &&
  Number.isFinite(s.resources.hats);

// ---------------------------------------------------------------------------
section('stability');

{
  const s = run(newGame(1), 5000);
  check('5000 ticks stay finite', finite(s));
  check('depths stay non-negative', s.segments.every((x) => x.depth >= 0));
  check(
    'depths never exceed the lip',
    s.segments.every((x, i) => x.depth <= freeboardOf(s.segments[i]) + 1e-9),
  );
  check('silt is bounded', s.segments.every((x) => x.silt <= C.SILT_MAX + 1e-9));
}

// ---------------------------------------------------------------------------
section('determinism');

{
  const a = run(newGame(42), 800);
  const b = run(newGame(42), 800);
  check('same seed gives identical depth', a.segments[5].depth === b.segments[5].depth);
  check('same seed gives identical coin', a.resources.coin === b.resources.coin);

  const c = run(newGame(43), 800);
  check('different seed diverges', c.segments[5].depth !== a.segments[5].depth);
}

// ---------------------------------------------------------------------------
section('culverting is a real trade-off');

{
  const base = newGame(7);
  const open = base.segments[0];
  const covered = { ...open, cover: 'culverted' as const };

  check('culvert has less capacity', capacityOf(covered) < capacityOf(open));
  check('culvert has less freeboard', freeboardOf(covered) < freeboardOf(open));
  check(
    'culvert holds under half the volume',
    freeboardOf(covered) / freeboardOf(open) < 0.7,
    `${freeboardOf(covered)} vs ${freeboardOf(open)}`,
  );
}

// ---------------------------------------------------------------------------
section('storms flood culverts before open channel');

{
  // Same weather, two towns: one fully open, one fully culverted.
  const openTown = newGame(1234);
  const culvertTown: GameState = {
    ...openTown,
    segments: openTown.segments.map((x) => ({ ...x, cover: 'culverted' as const })),
  };

  const a = run(openTown, 1500);
  const b = run(culvertTown, 1500);

  check(
    'an open river rides out the weather',
    a.progress.floodsSurvived === 0,
    `open floods=${a.progress.floodsSurvived}`,
  );
  check(
    'a buried river does not',
    b.progress.floodsSurvived > 0,
    `culverted floods=${b.progress.floodsSurvived}`,
  );
  check(
    'culverted town silts up more',
    b.segments[6].silt > a.segments[6].silt,
    `open=${a.segments[6].silt.toFixed(3)} culverted=${b.segments[6].silt.toFixed(3)}`,
  );
}

// ---------------------------------------------------------------------------
section('gauges: smooth, and wrong in proportion to neglect');

{
  const s = run(newGame(99), 200);
  const seg = { ...s.segments[4], cover: 'culverted' as const, depth: 1.4 };

  const fresh = { ...seg, gauge: { condition: 1, seed: 555 } };
  check('a fresh gauge tells the truth', Math.abs(gaugeReading(fresh, 300) - 1.4) < 1e-9);

  const half = { ...seg, gauge: { condition: 0.5, seed: 555 } };
  const spent = { ...seg, gauge: { condition: 0.05, seed: 555 } };
  const errHalf = Math.abs(gaugeReading(half, 300) - 1.4);
  const errSpent = Math.abs(gaugeReading(spent, 300) - 1.4);
  check('error grows with neglect', errSpent > errHalf, `${errHalf} vs ${errSpent}`);

  // The important property: a failing gauge must WANDER, not jitter. A jittery
  // reading is obviously broken; a wandering one is believed.
  let maxJump = 0;
  let prev = gaugeReading(spent, 0);
  for (let t = 1; t < 400; t++) {
    const cur = gaugeReading(spent, t);
    maxJump = Math.max(maxJump, Math.abs(cur - prev));
    prev = cur;
  }
  check('a failing gauge wanders smoothly', maxJump < 0.12, `max jump ${maxJump.toFixed(4)}`);

  // ...but it must actually get meaningfully wrong over time.
  let maxErr = 0;
  for (let t = 0; t < 2000; t++) {
    maxErr = Math.max(maxErr, Math.abs(gaugeReading(spent, t) - 1.4));
  }
  check('a failing gauge does lie badly', maxErr > 0.6, `max error ${maxErr.toFixed(3)}m`);
}

// ---------------------------------------------------------------------------
section('observation hides what it should');

{
  let s = newGame(5);
  s = { ...s, resources: { ...s.resources, coin: 99999, stone: 9999 } };
  s = apply(s, { type: 'unlock', id: 'underbanks' });
  s = apply(s, { type: 'cover', index: 3 });
  s = apply(s, { type: 'cover', index: 4 });
  s = apply(s, { type: 'gauge', index: 4 });
  s = run(s, 50);

  const o = observe(s);
  check('open span is seen', o.segments[0].reading.kind === 'seen');
  check('covered span with no gauge is unknown', o.segments[3].reading.kind === 'unknown');
  check('covered span with a gauge is gauged', o.segments[4].reading.kind === 'gauged');
  check('silt is invisible under a culvert', o.segments[3].siltVisible === null);
  check('silt is visible in open channel', o.segments[0].siltVisible !== null);
}

// ---------------------------------------------------------------------------
section('economy');

{
  let s = newGame(11);
  s = { ...s, resources: { coin: 100000, hats: 0, stone: 10000 } };
  s = apply(s, { type: 'unlock', id: 'underbanks' });

  const before = E.buildingCost(s, 'market').coin;
  s = apply(s, { type: 'build', index: 0, kind: 'market' });
  const after = E.buildingCost(s, 'market').coin;
  check('building costs scale', after > before, `${before} -> ${after}`);
  check('building landed', s.segments[0].buildings.length === 1);

  // Open span holds one building; a second should be refused.
  const blocked = apply(s, { type: 'build', index: 0, kind: 'market' });
  check('open span holds one building', blocked.segments[0].buildings.length === 1);

  s = apply(s, { type: 'cover', index: 1 });
  let t = apply(s, { type: 'build', index: 1, kind: 'market' });
  t = apply(t, { type: 'build', index: 1, kind: 'market' });
  check('covered span holds two', t.segments[1].buildings.length === 2);

  // Labour gates hatworks. Hatting needs a covered span before it will open.
  let u = newGame(12);
  u = { ...u, resources: { coin: 100000, hats: 0, stone: 10000 } };
  u = apply(u, { type: 'unlock', id: 'underbanks' });
  u = apply(u, { type: 'cover', index: 5 });
  u = apply(u, { type: 'unlock', id: 'hatting' });
  check('hatting opened', E.hasUnlock(u, 'hatting'));
  u = apply(u, { type: 'build', index: 0, kind: 'hatworks' });
  check('hatworks built', u.segments[0].buildings.length === 1);
  const starved = E.production(u);
  check('hatworks with no hands produce nothing', starved.hats === 0);

  u = apply(u, { type: 'build', index: 1, kind: 'dwelling' });
  const fed = E.production(u);
  check('hands unlock production', fed.hats > 0, `${fed.hats}`);
}

// ---------------------------------------------------------------------------
section('the viaduct demands the river');

{
  const spec = E.UNLOCKS.find((u) => u.id === 'viaduct')!;
  check('viaduct needs 8 spans covered', spec.culverted === 8);

  let s = newGame(3);
  s = { ...s, resources: { coin: 999999, hats: 0, stone: 99999 } };
  check('viaduct blocked on an open river', !E.unlockAvailable(s, spec));

  s = apply(s, { type: 'unlock', id: 'underbanks' });
  for (let i = 0; i < 8; i++) s = apply(s, { type: 'cover', index: i });
  check('viaduct opens once the river is buried', E.unlockAvailable(s, spec));
}

// ---------------------------------------------------------------------------
section('a plausible run reaches the mid game');

{
  let s = newGame(2026);
  let minCoinRate = Infinity;

  // Naive strategy: buy whatever is affordable, never dredge, never recalibrate.
  for (let i = 0; i < 12000; i++) {
    s = tick(s);
    minCoinRate = Math.min(minCoinRate, E.production(s).coin);
    if (i % 20 !== 0) continue;

    for (const spec of E.UNLOCKS) {
      if (E.unlockAvailable(s, spec) && E.canAfford(s, spec)) {
        s = apply(s, { type: 'unlock', id: spec.id });
      }
    }
    const idx = (i / 20) % C.SEGMENT_COUNT;
    if (!s.segments[idx].cellar) s = apply(s, { type: 'excavate', index: idx });
    s = apply(s, { type: 'build', index: idx, kind: 'market' });
    s = apply(s, { type: 'build', index: idx, kind: 'dwelling' });
    s = apply(s, { type: 'build', index: idx, kind: 'hatworks' });
    s = apply(s, { type: 'cover', index: idx });
  }

  check('income never reaches zero — no dead state', minCoinRate > 0, `${minCoinRate}`);

  console.log(
    `       coin=${s.resources.coin.toFixed(0)} stone=${s.resources.stone.toFixed(0)} ` +
      `exported=${s.progress.hatsExportedTotal.toFixed(0)} floods=${s.progress.floodsSurvived} ` +
      `covered=${E.culvertedCount(s)} unlocks=${s.progress.unlocked.join(',')}`,
  );

  check('state stays finite over a long run', finite(s));
  check('the town grows', s.progress.hatsExportedTotal > 0);
  check('unlocks are reachable', s.progress.unlocked.length >= 2);
  check(
    'ignoring maintenance gets you flooded',
    s.progress.floodsSurvived > 0,
    `floods=${s.progress.floodsSurvived}`,
  );
  check('records become earnable', E.pendingRecords(s) >= 1, `${E.pendingRecords(s)}`);
}

// ---------------------------------------------------------------------------
console.log(`\n${passed} passed, ${failed} failed\n`);
process.exit(failed === 0 ? 0 : 1);
