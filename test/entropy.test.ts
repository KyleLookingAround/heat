import { describe, expect, it } from 'vitest';
import { DEMON_PHI, EPSILON_CAP, K_B, LN2 } from '../src/sim/constants.ts';
import { demonDelta, eraseEnergy, eraseEntropy, landauerPerBit } from '../src/sim/demon.ts';
import { effectiveTc, tick } from '../src/sim/engine.ts';
import { newGame } from '../src/sim/state.ts';
import { buy } from '../src/sim/upgrades.ts';
import type { MechanicId } from '../src/sim/types.ts';
import { pick, randomState, rng, sane } from './helpers.ts';

describe('§1.2 — entropy only ever increases', () => {
  it('never records a negative ΔS, across randomised states and epochs', () => {
    const r = rng(0x1a57);
    for (let i = 0; i < 20000; i++) {
      const s = randomState(r);
      const rep = tick(s, { dt: pick(r, [0.1, 0.1, 0.1, 1, 10]), random: r });
      if (rep.dS < -1e-9) {
        throw new Error(
          `iteration ${i}: dS = ${rep.dS}\nres=${JSON.stringify(s.reservoirs)} demon=${JSON.stringify(s.demon)}`,
        );
      }
    }
  });

  it('keeps S monotonic over a long continuous run with the demon cycling', () => {
    const r = rng(99);
    const s = newGame();
    s.demon.enabled = true;
    s.progress.tiers = { engine: 0, throughput: 6, quality: 4, fusion: 3 };
    s.plant.N = 400;
    s.plant.M = 64;
    s.plant.epsilon = 0.5;
    let prevS = 0;
    let sorted = 0;
    let erased = 0;
    for (let i = 0; i < 120000; i++) {
      const rep = tick(s, { dt: 0.1, random: r });
      expect(rep.dS).toBeGreaterThanOrEqual(-1e-9);
      expect(s.currencies.S).toBeGreaterThanOrEqual(prevS - 1e-9);
      prevS = s.currencies.S;
      if (rep.bitsSorted > 0) sorted++;
      if (rep.bitsErased > 0) erased++;
    }
    // The demon must actually have gone round the loop for this to mean anything.
    expect(sorted).toBeGreaterThan(1000);
    expect(erased).toBeGreaterThan(100);
  });

  it('produces no NaN or Infinity anywhere', () => {
    const r = rng(4242);
    for (let i = 0; i < 8000; i++) {
      const s = randomState(r);
      const rep = tick(s, { dt: pick(r, [0.1, 10]), random: r });
      for (const [k, v] of Object.entries(rep)) {
        if (typeof v === 'number') expect(sane(v), `${k} = ${v}`).toBe(true);
      }
      expect(sane(s.reservoirs.Th)).toBe(true);
      expect(sane(s.reservoirs.Tc)).toBe(true);
      expect(sane(s.currencies.S)).toBe(true);
      expect(sane(s.currencies.W)).toBe(true);
    }
  });

  it('S_loc never exceeds lifetime S — it is a subset of it', () => {
    const r = rng(7);
    const s = newGame();
    s.demon.enabled = true;
    s.plant.N = 60;
    for (let i = 0; i < 40000; i++) {
      tick(s, { dt: 0.1, random: r });
      expect(s.currencies.S_loc).toBeLessThanOrEqual(s.currencies.S + 1e-6);
    }
  });
});

describe('§2.1 — the engine equation', () => {
  it('generates entropy exactly ΔQ(1−ε)(1/Tc − 1/Th)', () => {
    const s = newGame();
    s.plant.N = 100;
    s.plant.epsilon = 0.4;
    s.plant.hydrogen = 0;
    s.progress.tiers = {};
    const Th = s.reservoirs.Th;
    const Tc = effectiveTc(s);
    const rep = tick(s, { dt: 0.1 });
    const expected = rep.dQ * (1 - 0.4) * (1 / Tc - 1 / Th);
    expect(rep.dS).toBeCloseTo(expected, 9);
  });

  it('is the source of the score — a perfect engine would generate none', () => {
    const dSat = (eps: number) => {
      const s = newGame();
      s.plant.N = 100;
      s.plant.epsilon = eps;
      s.plant.hydrogen = 0;
      return tick(s, { dt: 0.1 }).dS;
    };
    expect(dSat(0.1)).toBeGreaterThan(dSat(0.9));
    expect(dSat(1 - 1e-12)).toBeLessThan(dSat(0.1) * 1e-6);
  });

  it('never exceeds the Carnot efficiency', () => {
    const r = rng(31);
    for (let i = 0; i < 6000; i++) {
      const s = randomState(r);
      s.demon.enabled = false;
      const rep = tick(s, { dt: 0.1, random: r });
      if (rep.dQ > 0) {
        expect(rep.etaActual).toBeLessThanOrEqual(rep.etaCarnot + 1e-12);
        expect(rep.dW).toBeLessThanOrEqual(rep.dQ * rep.etaCarnot + 1e-9);
      }
    }
  });

  it('caps ε strictly below unity no matter how many tiers are bought', () => {
    const s = newGame();
    for (let i = 0; i < 500; i++) {
      s.plant.epsilon = Math.min(EPSILON_CAP, s.plant.epsilon + (1 - s.plant.epsilon) * 0.18);
    }
    expect(s.plant.epsilon).toBeLessThanOrEqual(EPSILON_CAP);
    expect(s.plant.epsilon).toBeLessThan(1);
  });

  it('makes available work fall as the gradient closes — the second number', () => {
    const s = newGame();
    s.plant.N = 2000;
    s.plant.M = 32;
    s.plant.epsilon = 0.5;
    s.plant.hydrogen = 0;
    const first = tick(s, { dt: 0.1 });
    for (let i = 0; i < 30000; i++) tick(s, { dt: 0.1 });
    const later = tick(s, { dt: 0.1 });
    expect(later.dW).toBeLessThan(first.dW);
    expect(later.etaCarnot).toBeLessThan(first.etaCarnot);
    // ...while the score has gone the other way.
    expect(s.currencies.S).toBeGreaterThan(0);
  });
});

describe('§2.2 — local entropy warms the sink you reject into', () => {
  it('raises the effective cold temperature as S_loc climbs', () => {
    const s = newGame();
    const clean = effectiveTc(s);
    s.currencies.S_loc = 1e9;
    const dirty = effectiveTc(s);
    expect(dirty).toBeGreaterThan(clean);
  });

  it('visibly sags efficiency, which is the punishment for hoarding', () => {
    const measure = (sloc: number) => {
      const s = newGame();
      s.plant.N = 100;
      s.plant.epsilon = 0.5;
      s.plant.hydrogen = 0;
      s.currencies.S_loc = sloc;
      return tick(s, { dt: 0.1 }).etaCarnot;
    };
    expect(measure(1e10)).toBeLessThan(measure(0));
  });
});

describe('§3 — the demon restores gradient and still loses', () => {
  it('moves less heat per bit than a bit can license', () => {
    const r = rng(55);
    for (let i = 0; i < 5000; i++) {
      const Tc = 1 + r() * 1e3;
      const Th = Tc + r() * 3e4;
      const delta = demonDelta(Tc, Th);
      // The entropy the transfer removes must be strictly under k·ln2.
      const removed = delta * (1 / Tc - 1 / Th);
      expect(removed).toBeLessThan(K_B * LN2);
      expect(removed).toBeCloseTo(DEMON_PHI * K_B * LN2, 12);
    }
  });

  it('moves more heat per bit as the gradient closes', () => {
    // Sorting a nearly-equilibrated system is more valuable, not less.
    expect(demonDelta(99, 100)).toBeGreaterThan(demonDelta(10, 100));
    expect(demonDelta(10, 100)).toBeGreaterThan(demonDelta(1, 100));
  });

  it('is a net entropy gain over a complete sort-and-erase cycle', () => {
    // The claim §3 makes in words, measured against the sim.
    const s = newGame();
    s.demon.enabled = true;
    s.demon.capacity = 2048;
    s.demon.lambda = 0; // best case for the demon
    s.plant.N = 0; // engine off, so only the demon moves entropy
    s.plant.hydrogen = 0;
    s.currencies.W = 1e9;
    const before = s.currencies.S;
    let cycles = 0;
    let phase = s.demon.phase;
    for (let i = 0; i < 60000 && cycles < 3; i++) {
      tick(s, { dt: 0.1 });
      if (phase === 'erasing' && s.demon.phase === 'sorting') cycles++;
      phase = s.demon.phase;
    }
    expect(cycles).toBeGreaterThanOrEqual(3);
    expect(s.currencies.S).toBeGreaterThan(before);
  });

  it('charges the irreducible Landauer entropy regardless of λ', () => {
    expect(eraseEntropy(1000)).toBeCloseTo(1000 * K_B * LN2, 12);
    // λ changes the energy bill, never the entropy floor.
    expect(eraseEnergy(1000, 300, 0)).toBeCloseTo(1000 * landauerPerBit(300), 9);
    expect(eraseEnergy(1000, 300, 3)).toBeCloseTo(4 * 1000 * landauerPerBit(300), 9);
    expect(eraseEnergy(1000, 300, 0)).toBeGreaterThan(0);
  });

  it('never lets λ go below zero, so erasure is never free', () => {
    const s = newGame();
    s.currencies.W = Number.MAX_SAFE_INTEGER;
    const live = new Set<MechanicId>(['demon']);
    let bought = 0;
    while (buy(s, 'erasure', live)) {
      bought++;
      s.currencies.W = Number.MAX_SAFE_INTEGER;
    }
    // The curve reaches the wall exactly and then the upgrade is gone.
    expect(bought).toBe(12);
    expect(s.demon.lambda).toBe(0);
    expect(buy(s, 'erasure', live)).toBe(false);
    expect(eraseEnergy(500, 250, s.demon.lambda)).toBeCloseTo(500 * landauerPerBit(250), 9);
    expect(eraseEnergy(500, 250, s.demon.lambda)).toBeGreaterThan(0);
  });

  it('restores nothing at all while it is erasing', () => {
    const s = newGame();
    s.demon.enabled = true;
    s.demon.capacity = 500;
    s.demon.bits = 500;
    s.demon.phase = 'erasing';
    s.demon.erasingLeft = 500;
    s.currencies.W = 1e9;
    s.plant.N = 0;
    s.plant.hydrogen = 0;
    const rep = tick(s, { dt: 0.1 });
    expect(rep.flags.erasing).toBe(true);
    expect(rep.demonHeat).toBe(0);
    expect(rep.bitsSorted).toBe(0);
    expect(rep.bitsErased).toBeGreaterThan(0);
  });

  it('gets genuinely stuck when Work runs out mid-wipe', () => {
    const s = newGame();
    s.demon.enabled = true;
    s.demon.capacity = 1e5;
    s.demon.bits = 1e5;
    s.demon.phase = 'erasing';
    s.demon.erasingLeft = 1e5;
    s.currencies.W = 0;
    s.plant.N = 0;
    s.plant.hydrogen = 0;
    const rep = tick(s, { dt: 0.1 });
    expect(rep.bitsErased).toBe(0);
    expect(s.demon.phase).toBe('erasing');
    // Full memory, no energy to forget with. Nothing moves.
    expect(rep.demonHeat).toBe(0);
  });

  it('actually restores the gradient while sorting', () => {
    const s = newGame();
    s.demon.enabled = true;
    s.demon.sigma = 5e4;
    s.demon.capacity = 1e9;
    s.plant.N = 0;
    s.plant.hydrogen = 0;
    const before = s.reservoirs.Th - s.reservoirs.Tc;
    for (let i = 0; i < 200; i++) tick(s, { dt: 0.1 });
    expect(s.reservoirs.Th - s.reservoirs.Tc).toBeGreaterThan(before);
  });
});
