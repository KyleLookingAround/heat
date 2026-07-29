import { describe, expect, it } from 'vitest';
import { K_B_GAME, LN2, SIGMA_SB, T_CMB } from '../src/sim/constants.ts';
import { tick, trainEfficiency } from '../src/sim/engine.ts';
import { audit, auditGroups } from '../src/sim/ledger.ts';
import { deriveParams } from '../src/sim/params.ts';
import { newGame } from '../src/sim/state.ts';
import { pick, randomState, randomiseControls, range, rng, sane } from './helpers.ts';

describe('P2 — entropy never decreases', () => {
  it('holds across randomised states and control settings', () => {
    const r = rng(0xe1720b);
    for (let i = 0; i < 4000; i++) {
      const s = randomState(r);
      const p = deriveParams(s);
      const report = tick(s, p, { dt: pick(r, [0.1, 1, 10, 60]), purge: r() < 0.2 });
      const violations = audit(report.ledger);
      if (violations.length) {
        throw new Error(
          `iteration ${i}: ${JSON.stringify(violations)}\nstate=${JSON.stringify(s.reservoirs)} ledger=${JSON.stringify(report.ledger)}`,
        );
      }
    }
  });

  it('holds when every group is exercised in the same tick', () => {
    const r = rng(99);
    let seenAll = 0;
    for (let i = 0; i < 3000; i++) {
      const s = randomState(r);
      s.buffers.info = 1e5;
      s.controls.demonBypass = 1;
      s.controls.routing = { bank: 0.2, cool: 0.3, compute: 0.3, repair: 0.2 };
      s.controls.radiator = { condenser: 0.5, heatPump: 0.3, erasure: 0.2 };
      s.materials.sigma = 0.1;
      const p = deriveParams(s);
      const report = tick(s, p, { dt: 0.1, purge: true });
      expect(audit(report.ledger)).toEqual([]);
      const l = report.ledger;
      if (l.erasure > 0 && l.heatPump > 0 && l.leak > 0 && l.combustion > 0) seenAll++;
    }
    // The test is worthless if the interesting terms never fire.
    expect(seenAll).toBeGreaterThan(100);
  });

  it('never produces NaN or Infinity in any ledger term', () => {
    const r = rng(4242);
    for (let i = 0; i < 3000; i++) {
      const s = randomState(r);
      const p = deriveParams(s);
      const rep = tick(s, p, { dt: pick(r, [0.1, 60]), purge: r() < 0.3 });
      for (const [k, v] of Object.entries(rep.ledger)) {
        expect(sane(v), `${k} = ${v}`).toBe(true);
      }
      expect(sane(s.reservoirs.Th)).toBe(true);
      expect(sane(s.reservoirs.Tc)).toBe(true);
      expect(sane(s.buffers.work)).toBe(true);
      expect(sane(s.buffers.info)).toBe(true);
    }
  });

  it('every audit group is individually non-negative, not just the total', () => {
    const r = rng(7);
    for (let i = 0; i < 2000; i++) {
      const s = randomState(r);
      const p = deriveParams(s);
      const rep = tick(s, p, { dt: 0.1, purge: r() < 0.25 });
      for (const g of auditGroups(rep.ledger)) {
        expect(g.value, `${g.label}: ${g.law}`).toBeGreaterThan(-1e-9);
      }
    }
  });

  it('accumulates monotonically over a long continuous run', () => {
    const r = rng(31337);
    const s = newGame();
    s.upgrades = { burner: 4, boiler: 3, radiator: 5, turbine: 3, sorter: 4, buffer: 3, heatPump: 3, stages: 1 };
    s.progress.act = 5;
    let p = deriveParams(s);
    let prev = 0;
    for (let i = 0; i < 60000; i++) {
      if (i % 500 === 0) {
        randomiseControls(s, r);
        p = deriveParams(s);
      }
      const rep = tick(s, p, { dt: 0.1, purge: i % 733 === 0 });
      expect(rep.ledger.total).toBeGreaterThan(-1e-9);
      expect(s.progress.lifetimeEntropy).toBeGreaterThanOrEqual(prev - 1e-9);
      prev = s.progress.lifetimeEntropy;
    }
  });
});

describe('P1 — the consequences really do descend from η = 1 − Tc/Th', () => {
  it('a single stage is exactly ε_iso · Carnot', () => {
    for (const [Th, Tc, eps] of [[800, 300, 0.7], [1200, 400, 0.55], [500, 350, 0.9]] as const) {
      expect(trainEfficiency(Th, Tc, eps, 1)).toBeCloseTo(eps * (1 - Tc / Th), 12);
    }
  });

  it('a combined cycle never exceeds Carnot, for any stage count', () => {
    const r = rng(555);
    for (let i = 0; i < 20000; i++) {
      const Tc = range(r, 1, 900);
      const Th = Tc + range(r, 0, 1500);
      const eps = range(r, 0.01, 1);
      const n = 1 + Math.floor(r() * 12);
      const eta = trainEfficiency(Th, Tc, eps, n);
      expect(eta).toBeLessThanOrEqual(1 - Tc / Th + 1e-12);
      expect(eta).toBeGreaterThanOrEqual(0);
    }
  });

  it('a perfect single stage already is Carnot — stages only recover ε_iso losses', () => {
    expect(trainEfficiency(1400, 300, 1, 1)).toBeCloseTo(1 - 300 / 1400, 12);
    expect(trainEfficiency(1400, 300, 1, 9)).toBeCloseTo(1 - 300 / 1400, 12);
  });

  it('adding stages climbs toward 1 − (Tc/Th)^ε_iso and stops there', () => {
    const Th = 1400;
    const Tc = 300;
    const eps = 0.8;
    const carnot = 1 - Tc / Th;
    // Taking n → ∞ in 1 − (1 − ε(1−x^(1/n)))^n gives exactly 1 − x^ε.
    const limit = 1 - Math.pow(Tc / Th, eps);
    let prev = 0;
    for (const n of [1, 2, 4, 8, 32, 256]) {
      const eta = trainEfficiency(Th, Tc, eps, n);
      expect(eta).toBeGreaterThan(prev);
      expect(eta).toBeLessThanOrEqual(limit + 1e-12);
      expect(eta).toBeLessThan(carnot);
      prev = eta;
    }
    expect(trainEfficiency(Th, Tc, eps, 100000)).toBeCloseTo(limit, 5);
    // "Only pays meaningfully when Th is extreme" (§3.4): the gain a second
    // stage buys grows with the temperature ratio.
    const gain = (Thx: number) => trainEfficiency(Thx, 300, eps, 2) - trainEfficiency(Thx, 300, eps, 1);
    expect(gain(1400)).toBeGreaterThan(gain(500));
    expect(gain(500)).toBeGreaterThan(gain(340));
  });

  it('reports no efficiency above Carnot unless the Demon is spending bits', () => {
    const r = rng(8);
    for (let i = 0; i < 3000; i++) {
      const s = randomState(r);
      s.controls.demonBypass = 0;
      const p = deriveParams(s);
      const rep = tick(s, p, { dt: 0.1 });
      expect(rep.eta).toBeLessThanOrEqual(rep.etaCarnot + 1e-12);
      expect(rep.bitsSpent).toBe(0);
    }
  });
});

describe('§3.3 — the Demon is an honest cheat', () => {
  it('spends at least enough bits to cover the entropy it borrows', () => {
    const r = rng(1234);
    let bypassed = 0;
    for (let i = 0; i < 6000; i++) {
      const s = randomState(r);
      s.buffers.info = range(r, 1e3, 1e6);
      s.controls.demonBypass = 1;
      s.controls.routing = { bank: 1, cool: 0, compute: 0, repair: 0 };
      const p = deriveParams(s);
      const Tc = s.reservoirs.Tc;
      const rep = tick(s, p, { dt: 0.1 });
      if (rep.eta > rep.etaCarnot + 1e-12) {
        bypassed++;
        const deficit = (rep.qExtracted * rep.dt * (rep.eta - rep.etaCarnot)) / Tc;
        // Bits bought must repay the borrowed entropy, with the markup.
        expect(rep.bitsSpent * K_B_GAME * LN2).toBeGreaterThan(deficit - 1e-12);
        expect(rep.ledger.engine + rep.ledger.information + rep.ledger.parasitic).toBeGreaterThan(-1e-9);
      }
    }
    expect(bypassed).toBeGreaterThan(200);
  });

  it('cannot sort more bits than the dissipated energy affords', () => {
    const r = rng(20);
    for (let i = 0; i < 3000; i++) {
      const s = randomState(r);
      s.controls.routing = { bank: 0, cool: 0, compute: 1, repair: 0 };
      s.controls.demonBypass = 0;
      s.buffers.info = 0;
      const p = deriveParams(s);
      const rep = tick(s, p, { dt: 0.1 });
      if (rep.bitsSorted > 0) {
        // Bound is against the Tc that was in force when the sorter ran.
        const bound = (rep.pCompute * rep.dt) / (K_B_GAME * rep.tcSort * LN2);
        expect(rep.bitsSorted).toBeLessThanOrEqual(bound + 1e-6);
      }
    }
  });

  it('loses the buffer to thermal noise faster when Tc is high', () => {
    const mk = (Tc: number) => {
      const s = newGame();
      s.reservoirs.Tc = Tc;
      s.reservoirs.Th = Tc;
      s.buffers.info = 10000;
      s.controls.burnRate = 0;
      s.controls.routing = { bank: 1, cool: 0, compute: 0, repair: 0 };
      const p = deriveParams(s);
      for (let i = 0; i < 600; i++) tick(s, p, { dt: 1 });
      return s.buffers.info;
    };
    expect(mk(600)).toBeLessThan(mk(300));
    expect(mk(300)).toBeLessThan(mk(50));
  });

  it('erasure costs k_B·Tc·ln2 per bit and the heat lands immediately', () => {
    const mk = () => {
      const s = newGame();
      s.reservoirs.Tc = 350;
      s.reservoirs.Th = 350;
      s.buffers.info = 50000;
      s.controls.burnRate = 0;
      s.controls.radiator = { condenser: 1, heatPump: 0, erasure: 0 };
      return s;
    };
    const s = mk();
    const control = mk();
    const p = deriveParams(s);
    const before = s.reservoirs.Tc;
    const rep = tick(s, p, { dt: 0.1, purge: true });
    tick(control, deriveParams(control), { dt: 0.1, purge: false });
    // Thermal noise takes its cut before the purge does, so the buffer is
    // fractionally short of what was put in. That is the system working.
    expect(rep.bitsErased).toBeGreaterThan(49900);
    expect(rep.bitsErased).toBeLessThan(50000);
    expect(rep.bitsErased + rep.bitsDecayed).toBeCloseTo(50000, 6);
    expect(s.buffers.info).toBe(0);
    const expectedJ = rep.bitsErased * K_B_GAME * before * LN2;
    // The erasure ledger term is exactly E/Tc: all of it landed in the cold
    // reservoir, because no radiator area was allocated to the erasure path.
    expect(rep.ledger.erasure).toBeCloseTo(expectedJ / before, 10);
    // And against an otherwise identical tick that did not purge, the whole
    // temperature difference is the Landauer bill — to within the fraction of
    // a percent the now-hotter condenser radiates back out in the same step.
    const observedJ = (s.reservoirs.Tc - control.reservoirs.Tc) * p.Cc;
    expect(Math.abs(observedJ / expectedJ - 1)).toBeLessThan(0.005);
    expect(s.reservoirs.Tc).toBeGreaterThan(control.reservoirs.Tc);
  });
});

describe('§2.2 — the T⁴ dead zone is real', () => {
  it('radiator flux collapses as Tc approaches the sink', () => {
    const emiss = 0.9;
    const area = 40;
    const q = (Tc: number, Ts: number) => emiss * SIGMA_SB * area * (Tc ** 4 - Ts ** 4);
    expect(q(400, 288)).toBeGreaterThan(q(300, 288) * 3);
    expect(q(289, 288)).toBeLessThan(q(400, 288) * 0.01);
    // One kelvin above sink sheds ~0.5% of what 112 K above sheds. Getting
    // the last kelvin out is the whole problem.
    expect(q(289, 288) / q(400, 288)).toBeLessThan(0.006);
    expect(q(288.000001, 288)).toBeLessThan(0.001);
  });

  it('is non-negative in entropy whether heat flows out or in', () => {
    const r = rng(66);
    for (let i = 0; i < 2000; i++) {
      const s = randomState(r);
      // Force the cold reservoir well below the sink, with no burn and no
      // gradient, so heat can only flow the wrong way: in, from the sink.
      s.progress.sinkTier = 0;
      s.reservoirs.Tamb = 350;
      s.reservoirs.Tc = range(r, 5, 250);
      s.reservoirs.Th = s.reservoirs.Tc;
      s.controls.burnRate = 0;
      s.controls.governor = false;
      s.controls.routing = { bank: 1, cool: 0, compute: 0, repair: 0 };
      s.controls.radiator = { condenser: 1, heatPump: 0, erasure: 0 };
      const p = deriveParams(s);
      const rep = tick(s, p, { dt: 1 });
      expect(rep.qRad).toBeLessThan(0);
      expect(rep.ledger.radiator).toBeGreaterThan(0);
    }
  });

  it('cannot passively cool below the CMB', () => {
    const s = newGame();
    s.progress.sinkTier = 3;
    s.progress.act = 5;
    s.reservoirs.Tc = 8;
    s.reservoirs.Th = 8;
    s.controls.burnRate = 0;
    s.controls.routing = { bank: 1, cool: 0, compute: 0, repair: 0 };
    const p = deriveParams(s);
    expect(p.atCmbFloor).toBe(true);
    for (let i = 0; i < 200000; i++) tick(s, p, { dt: 1 });
    expect(s.reservoirs.Tc).toBeGreaterThan(T_CMB - 1e-6);
  });
});

describe('§3.1 — heat pumps stay under the Carnot COP', () => {
  it('never lifts more heat than the Carnot COP would allow', () => {
    const r = rng(777);
    let pumped = 0;
    for (let i = 0; i < 6000; i++) {
      const s = randomState(r);
      s.controls.routing = { bank: 0, cool: 1, compute: 0, repair: 0 };
      s.controls.radiator = { condenser: 0.4, heatPump: 0.6, erasure: 0 };
      const p = deriveParams(s);
      const rep = tick(s, p, { dt: 0.1 });
      if (rep.qLift > 0 && rep.pCool > 0 && rep.tRej > rep.tcPump) {
        pumped++;
        // Against the Tc the pump actually saw, not the one the tick started with.
        const carnotCop = rep.tcPump / (rep.tRej - rep.tcPump);
        expect(rep.qLift / rep.pCool).toBeLessThanOrEqual(carnotCop * (1 + 1e-9));
      }
      expect(rep.ledger.heatPump).toBeGreaterThan(-1e-9);
    }
    expect(pumped).toBeGreaterThan(500);
  });

  it('gets superlinearly worse the further below the rejection temperature it reaches', () => {
    const cop = (Tc: number, Trej: number) => (0.5 * Tc) / Math.max(Trej - Tc, 0.5);
    expect(cop(280, 300)).toBeGreaterThan(cop(200, 300));
    expect(cop(200, 300)).toBeGreaterThan(cop(100, 300));
    expect(cop(20, 300)).toBeLessThan(cop(100, 300) / 4);
  });
});
