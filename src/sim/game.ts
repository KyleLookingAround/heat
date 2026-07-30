import { DT } from './constants.ts';
import { ARTIFACTS, artifactById, forget, resolveEnding, applySeed } from './curation.ts';
import { effectiveTc, liveMechanics, tick } from './engine.ts';
import { EPOCHS, MECHANIC_LABELS } from './epochs.ts';
import { deposit, feed } from './holes.ts';
import { buySpend, previewAdvance } from './negentropy.ts';
import { catchUp, type OfflineResult } from './offline.ts';
import { load, save } from './save.ts';
import { advanceEpoch, markSeen, newGame } from './state.ts';
import { DEMON_UNLOCK_WORK, HOLE_UNLOCK_WORK } from './tuning.ts';
import { buy } from './upgrades.ts';
import type { GameState, MechanicId, TickReport } from './types.ts';

export interface LogEntry {
  text: string;
  kind: 'info' | 'warn' | 'loss' | 'gain';
}

/** Fixed-length ring for the strip charts. */
export class Ring {
  private buf: Float64Array;
  private idx = 0;
  private filled = 0;
  constructor(readonly size: number) {
    this.buf = new Float64Array(size);
  }
  push(v: number): void {
    this.buf[this.idx] = v;
    this.idx = (this.idx + 1) % this.size;
    if (this.filled < this.size) this.filled++;
  }
  forEach(fn: (v: number, i: number, n: number) => void): void {
    const n = this.filled;
    const start = (this.idx - n + this.size) % this.size;
    for (let i = 0; i < n; i++) fn(this.buf[(start + i) % this.size], i, n);
  }
  get length(): number {
    return this.filled;
  }
  max(): number {
    let m = -Infinity;
    this.forEach((v) => {
      if (v > m) m = v;
    });
    return m === -Infinity ? 0 : m;
  }
  min(): number {
    let m = Infinity;
    this.forEach((v) => {
      if (v < m) m = v;
    });
    return m === Infinity ? 0 : m;
  }
}

const HISTORY = 240;

/** mulberry32 — seeded, so collisions are reproducible across a reload. */
function makeRandom(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Owns the clock. The sim itself is headless and never reads wall time; this
 * is the only place that does, and rendering is fully decoupled from it.
 */
export class Game {
  state: GameState;
  last: TickReport | null = null;
  log: LogEntry[] = [];
  offline: OfflineResult | null = null;
  /** Set when a modal beat should interrupt play. */
  interrupt: 'landauer' | 'advance' | 'ending' | null = null;

  readonly hS = new Ring(HISTORY);
  readonly hGradient = new Ring(HISTORY);
  readonly hBits = new Ring(HISTORY);
  readonly hW = new Ring(HISTORY);

  private accumulator = 0;
  private sampleAcc = 0;
  private random = makeRandom(0x9e3779b9);
  private lastFlags = { erasing: false, fusionDead: false, gradientDead: false };

  constructor(state?: GameState) {
    this.state = state ?? newGame();
  }

  static fromStorage(storage: Storage, nowMs: number): Game {
    const loaded = load(storage);
    const g = new Game(loaded ?? undefined);
    if (loaded) {
      g.offline = catchUp(g.state, nowMs);
    } else {
      g.state.lastSeen = nowMs;
      g.push('The stars are lit. Two numbers will move from here.', 'info');
    }
    return g;
  }

  get live(): Set<MechanicId> {
    return liveMechanics(this.state);
  }

  /** Advance by real elapsed ms, in whole fixed timesteps. */
  step(realMs: number): number {
    if (this.interrupt) return 0;
    this.accumulator += Math.min(realMs, 2000) / 1000;
    let n = 0;
    while (this.accumulator >= DT && n < 240) {
      const r = tick(this.state, { dt: DT, random: this.random });
      this.last = r;
      this.accumulator -= DT;
      n++;
      this.watch(r);
      this.sampleAcc += DT;
      if (this.sampleAcc >= 0.25) {
        this.sampleAcc = 0;
        this.hS.push(this.state.currencies.S);
        this.hGradient.push(Math.max(0, this.state.reservoirs.Th - effectiveTc(this.state)));
        this.hBits.push(this.state.demon.bits);
        this.hW.push(this.state.currencies.W);
      }
    }
    if (n > 0 && this.state.progress.epoch === 4) {
      const ending = resolveEnding(this.state);
      if (ending && !this.state.curation.ending) {
        this.state.curation.ending = ending;
        this.interrupt = 'ending';
      }
    }
    return n;
  }

  private watch(r: TickReport): void {
    const f = r.flags;
    if (f.fusionDead && !this.lastFlags.fusionDead) {
      this.push('Hydrogen exhausted. The hot reservoir will only fall from here.', 'loss');
    }
    if (f.erasing && !this.lastFlags.erasing) {
      this.push('Buffer full. The demon is erasing and restoring nothing.', 'warn');
    }
    if (f.gradientDead && !this.lastFlags.gradientDead) {
      this.push('Gradient closed. There is no work in a uniform temperature.', 'loss');
    }
    if (r.collision > 0) {
      this.push(`Brown dwarf collision. ${r.collision.toExponential(2)} into the hot reservoir.`, 'gain');
    }
    if (this.state.demon.sawLandauer && !this.state.progress.seen.includes('landauer')) {
      markSeen(this.state, 'landauer');
      this.interrupt = 'landauer';
    }
    this.lastFlags = { erasing: f.erasing, fusionDead: f.fusionDead, gradientDead: f.gradientDead };
  }

  push(text: string, kind: LogEntry['kind'] = 'info'): void {
    this.log.unshift({ text, kind });
    if (this.log.length > 40) this.log.length = 40;
  }

  // ---- Actions ----------------------------------------------------------

  buy(id: string): boolean {
    return buy(this.state, id, this.live);
  }

  buyOmega(id: string): boolean {
    return buySpend(this.state, id);
  }

  get demonUnlocked(): boolean {
    return this.state.demon.enabled || this.state.currencies.W >= DEMON_UNLOCK_WORK;
  }

  get holeUnlocked(): boolean {
    return this.state.hole.M > 0 || this.state.currencies.W >= HOLE_UNLOCK_WORK;
  }

  enableDemon(): boolean {
    if (!this.live.has('demon') || this.state.demon.enabled) return false;
    if (this.state.currencies.W < DEMON_UNLOCK_WORK) return false;
    this.state.currencies.W -= DEMON_UNLOCK_WORK;
    this.state.demon.enabled = true;
    this.push('Demon online. It will restore gradient, and it will still lose.', 'info');
    return true;
  }

  /** Bank a fraction of local entropy. Removed from S_loc, kept in S. */
  depositFraction(f: number): number {
    return deposit(this.state, this.state.currencies.S_loc * f);
  }

  /** Spend a fraction of Work growing the hole. */
  feedFraction(f: number): number {
    return feed(this.state, this.state.currencies.W * f);
  }

  advance(): boolean {
    const p = previewAdvance(this.state);
    if (!p.available) {
      this.push(p.reason, 'warn');
      return false;
    }
    const gained = p.omegaGain;
    const to = p.to!;
    if (!advanceEpoch(this.state)) return false;
    this.log = [];
    this.push(`${EPOCHS[to].name} era. +${gained} Ω.`, 'info');
    for (const m of EPOCHS[to].removes) this.push(`Deleted — ${MECHANIC_LABELS[m]}`, 'loss');
    this.interrupt = null;
    return true;
  }

  forgetArtifact(id: string): boolean {
    const a = artifactById(id);
    const ok = forget(this.state, id);
    if (ok && a) this.push(`Forgotten — ${a.name}. ${a.cost}`, 'loss');
    const ending = resolveEnding(this.state);
    if (ending && !this.state.curation.ending) {
      this.state.curation.ending = ending;
      this.interrupt = 'ending';
    }
    return ok;
  }

  /** §7.2 — the kept artifact seeds the next universe. */
  newUniverse(): void {
    const ending = this.state.curation.ending;
    const omegaKept = this.state.currencies.omega;
    const universes = this.state.progress.universes + 1;
    const fresh = newGame();
    applySeed(fresh, ending, omegaKept);
    fresh.progress.universes = universes;
    fresh.lastSeen = this.state.lastSeen;
    this.state = fresh;
    this.last = null;
    this.log = [];
    this.interrupt = null;
    this.offline = null;
    this.push(
      ending ? `A new universe. Carried over: ${ending}.` : 'A new universe, carrying nothing.',
      'info',
    );
  }

  dismiss(): void {
    this.interrupt = null;
  }

  persist(storage: Storage, nowMs: number): void {
    save(this.state, nowMs, storage);
  }

  /** All artifacts, for the curation UI. */
  get artifacts() {
    return ARTIFACTS;
  }
}
