/**
 * Headless pacing harness. Runs a greedy player against the real sim.
 *
 *   npm run balance
 *
 * Target, design spec §2.3 / §5.1: Epoch 1 exhausts in 25–35 minutes of active
 * play, and the first purchase should land in the first few seconds.
 */
import { DT } from '../src/sim/constants.ts';
import { effectiveTc, Q0, tick } from '../src/sim/engine.ts';
import { EPOCHS, mechanicsAt } from '../src/sim/epochs.ts';
import { deposit, feed, freeCapacity } from '../src/sim/holes.ts';
import { advanceEpoch, newGame } from '../src/sim/state.ts';
import { DEMON_UNLOCK_WORK, HOLE_UNLOCK_WORK } from '../src/sim/tuning.ts';
import { available, buy, costOf, fusionRate, tierOf, UPGRADES } from '../src/sim/upgrades.ts';
import type { GameState } from '../src/sim/types.ts';

/**
 * A plausible player, not a greedy one.
 *
 * The policy matters because the obvious greedy rules both fail, and the reason
 * they fail is the design working as intended:
 *
 *   Cheapest-first pours everything into engines and never reaches a multiplier.
 *   Most-expensive-first over-buys ε — and ε *suppresses* the score, because
 *   entropy generation is ΔQ(1−ε)(1/Tc − 1/Th) and a better engine wastes less.
 *
 * So the real tension is that Work and Entropy want opposite things from the
 * same dial. Fusion is the only lever that raises both, engines exist to have
 * the capacity to draw what fusion supplies, and quality is bought only as far
 * as it is needed to fund the next fusion tier.
 */
const QUALITY_CEILING = 5;

function shop(s: GameState): number {
  const live = mechanicsAt(s.progress.epoch);
  let bought = 0;
  for (let pass = 0; pass < 60; pass++) {
    const supply = fusionRate(s) * DT;
    const capacity = s.plant.N * Q0 * s.plant.M * DT;
    const want: string[] = [];

    // Fusion first: at a held operating point it is the only thing that lifts
    // the entropy rate at all.
    want.push('fusion');
    // Enough capacity to actually draw the supply, with headroom.
    if (capacity < supply * 1.4) want.push('throughput', 'engine');
    // Enough ε to fund the next fusion tier, and no more.
    if (tierOf(s, 'quality') < QUALITY_CEILING) want.push('quality');
    // Radiators always, and early. They are not really about pollution: the
    // total entropy an epoch can produce is bounded by how much waste heat the
    // cold reservoir can swallow before it warms up to meet the hot one, which
    // is Cc·ln(Tf/Tc). Cc *is* the ceiling on the score.
    want.push('radiator');
    // The aperture is the score's real carrier once it is open at all.
    if (s.plant.matter > 0) want.push('infall');
    want.push('engine');

    let did = false;
    for (const id of want) {
      const u = UPGRADES.find((x) => x.id === id);
      if (!u || !available(u, s, live)) continue;
      if (costOf(u, tierOf(s, id)) * 1.05 > s.currencies.W) continue;
      if (buy(s, id, live)) {
        bought++;
        did = true;
        break;
      }
    }
    if (!did) break;
  }
  return bought;
}

interface Row {
  label: string;
  seconds: number;
  S: number;
  W: number;
  Th: number;
  Tc: number;
  eta: number;
}

function run(hours: number): { rows: Row[]; firstBuy: number; epoch1End: number; gateTimes: Record<number, number> } {
  const s = newGame();
  const steps = Math.round((hours * 3600) / DT);
  const rows: Row[] = [];
  let firstBuy = Infinity;
  let epoch1End = Infinity;
  const gateTimes: Record<number, number> = {};
  const rand = (() => {
    let a = 12345;
    return () => {
      a = (a * 1103515245 + 12345) & 0x7fffffff;
      return a / 0x7fffffff;
    };
  })();

  for (let i = 0; i < steps; i++) {
    const t = i * DT;
    const rep = tick(s, { dt: DT, random: rand });

    if (i % 10 === 0) {
      // Switch the demon on when it becomes affordable, then keep it fed.
      if (!s.demon.enabled && mechanicsAt(s.progress.epoch).has('demon') && s.currencies.W >= DEMON_UNLOCK_WORK * 3) {
        s.currencies.W -= DEMON_UNLOCK_WORK;
        s.demon.enabled = true;
      }
      // Open a hole once it is cheap relative to income, and bank into it.
      if (s.hole.M === 0 && s.currencies.W >= HOLE_UNLOCK_WORK) feed(s, s.currencies.W * 0.5);
      if (s.hole.M > 0) {
        // Keep the horizon ahead of the exhaust, then bank everything. Letting
        // S_loc sit is what drives Tc up and kills the run.
        if (freeCapacity(s.hole) < s.currencies.S_loc * 4) feed(s, s.currencies.W * 0.25);
        deposit(s, s.currencies.S_loc);
      }
      // Open the aperture. Area is entropy; there is no reason to hold back.
      s.plant.infall = 1;
      // Fly the plant: match draw to fusion supply so the hot side holds,
      // biased slightly toward extraction so the gradient is being spent.
      // Only throttle against fusion where fusion still exists. After Epoch 1
      // there is no steady supply to match, so draw everything: the hot side is
      // a fixed inheritance now and the only question is how fast you spend it.
      if (mechanicsAt(s.progress.epoch).has('fusion')) {
        const capacityPerTick = s.plant.N * Q0 * s.plant.M * DT;
        const supplyPerTick = fusionRate(s) * DT;
        s.plant.draw = capacityPerTick > 0 ? Math.min(1, (supplyPerTick * 1.08) / capacityPerTick) : 1;
      } else {
        s.plant.draw = 1;
      }

      const n = shop(s);
      if (n > 0 && !Number.isFinite(firstBuy)) firstBuy = t;

      if (!Number.isFinite(epoch1End) && s.currencies.S >= EPOCHS[2].gate) {
        epoch1End = t;
      }
      // Advance the moment the gate opens, and record when.
      const nxt = s.progress.epoch + 1;
      if (nxt <= 4 && s.currencies.S >= EPOCHS[nxt as 2 | 3 | 4].gate) {
        if (advanceEpoch(s)) gateTimes[nxt] = t;
      }
    }

    if (i % Math.round(steps / 12) === 0) {
      rows.push({
        label: `E${s.progress.epoch} ${fmtT(t)}`,
        seconds: t,
        S: s.currencies.S,
        W: s.currencies.W,
        Th: s.reservoirs.Th,
        Tc: effectiveTc(s),
        eta: rep.etaCarnot,
      });
    }
  }
  return { rows, firstBuy, epoch1End, gateTimes };
}

function fmtT(sec: number): string {
  if (sec < 90) return `${sec.toFixed(0)}s`;
  if (sec < 5400) return `${(sec / 60).toFixed(1)}m`;
  return `${(sec / 3600).toFixed(2)}h`;
}
const e = (x: number) => x.toExponential(2).padStart(9);

const HOURS = Number(process.argv[2] ?? 1.5);
const { rows, firstBuy, epoch1End, gateTimes } = run(HOURS);

console.log(`\n  THE LAST GRADIENT — pacing (${HOURS} h simulated)\n`);
console.log('  when            S          W         Th        Tc     η_carnot');
console.log('  ' + '─'.repeat(66));
for (const r of rows) {
  console.log(
    `  ${r.label.padEnd(12)} ${e(r.S)} ${e(r.W)} ${e(r.Th)} ${e(r.Tc)}   ${r.eta.toFixed(4)}`,
  );
}
console.log('  ' + '─'.repeat(66));
console.log(`\n  §2.3 targets`);
console.log(`    first purchase inside 10 s   : ${firstBuy < 10 ? 'PASS' : 'FAIL'}  (${fmtT(firstBuy)})`);
const ok = epoch1End >= 25 * 60 && epoch1End <= 35 * 60;
console.log(`    Epoch 1 exhausts in 25–35 m  : ${ok ? 'PASS' : 'FAIL'}  (${fmtT(epoch1End)})`);
console.log(`    epoch entered              : ${[2, 3, 4].map((n) => `E${n} ${gateTimes[n] !== undefined ? fmtT(gateTimes[n]) : '—'}`).join('  ')}`);
console.log('');
