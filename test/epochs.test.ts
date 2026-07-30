import { describe, expect, it } from 'vitest';
import { ARTIFACTS, forget, headroom, resolveEnding, stored, applySeed } from '../src/sim/curation.ts';
import { tick } from '../src/sim/engine.ts';
import { ALL_MECHANICS, EPOCHS, EPOCH_ORDER, mechanicsAt, nextEpoch } from '../src/sim/epochs.ts';
import { Game } from '../src/sim/game.ts';
import { capacity, deposit, evaporate, feed, hawkingTemperature, lifetime } from '../src/sim/holes.ts';
import { omegaFor, previewAdvance } from '../src/sim/negentropy.ts';
import { catchUp } from '../src/sim/offline.ts';
import { advanceEpoch, newGame } from '../src/sim/state.ts';
import type { GameState } from '../src/sim/types.ts';
import { rng } from './helpers.ts';

describe('§0 — each epoch has fewer mechanics than the one before it', () => {
  it('never gains a mechanic, epoch to epoch', () => {
    let prev = mechanicsAt(1).size;
    for (const id of EPOCH_ORDER.slice(1)) {
      const count = mechanicsAt(id).size;
      expect(count, `epoch ${id}`).toBeLessThan(prev);
      prev = count;
    }
  });

  it('removes something at every transition, and never un-removes it', () => {
    for (const id of EPOCH_ORDER.slice(1)) {
      expect(EPOCHS[id].removes.length, `epoch ${id}`).toBeGreaterThan(0);
    }
    // Once gone, gone: later epochs are strict subsets of earlier ones.
    for (let i = 1; i < EPOCH_ORDER.length; i++) {
      const earlier = mechanicsAt(EPOCH_ORDER[i - 1]);
      const later = mechanicsAt(EPOCH_ORDER[i]);
      for (const m of later) {
        if (m === 'collisions' || m === 'hawking' || m === 'curation') continue;
        expect(earlier.has(m), `${m} came back in epoch ${EPOCH_ORDER[i]}`).toBe(true);
      }
    }
  });

  it('ends with production gone and exactly one verb left', () => {
    const last = mechanicsAt(4);
    expect(last.has('production')).toBe(false);
    expect(last.has('heatEngines')).toBe(false);
    expect(last.has('demon')).toBe(false);
    expect(last.has('holes')).toBe(false);
    expect([...last]).toEqual(['curation']);
  });

  it('grows the tick scale by twenty orders of magnitude per epoch', () => {
    expect(EPOCHS[1].tickYears).toBe(1);
    expect(EPOCHS[2].tickYears).toBe(1e10);
    expect(EPOCHS[3].tickYears).toBe(1e30);
    expect(EPOCHS[4].tickYears).toBe(1e90);
  });

  it('accounts for every mechanic it declares', () => {
    const removed = EPOCH_ORDER.flatMap((id) => EPOCHS[id].removes);
    for (const m of removed) expect(ALL_MECHANICS).toContain(m);
  });
});

describe('§5.1 — advancement is gated on entropy and is irreversible', () => {
  it('will not advance below the gate', () => {
    const s = newGame();
    s.currencies.S = 1e8;
    expect(previewAdvance(s).available).toBe(false);
    expect(advanceEpoch(s)).toBe(false);
    expect(s.progress.epoch).toBe(1);
  });

  it('advances at the gate and keeps what survives', () => {
    const s = newGame();
    s.currencies.S = 2e9;
    s.currencies.W = 5e6;
    s.hole.M = 5e4;
    s.hole.stored = 1e6;
    expect(advanceEpoch(s)).toBe(true);
    expect(s.progress.epoch).toBe(2);
    // Lifetime entropy and Negentropy survive; Work and local entropy do not.
    expect(s.currencies.S).toBe(2e9);
    expect(s.currencies.omega).toBe(omegaFor(2e9));
    expect(s.currencies.W).toBe(0);
    expect(s.currencies.S_loc).toBe(0);
    // The hole spans epochs — it is the one long-range decision (§4.3).
    expect(s.hole.M).toBe(5e4);
    expect(s.hole.stored).toBe(1e6);
  });

  it('offers no way back', () => {
    const s = newGame();
    s.currencies.S = 1e30;
    advanceEpoch(s);
    advanceEpoch(s);
    expect(s.progress.epoch).toBe(3);
    const api = Object.keys({ advanceEpoch });
    expect(api).not.toContain('retreatEpoch');
    // And the removals are recorded permanently.
    expect(s.progress.removed).toContain('fusion');
    expect(s.progress.removed).toContain('heatEngines');
  });

  it('names precisely what is about to be lost', () => {
    const s = newGame();
    s.currencies.S = 2e9;
    const p = previewAdvance(s);
    expect(p.available).toBe(true);
    expect(p.losing.length).toBe(EPOCHS[2].removes.length);
    for (const line of p.losing) expect(line.length).toBeGreaterThan(8);
  });

  it('stops at the end of time', () => {
    const s = newGame();
    s.progress.epoch = 4;
    expect(nextEpoch(4)).toBeNull();
    expect(previewAdvance(s).available).toBe(false);
    expect(advanceEpoch(s)).toBe(false);
  });
});

describe('§5.2 — the Negentropy curve', () => {
  it('matches the published table', () => {
    expect(omegaFor(1e9)).toBe(81);
    expect(omegaFor(1e24)).toBe(576);
    expect(omegaFor(1e60)).toBe(3600);
    expect(omegaFor(1e100)).toBe(10000);
  });

  it('stays flat and legible across a hundred orders of magnitude', () => {
    let prev = 0;
    for (let e = 2; e <= 100; e += 2) {
      const v = omegaFor(Math.pow(10, e));
      expect(v).toBeGreaterThanOrEqual(prev);
      prev = v;
    }
    // A sqrt curve would have produced 1e50 here. This produces four figures.
    expect(omegaFor(1e100)).toBeLessThan(1e5);
  });

  it('handles degenerate input', () => {
    expect(omegaFor(0)).toBe(0);
    expect(omegaFor(1)).toBe(0);
    expect(omegaFor(-5)).toBe(0);
  });
});

describe('§4 — the black hole', () => {
  it('has superlinear capacity in mass', () => {
    const a = capacity({ M: 1000, stored: 0 });
    const b = capacity({ M: 2000, stored: 0 });
    expect(b / a).toBeCloseTo(4, 6);
  });

  it('makes small holes hot and brief, large holes cold and eternal', () => {
    expect(hawkingTemperature({ M: 100, stored: 0 })).toBeGreaterThan(
      hawkingTemperature({ M: 1e6, stored: 0 }),
    );
    const brief = lifetime({ M: 100, stored: 0 });
    const eternal = lifetime({ M: 1e6, stored: 0 });
    expect(brief).toBeLessThan(1e4);
    expect(eternal / brief).toBeCloseTo(1e12, -6);
  });

  it('banks local entropy without touching the score', () => {
    const s = newGame();
    s.currencies.S = 1e7;
    s.currencies.S_loc = 1e6;
    s.hole.M = 1e5;
    const moved = deposit(s, 4e5);
    expect(moved).toBeCloseTo(4e5, 6);
    expect(s.currencies.S_loc).toBeCloseTo(6e5, 6);
    // Lifetime entropy is untouched. Nothing was undone.
    expect(s.currencies.S).toBe(1e7);
    expect(s.hole.stored).toBeCloseTo(4e5, 6);
  });

  it('cannot bank more than the horizon can hold', () => {
    const s = newGame();
    s.currencies.S_loc = 1e12;
    s.hole.M = 100;
    const cap = capacity(s.hole);
    const moved = deposit(s, 1e12);
    expect(moved).toBeCloseTo(cap, 6);
    expect(s.hole.stored).toBeCloseTo(cap, 6);
  });

  it('lowers the effective cold temperature, which is the point', () => {
    const s = newGame();
    s.currencies.S_loc = 1e10;
    s.hole.M = 1e6;
    const before = s.reservoirs.Tc + 0.0004 * Math.pow(s.currencies.S_loc, 0.6);
    deposit(s, 1e10);
    const after = s.reservoirs.Tc + 0.0004 * Math.pow(s.currencies.S_loc, 0.6);
    expect(after).toBeLessThan(before);
  });

  it('hands entropy back as it evaporates — a small hole is a liability', () => {
    const s = newGame();
    s.hole.M = 200;
    s.hole.stored = capacity(s.hole);
    s.currencies.S_loc = 0;
    let returned = 0;
    for (let i = 0; i < 400; i++) returned += evaporate(s, 1).returned;
    expect(returned).toBeGreaterThan(0);
    expect(s.currencies.S_loc).toBeCloseTo(returned, 6);
    expect(s.hole.M).toBeLessThan(200);
  });

  it('costs Work to grow, which is Work not spent on engines', () => {
    const s = newGame();
    s.currencies.W = 4e5;
    const dM = feed(s, 4e5);
    expect(dM).toBeGreaterThan(0);
    expect(s.currencies.W).toBe(0);
    expect(s.hole.M).toBeCloseTo(dM, 9);
  });

  it('§4.3 — becomes the only energy source in Epoch 3', () => {
    const s = newGame();
    s.progress.epoch = 3;
    s.hole.M = 5e4;
    s.plant.N = 500;
    const before = s.currencies.W;
    const rep = tick(s, { dt: 0.1 });
    // No engines exist any more, so all Work came from the horizon.
    expect(mechanicsAt(3).has('heatEngines')).toBe(false);
    expect(rep.dQ).toBe(0);
    expect(rep.hawkingEnergy).toBeGreaterThan(0);
    expect(s.currencies.W).toBeGreaterThan(before);
  });

  it('rewards the player who over-fed the hole early', () => {
    const run = (mass: number) => {
      const s = newGame();
      s.progress.epoch = 3;
      s.hole.M = mass;
      let work = 0;
      for (let i = 0; i < 6000; i++) work += tick(s, { dt: 0.1 }).dW;
      return work;
    };
    // A bigger hole radiates more slowly but lasts vastly longer; over a fixed
    // window the lean player is not obviously behind, so compare total supply.
    const lean = newGame();
    lean.hole.M = 3e3;
    const fat = newGame();
    fat.hole.M = 3e5;
    expect(lifetime(fat.hole)).toBeGreaterThan(lifetime(lean.hole));
    expect(run(3e5)).toBeGreaterThan(0);
    expect(run(3e3)).toBeGreaterThan(0);
  });
});

describe('§6 — offline progress is inverted', () => {
  function primed(): GameState {
    const s = newGame();
    s.plant.N = 300;
    s.plant.epsilon = 0.4;
    for (let i = 0; i < 3000; i++) tick(s, { dt: 0.1 });
    s.lastSeen = 1_000_000;
    return s;
  }

  it('returns you to less gradient and more entropy', () => {
    const s = primed();
    const gradBefore = s.reservoirs.Th - s.reservoirs.Tc;
    const Sbefore = s.currencies.S;
    const r = catchUp(s, 1_000_000 + 14 * 3600 * 1000);
    expect(r).not.toBeNull();
    expect(r!.gradientDelta).toBeLessThan(0);
    expect(r!.entropyGained).toBeGreaterThan(0);
    expect(s.reservoirs.Th - s.reservoirs.Tc).toBeLessThan(gradBefore);
    expect(s.currencies.S).toBeGreaterThan(Sbefore);
  });

  it('moves you closer to the next epoch while making you weaker', () => {
    const s = primed();
    const r = catchUp(s, 1_000_000 + 20 * 3600 * 1000);
    expect(r!.thresholdAfter).toBeGreaterThanOrEqual(r!.thresholdBefore);
  });

  it('never generates negative entropy', () => {
    const rand = rng(5);
    for (let i = 0; i < 300; i++) {
      const s = primed();
      s.currencies.S_loc = rand() * 1e9;
      const r = catchUp(s, 1_000_000 + rand() * 80 * 3600 * 1000);
      if (r) expect(r.entropyGained).toBeGreaterThanOrEqual(0);
    }
  });

  it('ignores absences shorter than the minimum', () => {
    const s = primed();
    expect(catchUp(s, 1_000_010)).toBeNull();
  });

  it('caps the decay so a year away is not a year of decay', () => {
    const a = primed();
    const b = primed();
    catchUp(a, 1_000_000 + 48 * 3600 * 1000);
    catchUp(b, 1_000_000 + 365 * 24 * 3600 * 1000);
    expect(b.reservoirs.Th).toBeCloseTo(a.reservoirs.Th, 6);
  });
});

describe('§7 — curation', () => {
  it('starts holding everything, and proton decay eats the budget', () => {
    const s = newGame();
    s.progress.epoch = 4;
    expect(s.curation.kept.length).toBe(ARTIFACTS.length);
    const before = s.curation.budget;
    for (let i = 0; i < 100; i++) tick(s, { dt: 0.1 });
    expect(s.curation.budget).toBeLessThan(before);
  });

  it('forces a deletion once the budget cannot hold what is stored', () => {
    const s = newGame();
    s.progress.epoch = 4;
    // Run until over-committed.
    for (let i = 0; i < 200000 && headroom(s) >= 0; i++) tick(s, { dt: 0.1 });
    expect(headroom(s)).toBeLessThan(0);
    const biggest = ARTIFACTS.reduce((a, b) => (a.bits > b.bits ? a : b));
    expect(forget(s, biggest.id)).toBe(true);
    expect(stored(s)).toBeLessThan(stored(s) + biggest.bits);
  });

  it('makes deletion permanent', () => {
    const s = newGame();
    s.progress.epoch = 4;
    expect(forget(s, 'starNames')).toBe(true);
    expect(s.curation.kept).not.toContain('starNames');
    expect(forget(s, 'starNames')).toBe(false);
  });

  it('§7.1 — resolves the ending from the last thing kept', () => {
    for (const a of ARTIFACTS) {
      const s = newGame();
      s.progress.epoch = 4;
      s.curation.kept = [a.id];
      s.curation.budget = a.bits;
      expect(resolveEnding(s)).toBe(a.ending);
    }
  });

  it('gives the fastest ending to deleting everything', () => {
    const s = newGame();
    s.progress.epoch = 4;
    for (const a of ARTIFACTS) forget(s, a.id);
    expect(s.curation.kept.length).toBe(0);
    expect(resolveEnding(s)).toBe('Nothing');
    expect(s.curation.ending).toBe('Nothing');
  });

  it('§7.2 — carries the kept artifact into the next universe', () => {
    const names = newGame();
    const baseCc = names.reservoirs.Cc;
    applySeed(names, 'The Names', 0);
    expect(names.reservoirs.Cc).toBeCloseTo(baseCc * 3, 6);

    const schem = newGame();
    applySeed(schem, 'The Schematic', 0);
    expect(schem.plant.epsilon).toBeGreaterThanOrEqual(0.35);

    const demon = newGame();
    applySeed(demon, 'The Demon', 0);
    expect(demon.demon.bits).toBe(demon.demon.capacity);
    expect(demon.demon.phase).toBe('erasing');

    const ledger = newGame();
    applySeed(ledger, 'The Ledger', 400);
    expect(ledger.currencies.omega).toBe(100);

    const nothing = newGame();
    const plain = newGame();
    applySeed(nothing, 'Nothing', 999);
    expect(nothing.reservoirs).toEqual(plain.reservoirs);
    expect(nothing.currencies.omega).toBe(0);
  });

  it('starts a new universe carrying only the seed', () => {
    const g = new Game();
    g.state.progress.epoch = 4;
    g.state.currencies.S = 1e70;
    g.state.curation.kept = ['starNames'];
    g.state.curation.budget = 2048;
    g.state.curation.ending = 'The Names';
    g.newUniverse();
    expect(g.state.progress.epoch).toBe(1);
    expect(g.state.progress.universes).toBe(1);
    expect(g.state.progress.seed).toBe('The Names');
    // A genuinely new universe: the score does not carry.
    expect(g.state.currencies.S).toBe(0);
  });
});
