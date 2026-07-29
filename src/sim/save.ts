import { SAVE_VERSION, newGame } from './state.ts';
import type { GameState } from './types.ts';

export const STORAGE_KEY = 'entropy-engine.save';

/**
 * Saves are plain JSON, schema-versioned, and deliberately legible. A player
 * who wants to open their own save and poke at it should be able to (§9).
 */
type Migration = (raw: Record<string, unknown>) => Record<string, unknown>;

const MIGRATIONS: Record<number, Migration> = {
  // v1 → v2: the radiator became a contended resource with an explicit split.
  1: (raw) => {
    const controls = (raw.controls ?? {}) as Record<string, unknown>;
    controls.radiator ??= { condenser: 1, heatPump: 0, erasure: 0 };
    raw.controls = controls;
    return raw;
  },
  // v2 → v3: act progression moved off elapsed time onto lifetime work.
  2: (raw) => {
    const progress = (raw.progress ?? {}) as Record<string, unknown>;
    progress.lifetimeWork ??= 0;
    progress.lifetimeEntropy ??= 0;
    raw.progress = progress;
    return raw;
  },
  // v3 → v4: cold-exergy became a first-class currency for Act V.
  3: (raw) => {
    const buffers = (raw.buffers ?? {}) as Record<string, unknown>;
    buffers.cold ??= 0;
    raw.buffers = buffers;
    return raw;
  },
};

/** Fill in anything a hand-edited or partial save left out, without clobbering. */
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
  // Keep unknown keys: a save written by a newer build should survive a
  // downgrade rather than silently lose data.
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
  const finite = (x: number, fallback: number) => (Number.isFinite(x) ? x : fallback);
  s.reservoirs.Tamb = Math.max(1, finite(s.reservoirs.Tamb, 288.15));
  s.reservoirs.Th = Math.max(0.05, finite(s.reservoirs.Th, s.reservoirs.Tamb));
  s.reservoirs.Tc = Math.max(0.05, finite(s.reservoirs.Tc, s.reservoirs.Tamb));
  s.buffers.work = Math.max(0, finite(s.buffers.work, 0));
  s.buffers.info = Math.max(0, finite(s.buffers.info, 0));
  s.buffers.fuel = Math.max(0, finite(s.buffers.fuel, 0));
  s.buffers.cold = Math.max(0, finite(s.buffers.cold, 0));
  s.materials.sigma = Math.min(1, Math.max(0, finite(s.materials.sigma, 1)));
  s.progress.sinkTier = Math.min(3, Math.max(0, Math.round(finite(s.progress.sinkTier, 0)))) as GameState['progress']['sinkTier'];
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
    /* quota or private mode: the run continues, it just will not persist */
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
