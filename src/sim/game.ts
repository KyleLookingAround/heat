import { DT } from './constants.ts';
import { emergencyVent, tick } from './engine.ts';
import { addLedger, emptyLedger } from './ledger.ts';
import { catchUp, type OfflineResult } from './offline.ts';
import { deriveParams, type Params } from './params.ts';
import { climbSink, recurrence, scram, swapFluid, updateAct } from './prestige.ts';
import { load, save } from './save.ts';
import { markSeen, newGame } from './state.ts';
import { buyNegentropy, buyStructure } from './trees.ts';
import { buyUpgrade } from './upgrades.ts';
import type { EntropyLedger, GameState, TickReport } from './types.ts';
import type { FluidId } from './fluids.ts';

export interface LogEntry {
  t: number;
  text: string;
  kind: 'info' | 'warn' | 'alarm' | 'good';
}

/** A fixed-length ring of samples for the scope and the strip charts. */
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
  /** Oldest-to-newest. */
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
}

const HISTORY = 600;

/**
 * Owns the simulation clock. The sim itself is headless and deterministic;
 * this is the only place that knows about wall time, and even here render is
 * fully decoupled — `step` runs whole fixed timesteps and nothing else.
 */
export class Game {
  state: GameState;
  params: Params;
  last: TickReport | null = null;
  /** Entropy accumulated since load, for the ledger panel. */
  session: EntropyLedger = emptyLedger();
  log: LogEntry[] = [];
  offline: OfflineResult | null = null;

  readonly hEta = new Ring(HISTORY);
  readonly hInfo = new Ring(HISTORY);
  readonly hWork = new Ring(HISTORY);
  readonly hTh = new Ring(HISTORY);
  readonly hTc = new Ring(HISTORY);

  private accumulator = 0;
  private purgeRequested = false;
  private lastFlags = { netNegative: false, spiral: false, forcedVent: false };
  private sampleAcc = 0;

  constructor(state?: GameState) {
    this.state = state ?? newGame();
    this.params = deriveParams(this.state);
  }

  static fromStorage(storage: Storage, nowMs: number): Game {
    const loaded = load(storage);
    const g = new Game(loaded ?? undefined);
    if (loaded) {
      g.offline = catchUp(g.state, nowMs);
      g.params = deriveParams(g.state);
      if (g.offline) {
        const mins = Math.round(g.offline.simulated / 60);
        g.push(
          `Catch-up: ${mins} min simulated, ${fmtJ(g.offline.workGained)} banked${g.offline.ranDry ? ', tank ran dry' : ''}.`,
          g.offline.ranDry ? 'warn' : 'info',
        );
      }
    } else {
      g.state.lastSeen = nowMs;
      g.push('Cold start. Ambient 288.15 K. Light the burner.', 'info');
    }
    return g;
  }

  /** Advance by real elapsed milliseconds, in whole fixed timesteps. */
  step(realMs: number): number {
    // A backgrounded tab can hand us an enormous delta; cap it rather than
    // freezing the frame, and let offline catch-up handle long absences.
    this.accumulator += Math.min(realMs, 2000) / 1000;
    let n = 0;
    while (this.accumulator >= DT && n < 240) {
      const purge = this.purgeRequested;
      this.purgeRequested = false;
      const report = tick(this.state, this.params, { dt: DT, purge });
      this.last = report;
      addLedger(this.session, report.ledger);
      this.accumulator -= DT;
      n++;
      this.watch(report);
      this.sampleAcc += DT;
      if (this.sampleAcc >= 0.2) {
        this.sampleAcc = 0;
        this.hEta.push(report.eta);
        this.hInfo.push(this.state.buffers.info);
        this.hWork.push(report.wNet);
        this.hTh.push(this.state.reservoirs.Th);
        this.hTc.push(this.state.reservoirs.Tc);
      }
    }
    if (n > 0) updateAct(this.state);
    return n;
  }

  /** Legible-before-fatal: the panel says something the moment it turns. */
  private watch(r: TickReport): void {
    const f = r.flags;
    if (f.netNegative && !this.lastFlags.netNegative) {
      this.push('W_net has crossed zero. Parasitics now exceed gross output.', 'warn');
    } else if (!f.netNegative && this.lastFlags.netNegative) {
      this.push('W_net positive. Banking again.', 'good');
    }
    if (f.spiral && !this.lastFlags.spiral) {
      this.push('SPIRAL — bank draining. Vent, or cut the parasitic channels.', 'alarm');
    }
    if (f.forcedVent && !this.lastFlags.forcedVent) {
      this.push('INTEGRITY ZERO — forced vent. The hot reservoir is gone.', 'alarm');
    }
    this.lastFlags = { netNegative: f.netNegative, spiral: f.spiral, forcedVent: f.forcedVent };
  }

  push(text: string, kind: LogEntry['kind'] = 'info'): void {
    this.log.unshift({ t: this.state.run.elapsed, text, kind });
    if (this.log.length > 60) this.log.length = 60;
  }

  private refresh(): void {
    this.params = deriveParams(this.state);
  }

  // ---- Player actions ---------------------------------------------------

  buy(id: string): boolean {
    const ok = buyUpgrade(this.state, id);
    if (ok) {
      this.refresh();
      updateAct(this.state);
    }
    return ok;
  }

  buyNode(id: string): boolean {
    const ok = buyNegentropy(this.state, id);
    if (ok) this.refresh();
    return ok;
  }

  buyStructureNode(id: string): boolean {
    const ok = buyStructure(this.state, id);
    if (ok) this.refresh();
    return ok;
  }

  vent(): void {
    emergencyVent(this.state, this.params);
    this.push('Emergency vent. Momentum gone, run intact.', 'warn');
  }

  purge(): void {
    this.purgeRequested = true;
  }

  doScram(): boolean {
    const r = scram(this.state);
    if (!r.available) {
      this.push(r.reason, 'warn');
      return false;
    }
    this.refresh();
    this.push(
      `SCRAM. +${r.negentropy} Negentropy. Ambient is now ${this.state.reservoirs.Tamb.toFixed(2)} K — you did that.`,
      'alarm',
    );
    markSeen(this.state, 'firstScram');
    return true;
  }

  doRecurrence(): boolean {
    const r = recurrence(this.state);
    if (!r.available) {
      this.push(r.reason, 'warn');
      return false;
    }
    this.refresh();
    this.session = emptyLedger();
    this.push(`RECURRENCE. +${r.structure} Structure. Ambient reset. Everything else is gone.`, 'alarm');
    return true;
  }

  climb(): boolean {
    const ok = climbSink(this.state);
    if (ok) {
      this.refresh();
      this.push(`Sink tier raised. T_sink is now ${this.params.tSink.toFixed(2)} K.`, 'good');
    }
    return ok;
  }

  swap(id: FluidId): boolean {
    const ok = swapFluid(this.state, id);
    if (ok) {
      this.refresh();
      this.push(`Draining for changeover. ${Math.round(this.state.progress.changeover)} s of nothing.`, 'warn');
    }
    return ok;
  }

  persist(storage: Storage, nowMs: number): void {
    save(this.state, nowMs, storage);
  }
}

function fmtJ(x: number): string {
  const units = ['J', 'kJ', 'MJ', 'GJ', 'TJ', 'PJ'];
  let i = 0;
  let v = Math.abs(x);
  while (v >= 1000 && i < units.length - 1) {
    v /= 1000;
    i++;
  }
  return `${(x < 0 ? -v : v).toFixed(2)} ${units[i]}`;
}
