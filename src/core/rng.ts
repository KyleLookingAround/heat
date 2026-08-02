// Deterministic randomness. Everything here is a pure function of its inputs so
// the whole simulation stays replayable from (seed, tick).

/** mulberry32 — small, fast, good enough distribution for a game. */
export function rand(seed: number): number {
  let t = (seed + 0x6d2b79f5) | 0;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

/** Hash two integers into a stable [0,1). */
export function hash2(a: number, b: number): number {
  return rand(Math.imul(a | 0, 374761393) + Math.imul(b | 0, 668265263));
}

/** Smoothstep — cubic ease, so interpolated noise has no visible corners. */
function smooth(t: number): number {
  return t * t * (3 - 2 * t);
}

/**
 * 1D value noise in [-1, 1], continuous in `x`.
 *
 * This is what makes a failing gauge convincing. A gauge that jitters is
 * obviously broken and the player discounts it. A gauge that wanders slowly
 * away from the truth reads like a real measurement, and the player trusts it
 * right up until the water is in the cellar.
 */
export function noise1(seed: number, x: number): number {
  const i = Math.floor(x);
  const f = x - i;
  const a = hash2(seed, i) * 2 - 1;
  const b = hash2(seed, i + 1) * 2 - 1;
  return a + (b - a) * smooth(f);
}

/**
 * Two octaves — a slow wander with a slight unevenness riding on it.
 *
 * The second octave is deliberately kept slow and quiet. Push it faster and the
 * reading starts to tremble, which reads as "broken instrument" and the player
 * stops trusting it. The whole point is that they keep trusting it.
 */
export function drift(seed: number, x: number): number {
  return noise1(seed, x) * 0.82 + noise1(seed ^ 0x9e3779b9, x * 1.9) * 0.18;
}
