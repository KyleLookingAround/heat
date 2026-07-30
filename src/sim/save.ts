import { newGame, SAVE_VERSION } from './state.ts';
import type { EpochId, GameState } from './types.ts';

export const STORAGE_KEY = 'last-gradient.save';

type Migration = (raw: Record<string, unknown>) => Record<string, unknown>;

/** No migrations yet — the hook exists so the first schema change is cheap. */
const MIGRATIONS: Record<number, Migration> = {};

/** Fill gaps from the template without clobbering anything the save had. */
function reconcile(target: unknown, template: unknown): unknown {
  if (template === null || typeof template !== 'object') {
    return target === undefined || target === null ? template : target;
  }
  if (Array.isArray(template)) return Array.isArray(target) ? target : template;
  const out: Record<string, unknown> = {};
  const src = (typeof target === 'object' && target !== null ? target : {}) as Record<string, unknown>;
  for (const [k, v] of Object.entries(template as Record<string, unknown>)) {
    out[k] = reconcile(src[k], v);
  }
  for (const [k, v] of Object.entries(src)) if (!(k in out)) out[k] = v;
  return out;
}

export function migrate(raw: Record<string, unknown>): GameState {
  let v = typeof raw.version === 'number' ? raw.version : 1;
  let cur = raw;
  while (v < SAVE_VERSION) {
    const step = MIGRATIONS[v];
    if (!step) break;
    cur = step(cur);
    v += 1;
  }
  cur.version = SAVE_VERSION;
  const merged = reconcile(cur, newGame() as unknown) as GameState;
  merged.version = SAVE_VERSION;
  return sanitise(merged);
}

/** Clamp anything a hand-edited save could have made non-physical. */
export function sanitise(s: GameState): GameState {
  const ok = (x: number, fallback: number) => (Number.isFinite(x) ? x : fallback);
  const r = s.reservoirs;
  r.Th = Math.max(1e-6, ok(r.Th, 1e4));
  r.Tc = Math.max(1e-6, ok(r.Tc, 1e2));
  r.Ch = Math.max(1, ok(r.Ch, 1e6));
  r.Cc = Math.max(1, ok(r.Cc, 4e7));

  const c = s.currencies;
  c.W = Math.max(0, ok(c.W, 0));
  c.S = Math.max(0, ok(c.S, 0));
  c.S_loc = Math.max(0, ok(c.S_loc, 0));
  c.omega = Math.max(0, Math.floor(ok(c.omega, 0)));

  s.plant.draw = Math.min(1, Math.max(0, ok(s.plant.draw, 1)));
  s.plant.N = Math.max(0, Math.floor(ok(s.plant.N, 1)));
  s.plant.M = Math.max(1, ok(s.plant.M, 1));
  // ε is strictly inside (0, 1). A save claiming otherwise is claiming a
  // perfect engine, which would generate no entropy and end the game.
  s.plant.epsilon = Math.min(0.999, Math.max(1e-6, ok(s.plant.epsilon, 0.04)));
  s.plant.hydrogen = Math.max(0, ok(s.plant.hydrogen, 0));
  s.plant.matter = Math.max(0, ok(s.plant.matter, 0));
  s.plant.infall = Math.min(1, Math.max(0, ok(s.plant.infall, 0)));

  s.demon.bits = Math.max(0, ok(s.demon.bits, 0));
  s.demon.capacity = Math.max(1, ok(s.demon.capacity, 4096));
  s.demon.sigma = Math.max(0, ok(s.demon.sigma, 260));
  s.demon.omegaRate = Math.max(1e-6, ok(s.demon.omegaRate, 900));
  // λ is the Landauer overhead. It can reach zero. It cannot go below it.
  s.demon.lambda = Math.max(0, ok(s.demon.lambda, 3));
  s.demon.erasingLeft = Math.max(0, ok(s.demon.erasingLeft, 0));

  s.hole.M = Math.max(0, ok(s.hole.M, 0));
  s.hole.stored = Math.max(0, ok(s.hole.stored, 0));

  s.curation.budget = Math.max(0, ok(s.curation.budget, 65536));

  const e = Math.round(ok(s.progress.epoch as number, 1));
  s.progress.epoch = Math.min(4, Math.max(1, e)) as EpochId;
  s.progress.clock = Math.max(0, ok(s.progress.clock, 1e6));
  return s;
}

export function serialise(s: GameState, now: number): string {
  return JSON.stringify({ ...s, lastSeen: now }, null, 1);
}

export function deserialise(text: string): GameState | null {
  try {
    const raw = JSON.parse(text) as Record<string, unknown>;
    if (typeof raw !== 'object' || raw === null) return null;
    return migrate(raw);
  } catch {
    return null;
  }
}

export function save(s: GameState, now: number, storage: Storage): void {
  try {
    storage.setItem(STORAGE_KEY, serialise(s, now));
    s.lastSeen = now;
  } catch {
    /* quota or private mode; the run continues, it just will not persist */
  }
}

export function load(storage: Storage): GameState | null {
  try {
    const text = storage.getItem(STORAGE_KEY);
    return text ? deserialise(text) : null;
  } catch {
    return null;
  }
}
