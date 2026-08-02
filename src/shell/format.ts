import { TICKS_PER_SECOND } from '../core/config.ts';

export function num(n: number): string {
  if (n >= 1e9) return (n / 1e9).toFixed(2) + 'B';
  if (n >= 1e6) return (n / 1e6).toFixed(2) + 'M';
  if (n >= 1e4) return Math.round(n).toLocaleString('en-GB');
  if (n >= 100) return Math.round(n).toString();
  if (n >= 10) return n.toFixed(1);
  return n.toFixed(2);
}

/** Per-tick figures are meaningless to a player. Show per second. */
export function rate(perTick: number): string {
  return num(perTick * TICKS_PER_SECOND) + '/s';
}

export function metres(m: number): string {
  return m.toFixed(2) + 'm';
}

export function pct(x: number): string {
  return Math.round(x * 100) + '%';
}

export function span(i: number): string {
  return String(i + 1).padStart(2, '0');
}

export function cost(c: { coin: number; stone: number }): string {
  const parts: string[] = [];
  if (c.coin) parts.push(`£${num(c.coin)}`);
  if (c.stone) parts.push(`${num(c.stone)} stone`);
  return parts.join(' · ') || 'free';
}
