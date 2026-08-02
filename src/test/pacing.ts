// Pacing probe. Not a test — a instrument for reading the difficulty curve.
// node --experimental-strip-types src/test/pacing.ts

import { newGame, apply } from '../core/actions.ts';
import { tick } from '../core/sim.ts';
import * as E from '../core/economy.ts';
import * as C from '../core/config.ts';
import type { GameState } from '../core/types.ts';

const TPS = C.TICKS_PER_SECOND;
const mmss = (t: number) => {
  const s = Math.round(t / TPS);
  return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
};

type Style = 'careless' | 'diligent';

function play(style: Style, seed: number, ticks: number) {
  let s = newGame(seed);
  const marks = new Map<string, number>();
  let firstFlood = -1;

  for (let i = 0; i < ticks; i++) {
    const before = s.progress.unlocked.length;
    s = tick(s);
    if (s.progress.unlocked.length > before) {
      /* recorded below */
    }
    if (firstFlood < 0 && s.progress.floodsSurvived > 0) firstFlood = i;

    if (i % 8 !== 0) continue;

    for (const spec of E.UNLOCKS) {
      if (E.unlockAvailable(s, spec) && E.canAfford(s, spec)) {
        s = apply(s, { type: 'unlock', id: spec.id });
        if (!marks.has(spec.id)) marks.set(spec.id, i);
      }
    }

    const idx = (i / 8) % C.SEGMENT_COUNT;
    if (!s.segments[idx].cellar) s = apply(s, { type: 'excavate', index: idx });
    s = apply(s, { type: 'build', index: idx, kind: 'market' });
    s = apply(s, { type: 'build', index: idx, kind: 'dwelling' });
    s = apply(s, { type: 'build', index: idx, kind: 'hatworks' });

    if (style === 'diligent') {
      // Cover only what you can watch, and keep the instruments honest.
      const seg = s.segments[idx];
      if (seg.cover === 'culverted' || !seg.gauge) s = apply(s, { type: 'gauge', index: idx });
      if (seg.gauge && seg.gauge.condition < 0.6) s = apply(s, { type: 'recalibrate', index: idx });
      if (seg.silt > 0.7) s = apply(s, { type: 'dredge', index: idx });
      if (seg.damage > 0.1) s = apply(s, { type: 'repair', index: idx });
      if (seg.gauge) s = apply(s, { type: 'cover', index: idx });
    } else {
      s = apply(s, { type: 'cover', index: idx });
    }
  }
  return { s, marks, firstFlood };
}

function report(style: Style, seed: number) {
  const { s, marks, firstFlood } = play(style, seed, 14000);
  const order = ['underbanks', 'hatting', 'upperbanks', 'viaduct'];
  const line = order
    .map((k) => `${k}=${marks.has(k) ? mmss(marks.get(k)!) : '  --  '}`)
    .join('  ');
  console.log(
    `${style.padEnd(9)} seed ${seed}  ${line}\n` +
      `          first flood ${firstFlood < 0 ? 'never' : mmss(firstFlood)}` +
      `  floods=${s.progress.floodsSurvived}` +
      `  drowned=${s.progress.floodExcessTotal.toFixed(0)}m` +
      `  coin=${Math.round(s.resources.coin)}` +
      `  stone=${Math.round(s.resources.stone)}` +
      `  exported=${Math.round(s.progress.hatsExportedTotal)}` +
      `  records=${E.pendingRecords(s)}`,
  );
  return s;
}

console.log(`\n${C.SEGMENT_COUNT} spans · ${TPS} ticks/sec · 14000 ticks = ${mmss(14000)}\n`);
for (const seed of [2026, 77, 5150]) report('careless', seed);
console.log('');
for (const seed of [2026, 77, 5150]) report('diligent', seed);

// Silt equilibrium check: does an untouched open river stay navigable?
{
  let s = newGame(4242);
  for (let i = 0; i < 14000; i++) s = tick(s);
  const silts = s.segments.map((x) => x.silt.toFixed(2)).join(' ');
  console.log(`\nuntouched open river after ${mmss(14000)}:\n  silt  ${silts}`);
  console.log(`  floods=${s.progress.floodsSurvived}` +
      `  drowned=${s.progress.floodExcessTotal.toFixed(0)}m`);
}

// Blind culvert: how long from covering to disaster with no gauge?
{
  let s: GameState = newGame(31337);
  s = { ...s, resources: { coin: 1e6, hats: 0, stone: 1e6 } };
  s = apply(s, { type: 'unlock', id: 'underbanks' });
  for (let i = 0; i < C.SEGMENT_COUNT; i++) s = apply(s, { type: 'cover', index: i });
  let first = -1;
  for (let i = 0; i < 14000; i++) {
    s = tick(s);
    if (first < 0 && s.progress.floodsSurvived > 0) first = i;
  }
  console.log(`\nfully culverted, never dredged: first flood ${first < 0 ? 'never' : mmss(first)}, total ${s.progress.floodsSurvived}, drowned=${s.progress.floodExcessTotal.toFixed(0)}m`);
}
