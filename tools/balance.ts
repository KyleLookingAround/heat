/**
 * Headless balance harness. Runs scripted strategies against the real sim and
 * prints the §10 targets. Because the sim has no render dependency this is the
 * same code path the game runs — the numbers here are not a model of the game,
 * they are the game.
 *
 *   npm run balance
 */
import { DT } from '../src/sim/constants.ts';
import { tick } from '../src/sim/engine.ts';
import { FLUIDS } from '../src/sim/fluids.ts';
import { deriveParams, type Params } from '../src/sim/params.ts';
import { previewScram, updateAct } from '../src/sim/prestige.ts';
import { newGame } from '../src/sim/state.ts';
import { UPGRADES, canSee, upgradeCost } from '../src/sim/upgrades.ts';
import type { GameState } from '../src/sim/types.ts';

type Strategy = 'hot' | 'cold' | 'knife';

interface Result {
  strategy: Strategy;
  firstUpgrade: number;
  act2: number;
  act3: number;
  scramReady: number;
  work6h: number;
  effIntegral6h: number;
  peakEta: number;
  finalTh: number;
  finalTc: number;
  purchases: number;
}

/** Upgrade preference by strategy. Earlier ids are bought first when affordable. */
const PREFS: Record<Strategy, string[]> = {
  hot: ['harvester', 'burner', 'feed', 'boiler', 'hotMass', 'turbine', 'radiator', 'coating', 'tank', 'coldMass', 'heatPump', 'alloy', 'stages'],
  cold: ['harvester', 'radiator', 'coating', 'boiler', 'coldMass', 'turbine', 'burner', 'heatPump', 'tank', 'feed', 'alloy', 'sorter', 'buffer'],
  knife: ['harvester', 'radiator', 'coating', 'boiler', 'heatPump', 'turbine', 'bandwidth', 'burner', 'coldMass', 'tank', 'feed', 'alloy'],
};

function buyBest(s: GameState, strategy: Strategy): number {
  let bought = 0;
  for (let pass = 0; pass < 8; pass++) {
    let did = false;
    for (const id of PREFS[strategy]) {
      const u = UPGRADES.find((x) => x.id === id);
      if (!u || !canSee(u, s)) continue;
      const lvl = s.upgrades[id] ?? 0;
      if (lvl >= u.max) continue;
      const cost = upgradeCost(u, lvl);
      // Keep a reserve so the plant can survive a dip into negative W_net.
      if (s.buffers.work < cost * 1.15) continue;
      s.buffers.work -= cost;
      s.upgrades[id] = lvl + 1;
      bought++;
      did = true;
    }
    if (!did) break;
  }
  return bought;
}

/**
 * Proportional cooling toward a setpoint, with a cap.
 *
 * The single biggest way a bot loses to a human here is by pouring gross
 * output into heat pumps that cannot reach the setpoint. Anything past the
 * cap is thrown away, so the cap is where the strategies actually differ.
 */
function coolFor(Tc: number, target: number, cap: number): number {
  if (Tc <= target) return 0;
  return Math.min(cap, (Tc - target) / 90);
}

function drive(s: GameState, strategy: Strategy, p: Params, Th: number, Tc: number): void {
  const c = s.controls;
  c.burnRate = p.maxBurn;
  const repair = s.materials.sigma < 0.7 ? 0.1 : 0.04;

  if (strategy === 'hot') {
    // Run the hot side as hot as the fluid allows and pay the creep bill.
    // "Hot" is about maximising Th, not about neglecting Tc — letting the
    // condenser run away costs more η than the extra Th ever buys back.
    const cool = coolFor(Tc, 440, 0.3);
    c.routing = { bank: 1 - cool - repair, cool, compute: 0, repair };
    c.radiator = { condenser: 0.85, heatPump: 0.15, erasure: 0 };
    return;
  }

  if (strategy === 'cold') {
    const cool = coolFor(Tc, 400, 0.4);
    c.routing = { bank: 1 - cool - repair, cool, compute: 0, repair };
    c.radiator = { condenser: 0.7, heatPump: 0.3, erasure: 0 };
    return;
  }

  // Knife-edge: hold a reservoir inside the latent band — but only chase the
  // band when it is actually in reach. Burning gross output pumping toward a
  // setpoint 200 K away is how this strategy loses, so bank and buy area
  // instead until the condenser can hold it.
  const boil = FLUIDS[s.progress.fluid].Tboil;
  if (boil === null) {
    const cool = coolFor(Tc, 450, 0.3);
    c.routing = { bank: 1 - cool - repair, cool, compute: 0, repair };
    return;
  }
  // Only worth chasing the boiler-side band if the cold side is well below
  // it — otherwise you are holding Th down to a point where η is worthless.
  if (Math.abs(Th - boil) < Math.abs(Tc - boil) && Tc < boil - 30) {
    // Boiler-side band: trim Th with the burn rate, which is free. Never
    // throttle during warm-up — below ThMin the fluid has not boiled at all.
    const err = Th - boil;
    if (Th >= p.fluid.ThMin) {
      c.burnRate = err > 5 ? p.maxBurn * 0.45 : err < -5 ? p.maxBurn : p.maxBurn * 0.82;
    }
    const cool = coolFor(Tc, 520, 0.15);
    c.routing = { bank: 1 - cool - repair, cool, compute: 0, repair };
    return;
  }
  // Condenser-side band.
  const reachable = Tc - boil < 70;
  const cool = reachable ? coolFor(Tc, boil, 0.45) : coolFor(Tc, 480, 0.2);
  c.routing = { bank: 1 - cool - repair, cool, compute: 0, repair };
  c.radiator = { condenser: 0.65, heatPump: 0.35, erasure: 0 };
}

function run(strategy: Strategy, hours: number): Result {
  const s = newGame();
  let p = deriveParams(s);
  const steps = Math.round((hours * 3600) / DT);
  let firstUpgrade = Infinity;
  let act2 = Infinity;
  let act3 = Infinity;
  let scramReady = Infinity;
  let purchases = 0;

  for (let i = 0; i < steps; i++) {
    const t = i * DT;
    drive(s, strategy, p, s.reservoirs.Th, s.reservoirs.Tc);
    tick(s, p, { dt: DT });
    if (i % 10 === 0) {
      const n = buyBest(s, strategy);
      if (n > 0) {
        purchases += n;
        p = deriveParams(s);
        if (!Number.isFinite(firstUpgrade)) firstUpgrade = t;
      }
      updateAct(s);
      if (s.progress.act >= 2 && !Number.isFinite(act2)) act2 = t;
      if (s.progress.act >= 3 && !Number.isFinite(act3)) act3 = t;
      if (!Number.isFinite(scramReady) && previewScram(s).available) scramReady = t;
    }
  }

  return {
    strategy,
    firstUpgrade,
    act2,
    act3,
    scramReady,
    work6h: s.progress.lifetimeWork,
    effIntegral6h: s.run.effWorkIntegral,
    peakEta: s.run.peakEta,
    finalTh: s.reservoirs.Th,
    finalTc: s.reservoirs.Tc,
    purchases,
  };
}

function fmtT(sec: number): string {
  if (!Number.isFinite(sec)) return '     —';
  if (sec < 120) return `${sec.toFixed(0).padStart(4)} s`;
  if (sec < 7200) return `${(sec / 60).toFixed(1).padStart(4)} m`;
  return `${(sec / 3600).toFixed(2).padStart(4)} h`;
}

function fmtE(x: number): string {
  return x.toExponential(2).padStart(9);
}

const HOURS = Number(process.argv[2] ?? 6);
const results = (['hot', 'cold', 'knife'] as Strategy[]).map((st) => run(st, HOURS));

console.log(`\n  Entropy Engine — balance report (${HOURS} h simulated per strategy)\n`);
console.log('  strategy   1st upg   Act II   Act III   Scram    lifetime W    ∫ηW dt   peak η  buys');
console.log('  ' + '─'.repeat(84));
for (const r of results) {
  console.log(
    `  ${r.strategy.padEnd(9)} ${fmtT(r.firstUpgrade)}  ${fmtT(r.act2)}  ${fmtT(r.act3)}  ${fmtT(r.scramReady)}  ` +
      `${fmtE(r.work6h)}  ${fmtE(r.effIntegral6h)}  ${r.peakEta.toFixed(3)}  ${String(r.purchases).padStart(4)}`,
  );
}

const integrals = results.map((r) => r.effIntegral6h);
const lo = Math.min(...integrals);
const hi = Math.max(...integrals);
const spread = hi > 0 ? (hi - lo) / hi : 0;
console.log('  ' + '─'.repeat(84));
console.log(`\n  §10 targets`);
console.log(`    first meaningful upgrade < 90 s   : ${results.every((r) => r.firstUpgrade < 90) ? 'PASS' : 'FAIL'}  (${results.map((r) => r.firstUpgrade.toFixed(0) + 's').join(', ')})`);
console.log(`    first Scram ~4 h                  : ${results.map((r) => fmtT(r.scramReady).trim()).join(', ')}`);
console.log(`    strategy parity within 20%        : ${spread <= 0.2 ? 'PASS' : 'FAIL'}  (spread ${(spread * 100).toFixed(1)}%)`);
console.log(`    final reservoirs (Th / Tc)        : ${results.map((r) => `${r.finalTh.toFixed(0)}/${r.finalTc.toFixed(0)}`).join(', ')}`);
console.log('');
