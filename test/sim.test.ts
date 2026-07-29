import { describe, expect, it } from 'vitest';
import { DT, T_AMB_BASE, T_AMB_MAX_RISE } from '../src/sim/constants.ts';
import { emergencyVent, tick } from '../src/sim/engine.ts';
import { Game, Ring } from '../src/sim/game.ts';
import { audit } from '../src/sim/ledger.ts';
import { catchUp } from '../src/sim/offline.ts';
import { deriveParams } from '../src/sim/params.ts';
import { previewScram, scram, updateAct } from '../src/sim/prestige.ts';
import { deserialise, migrate, serialise, STORAGE_KEY } from '../src/sim/save.ts';
import { newGame, SAVE_VERSION } from '../src/sim/state.ts';
import { buyNegentropy } from '../src/sim/trees.ts';
import { buyUpgrade, UPGRADES, upgradeCost } from '../src/sim/upgrades.ts';
import type { GameState } from '../src/sim/types.ts';
import { randomState, rng } from './helpers.ts';

function advance(s: GameState, seconds: number, rederiveEvery = 60): void {
  let p = deriveParams(s);
  const steps = Math.round(seconds / DT);
  for (let i = 0; i < steps; i++) {
    if (i % Math.round(rederiveEvery / DT) === 0) p = deriveParams(s);
    tick(s, p, { dt: DT });
  }
}

describe('§9 — the sim is headless and deterministic', () => {
  it('produces bit-identical runs from identical inputs', () => {
    const a = newGame();
    const b = newGame();
    advance(a, 400);
    advance(b, 400);
    expect(a.reservoirs).toEqual(b.reservoirs);
    expect(a.buffers).toEqual(b.buffers);
    expect(a.run).toEqual(b.run);
  });

  it('never reads wall time from inside a tick', () => {
    // A tick given the same state twice must do the same thing, whenever it runs.
    const s = newGame();
    advance(s, 60);
    const snapshot = JSON.parse(JSON.stringify(s)) as GameState;
    const p = deriveParams(s);
    const first = tick(s, p, { dt: DT });
    const again = tick(snapshot, deriveParams(snapshot), { dt: DT });
    expect(again.wGross).toBe(first.wGross);
    expect(again.ledger.total).toBe(first.ledger.total);
  });
});

describe('§10 — balance targets', () => {
  it('reaches a first meaningful upgrade in under 90 seconds', () => {
    const s = newGame();
    const cheapest = Math.min(...UPGRADES.filter((u) => u.act === 1).map((u) => upgradeCost(u, 0)));
    let t = 0;
    let p = deriveParams(s);
    while (t < 90 && s.buffers.work < cheapest) {
      tick(s, p, { dt: DT });
      t += DT;
    }
    expect(s.buffers.work).toBeGreaterThanOrEqual(cheapest);
    expect(t).toBeLessThan(90);
    void p;
  });

  it('keeps Act I bare — no routing, no radiators, no Demon', () => {
    const s = newGame();
    expect(s.progress.act).toBe(1);
    const visible = UPGRADES.filter((u) => u.act <= 1).map((u) => u.id);
    expect(visible).not.toContain('radiator');
    expect(visible).not.toContain('sorter');
    expect(visible).not.toContain('heatPump');
  });

  it('makes plant efficiency go the wrong way as you get better at burning things', () => {
    // §5, Act I. Cycle η rises with Th and that is correct thermodynamics —
    // a hotter boiler against the same condenser is a better engine. The
    // number that falls is plant η, work per joule actually burnt, because
    // past the fluid's range most of the fire stops being absorbed at all.
    const run = (burnerLevel: number) => {
      const s = newGame();
      s.upgrades = { burner: burnerLevel, feed: burnerLevel, boiler: 2 };
      s.buffers.fuel = 1e9;
      advance(s, 2400);
      return tick(s, deriveParams(s), { dt: DT });
    };
    const curve = [0, 2, 4, 6, 10, 15].map(run);
    for (const r of curve) expect(r.eta).toBeLessThanOrEqual(r.etaCarnot + 1e-12);

    const peak = Math.max(...curve.map((r) => r.etaPlant));
    const last = curve[curve.length - 1];
    // It peaks early and then collapses by more than an order of magnitude.
    expect(curve[1].etaPlant).toBeCloseTo(peak, 6);
    expect(last.etaPlant).toBeLessThan(peak / 10);
    // And it really is the stack that eats it.
    expect(last.qStack / last.qIn).toBeGreaterThan(0.9);
    // Meanwhile gross output still rises, so scaling up is not simply wrong —
    // it is a trade you have to make deliberately.
    expect(last.wGross).toBeGreaterThan(curve[1].wGross);
  });

  it('gives Th a ceiling no amount of burner buying can escape', () => {
    const peak = (level: number) => {
      const s = newGame();
      s.upgrades = { burner: level, feed: level, boiler: 4, tank: 8, harvester: 8 };
      s.buffers.fuel = 1e7;
      advance(s, 4000);
      return s.reservoirs.Th;
    };
    const a = peak(8);
    const b = peak(20);
    expect(a).toBeLessThan(4000);
    expect(b).toBeLessThan(4000);
    // Twelve more burner levels is ~1000× the fuel energy. Radiative losses
    // scale as T⁴, so even an unbounded plant would only get 1000^(1/4) ≈ 5.6×
    // out of it; the fluid range clamps it harder still.
    expect(b / a).toBeLessThan(2.5);
  });
});

describe('§3.1 — the death spiral is survivable and legible', () => {
  it('drains the bank when parasitics exceed gross output, and flags it', () => {
    const s = newGame();
    s.upgrades = { burner: 3, boiler: 3, radiator: 4 };
    s.progress.act = 2;
    advance(s, 600);
    s.buffers.work = 5e5;
    // Everything into cooling: nothing banked, overhead still charged.
    s.controls.routing = { bank: 0, cool: 1, compute: 0, repair: 0 };
    const p = deriveParams(s);
    let flagged = false;
    for (let i = 0; i < 8000; i++) {
      const r = tick(s, p, { dt: DT });
      if (r.flags.netNegative) flagged = true;
    }
    expect(flagged).toBe(true);
    expect(s.buffers.work).toBeLessThan(5e5);
  });

  it('lets an emergency vent escape instantly, keeping the run', () => {
    const s = newGame();
    s.upgrades = { burner: 5, feed: 4, boiler: 3 };
    advance(s, 1200);
    const before = s.reservoirs.Th;
    const p = deriveParams(s);
    emergencyVent(s, p);
    expect(s.reservoirs.Th).toBeLessThan(before);
    expect(s.reservoirs.Th).toBeLessThanOrEqual(Math.max(p.tSink, s.reservoirs.Tc) + 1e-9);
    // The run survives: upgrades, ambient and progress are all untouched.
    expect(s.upgrades.burner).toBe(5);
    expect(s.reservoirs.Tamb).toBe(T_AMB_BASE);
  });

  it('counts the vented heat as entropy generated, not as a free reset', () => {
    const s = newGame();
    s.upgrades = { burner: 5, feed: 4, boiler: 3 };
    advance(s, 1200);
    const before = s.run.entropyTotal;
    emergencyVent(s, deriveParams(s));
    expect(s.run.entropyTotal).toBeGreaterThan(before);
  });
});

describe('§6 — prestige', () => {
  it('rewards how well you ran, not how long', () => {
    const efficient = newGame();
    efficient.run.effWorkIntegral = 4e9;
    efficient.run.heatDumped = 1e10;
    efficient.progress.act = 3;
    const grindy = newGame();
    grindy.run.effWorkIntegral = 4e8;
    grindy.run.heatDumped = 4e11;
    grindy.progress.act = 3;
    expect(previewScram(efficient).negentropy).toBeGreaterThan(previewScram(grindy).negentropy);
    // ...and the one that dumped more heat pays more ambient for it.
    expect(previewScram(grindy).ambRise).toBeGreaterThan(previewScram(efficient).ambRise);
  });

  it('turns the ratchet on Scram and keeps everything else', () => {
    const s = newGame();
    s.progress.act = 3;
    s.run.effWorkIntegral = 8e9;
    s.run.heatDumped = 6e10;
    s.progress.negentropy = 0;
    const before = s.reservoirs.Tamb;
    const r = scram(s);
    expect(r.available).toBe(true);
    expect(s.progress.negentropy).toBeGreaterThan(0);
    expect(s.reservoirs.Tamb).toBeGreaterThan(before);
    expect(s.progress.scrams).toBe(1);
    expect(s.upgrades).toEqual({});
    expect(s.buffers.work).toBe(0);
  });

  it('caps how far T_amb can rise within one Recurrence — no unwinnable saves', () => {
    const s = newGame();
    s.progress.act = 3;
    for (let i = 0; i < 400; i++) {
      s.run.effWorkIntegral = 1e11;
      s.run.heatDumped = 1e14;
      scram(s);
    }
    expect(s.progress.ambRise).toBeLessThanOrEqual(T_AMB_MAX_RISE + 1e-9);
    expect(s.reservoirs.Tamb).toBeLessThanOrEqual(T_AMB_BASE + T_AMB_MAX_RISE + 1e-9);
  });

  it('lets Remediation buy the ratchet back down', () => {
    const s = newGame();
    s.reservoirs.Tamb = T_AMB_BASE + 10;
    s.progress.ambRise = 10;
    s.progress.negentropy = 999;
    const before = s.reservoirs.Tamb;
    expect(buyNegentropy(s, 'remediation')).toBe(true);
    expect(s.reservoirs.Tamb).toBeLessThan(before);
    expect(s.progress.ambRise).toBeLessThan(10);
  });

  it('never lets Remediation push ambient below baseline', () => {
    const s = newGame();
    s.progress.negentropy = 1e6;
    for (let i = 0; i < 200; i++) buyNegentropy(s, 'remediation');
    expect(s.reservoirs.Tamb).toBeGreaterThanOrEqual(T_AMB_BASE);
  });

  it('advances acts one at a time, on lifetime work then on prestige', () => {
    const s = newGame();
    expect(updateAct(s)).toBe(1);
    s.progress.lifetimeWork = 5e7;
    expect(updateAct(s)).toBe(2);
    s.progress.lifetimeWork = 6e8;
    expect(updateAct(s)).toBe(3);
    s.progress.scrams = 1;
    expect(updateAct(s)).toBe(4);
  });
});

describe('§9 — offline catch-up is mechanically honest', () => {
  it('burns buffered fuel and does not harvest while away', () => {
    const s = newGame();
    s.upgrades = { burner: 3, boiler: 3, radiator: 3 };
    advance(s, 600);
    s.buffers.fuel = 500;
    s.lastSeen = 1_000_000;
    const r = catchUp(s, 1_000_000 + 3600 * 1000);
    expect(r).not.toBeNull();
    expect(r!.fuelBurned).toBeGreaterThan(0);
    // Harvesting is off, so the tank can only have gone down.
    expect(s.buffers.fuel).toBeLessThanOrEqual(500 + 1e-9);
  });

  it('is bounded by the fuel buffer, which is the offline-duration upgrade', () => {
    const gained = (fuel: number) => {
      const s = newGame();
      s.upgrades = { burner: 3, boiler: 3, radiator: 3 };
      advance(s, 600);
      s.buffers.work = 0;
      s.buffers.fuel = fuel;
      s.lastSeen = 1_000_000;
      const r = catchUp(s, 1_000_000 + 6 * 3600 * 1000);
      return r!.workGained;
    };
    expect(gained(4000)).toBeGreaterThan(gained(400));
  });

  it('does not crater the plant it was handed — the stiff-step regression', () => {
    // A late-game plant has a thermal time constant of seconds. Stepping past
    // it used to fling Tc through the sink and destroy the run while the
    // player was not even looking.
    const s = newGame();
    s.upgrades = { burner: 6, feed: 5, boiler: 7, turbine: 5, radiator: 16, coating: 5, coldMass: 4, hotMass: 3 };
    s.progress.act = 3;
    advance(s, 3000);
    const Th0 = s.reservoirs.Th;
    const Tc0 = s.reservoirs.Tc;
    expect(Th0).toBeGreaterThan(400);
    s.buffers.fuel = 1e6;
    s.lastSeen = 1_000_000;
    catchUp(s, 1_000_000 + 3600 * 1000);
    const p = deriveParams(s);
    // Still running, still above sink, still generating a gradient.
    expect(s.reservoirs.Tc).toBeGreaterThan(p.tSink - 1e-6);
    expect(s.reservoirs.Th).toBeGreaterThan(s.reservoirs.Tc);
    expect(s.reservoirs.Th).toBeGreaterThan(Th0 * 0.5);
    expect(s.reservoirs.Tc).toBeGreaterThan(Tc0 * 0.5);
  });

  it('keeps the entropy audit intact across a catch-up', () => {
    const r2 = rng(4);
    for (let i = 0; i < 200; i++) {
      const s = randomState(r2);
      s.lastSeen = 1_000_000;
      const r = catchUp(s, 1_000_000 + 4 * 3600 * 1000);
      if (r) expect(audit(r.ledger)).toEqual([]);
    }
  });

  it('ignores absences shorter than the minimum', () => {
    const s = newGame();
    s.lastSeen = 1_000_000;
    expect(catchUp(s, 1_000_010)).toBeNull();
  });
});

describe('§9 — saves are legible, versioned and migrated', () => {
  it('round-trips exactly', () => {
    const s = newGame();
    advance(s, 300);
    const back = deserialise(serialise(s, 12345));
    expect(back).not.toBeNull();
    expect(back!.reservoirs.Th).toBeCloseTo(s.reservoirs.Th, 10);
    expect(back!.buffers.work).toBeCloseTo(s.buffers.work, 10);
  });

  it('is plain, indented JSON a player can open and edit', () => {
    const text = serialise(newGame(), 0);
    expect(text).toContain('\n');
    const raw = JSON.parse(text) as Record<string, unknown>;
    expect(raw.version).toBe(SAVE_VERSION);
    expect(raw).toHaveProperty('reservoirs');
  });

  it('migrates a v1 save forward without losing what it did have', () => {
    const v1 = {
      version: 1,
      reservoirs: { Th: 600, Tc: 400, Tamb: 291 },
      buffers: { work: 1234, info: 10, fuel: 50 },
      upgrades: { burner: 3 },
      progress: { act: 2, scrams: 1, fluid: 'water', sinkTier: 0, seen: [] },
    };
    const s = migrate(v1 as unknown as Record<string, unknown>);
    expect(s.version).toBe(SAVE_VERSION);
    expect(s.reservoirs.Th).toBe(600);
    expect(s.upgrades.burner).toBe(3);
    expect(s.progress.scrams).toBe(1);
    // Fields introduced after v1 are filled in rather than left undefined.
    expect(s.controls.radiator).toBeDefined();
    expect(s.buffers.cold).toBe(0);
    expect(s.progress.lifetimeWork).toBe(0);
  });

  it('sanitises a hand-edited save instead of trusting it', () => {
    const s = migrate({
      version: SAVE_VERSION,
      reservoirs: { Th: -5, Tc: NaN, Tamb: 0 },
      buffers: { work: -100, info: -1, fuel: NaN, cold: -3 },
      materials: { sigma: 40 },
      progress: { sinkTier: 99 },
    } as unknown as Record<string, unknown>);
    expect(s.reservoirs.Th).toBeGreaterThan(0);
    expect(Number.isFinite(s.reservoirs.Tc)).toBe(true);
    expect(s.buffers.work).toBe(0);
    expect(s.buffers.fuel).toBe(0);
    expect(s.materials.sigma).toBe(1);
    expect(s.progress.sinkTier).toBe(3);
  });

  it('survives corrupt storage without losing the session', () => {
    expect(deserialise('not json at all')).toBeNull();
    expect(deserialise('null')).toBeNull();
  });
});

describe('the scope ring buffer', () => {
  it('reads back oldest-to-newest before it wraps', () => {
    const r = new Ring(5);
    r.push(1);
    r.push(2);
    r.push(3);
    const out: number[] = [];
    r.forEach((v) => out.push(v));
    expect(out).toEqual([1, 2, 3]);
    expect(r.length).toBe(3);
    expect(r.max()).toBe(3);
  });

  it('keeps the newest samples once it wraps', () => {
    const r = new Ring(4);
    for (let i = 1; i <= 10; i++) r.push(i);
    const out: number[] = [];
    r.forEach((v) => out.push(v));
    expect(out).toEqual([7, 8, 9, 10]);
    expect(r.length).toBe(4);
    expect(r.max()).toBe(10);
  });

  it('reports the sample index and count the scope needs to plot', () => {
    const r = new Ring(3);
    r.push(5);
    r.push(6);
    const seen: Array<[number, number, number]> = [];
    r.forEach((v, i, n) => seen.push([v, i, n]));
    expect(seen).toEqual([
      [5, 0, 2],
      [6, 1, 2],
    ]);
  });

  it('is empty-safe', () => {
    const r = new Ring(4);
    expect(r.length).toBe(0);
    expect(r.max()).toBe(0);
  });
});

describe('the Game shell', () => {
  it('runs whole fixed timesteps and never partial ones', () => {
    const g = new Game();
    expect(g.step(0.05 * 1000)).toBe(0);
    expect(g.step(0.06 * 1000)).toBe(1);
    expect(g.step(1.0 * 1000)).toBe(10);
  });

  it('caps a huge frame delta rather than freezing', () => {
    const g = new Game();
    const n = g.step(600_000);
    expect(n).toBeLessThanOrEqual(240);
  });

  it('loads from storage, and starts fresh when there is nothing there', () => {
    const store = new Map<string, string>();
    const storage = {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => void store.set(k, v),
    } as unknown as Storage;

    const a = Game.fromStorage(storage, 1_000_000);
    a.step(5000);
    a.persist(storage, 1_000_000);
    expect(store.get(STORAGE_KEY)).toBeTruthy();

    const b = Game.fromStorage(storage, 1_000_000 + 3600 * 1000);
    expect(b.state.progress.lifetimeWork).toBeGreaterThanOrEqual(0);
    expect(b.offline).not.toBeNull();
  });

  it('refuses to spend Work it does not have', () => {
    const s = newGame();
    s.buffers.work = 10;
    expect(buyUpgrade(s, 'burner')).toBe(false);
    expect(s.upgrades.burner).toBeUndefined();
    expect(s.buffers.work).toBe(10);
  });

  it('refuses to buy upgrades from acts it has not reached', () => {
    const s = newGame();
    s.buffers.work = 1e15;
    expect(buyUpgrade(s, 'sorter')).toBe(false);
    s.progress.act = 3;
    expect(buyUpgrade(s, 'sorter')).toBe(true);
  });
});
