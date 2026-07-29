const SI = ['', 'k', 'M', 'G', 'T', 'P', 'E', 'Z', 'Y'];

/** SI-prefixed magnitude, e.g. 1.23 M. Falls back to exponent notation. */
export function si(x: number, digits = 2): string {
  if (!Number.isFinite(x)) return '—';
  const sign = x < 0 ? '-' : '';
  let v = Math.abs(x);
  if (v < 1e-3 && v > 0) return `${sign}${v.toExponential(digits)}`;
  let i = 0;
  while (v >= 1000 && i < SI.length - 1) {
    v /= 1000;
    i++;
  }
  if (i === SI.length - 1 && v >= 1000) return `${sign}${(v * 1000 ** i).toExponential(digits)}`;
  const d = v >= 100 ? Math.max(0, digits - 2) : v >= 10 ? Math.max(0, digits - 1) : digits;
  return `${sign}${v.toFixed(d)} ${SI[i]}`;
}

export const joules = (x: number) => `${si(x)}J`;
export const watts = (x: number) => `${si(x)}W`;
export const bits = (x: number) => `${si(x, 1)}b`;

export function temp(x: number, d = 1): string {
  return `${x.toFixed(d)} K`;
}

export function pct(x: number, d = 1): string {
  return `${(x * 100).toFixed(d)}%`;
}

export function duration(sec: number): string {
  if (!Number.isFinite(sec)) return '—';
  if (sec < 60) return `${sec.toFixed(0)}s`;
  if (sec < 3600) return `${Math.floor(sec / 60)}m ${Math.floor(sec % 60)}s`;
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  if (h < 24) return `${h}h ${m}m`;
  return `${Math.floor(h / 24)}d ${h % 24}h`;
}

/** Entropy, always with its unit, because the ledger is the point. */
export function entropy(x: number): string {
  return `${si(x, 3)}J/K`;
}

export function clock(sec: number): string {
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = Math.floor(sec % 60);
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}
