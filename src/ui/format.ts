/**
 * Number formatting. §8: numbers must never reflow — they tick in place.
 *
 * Everything therefore returns a fixed-width shape: a mantissa with a constant
 * number of digits, and an exponent handled separately so the layout cannot
 * jump when a value crosses a power of ten.
 */

export interface Sci {
  mantissa: string;
  exponent: number;
}

/** Split into a fixed-width mantissa and an exponent. */
export function sci(x: number, digits = 3): Sci {
  if (!Number.isFinite(x) || x === 0) return { mantissa: (0).toFixed(digits), exponent: 0 };
  const neg = x < 0;
  const a = Math.abs(x);
  let e = Math.floor(Math.log10(a));
  let m = a / Math.pow(10, e);
  // Guard the edge where rounding pushes the mantissa to 10.
  if (Number(m.toFixed(digits)) >= 10) {
    m /= 10;
    e += 1;
  }
  return { mantissa: (neg ? -m : m).toFixed(digits), exponent: e };
}

const SUPER: Record<string, string> = {
  '-': '⁻',
  '0': '⁰',
  '1': '¹',
  '2': '²',
  '3': '³',
  '4': '⁴',
  '5': '⁵',
  '6': '⁶',
  '7': '⁷',
  '8': '⁸',
  '9': '⁹',
};

export function superscript(n: number): string {
  return String(n)
    .split('')
    .map((c) => SUPER[c] ?? c)
    .join('');
}

/** Full scientific form, e.g. 1.284 × 10¹⁴. */
export function sciText(x: number, digits = 3): string {
  if (!Number.isFinite(x)) return '—';
  if (x === 0) return (0).toFixed(digits);
  const { mantissa, exponent } = sci(x, digits);
  if (exponent >= -2 && exponent <= 3) return x.toFixed(Math.max(0, digits - exponent));
  return `${mantissa} × 10${superscript(exponent)}`;
}

/** Integer with thin-space grouping, for values small enough to read directly. */
export function grouped(x: number): string {
  return Math.floor(x)
    .toString()
    .replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
}

export function temperature(x: number): string {
  if (x >= 1e5 || (x > 0 && x < 0.01)) return sciText(x, 2);
  return x >= 100 ? x.toFixed(0) : x.toFixed(2);
}

export function bits(x: number): string {
  return x >= 1e5 ? sciText(x, 2) : grouped(x);
}

export function pct(x: number, digits = 1): string {
  return `${(x * 100).toFixed(digits)}%`;
}

const YEAR = 365.25 * 24 * 3600;

/**
 * A span of real time. Black hole lifetimes go as M³, so these run to 1e14
 * seconds and beyond — past a century there is no point counting days, and past
 * the age of the universe there is no point counting at all.
 */
export function duration(sec: number): string {
  if (!Number.isFinite(sec)) return 'eternal';
  if (sec < 0) return '—';
  if (sec < 60) return `${sec.toFixed(0)}s`;
  if (sec < 3600) return `${Math.floor(sec / 60)}m ${Math.floor(sec % 60)}s`;
  if (sec < 86400) return `${Math.floor(sec / 3600)}h ${Math.floor((sec % 3600) / 60)}m`;
  if (sec < 100 * YEAR) {
    const d = Math.floor(sec / 86400);
    return d < 365 ? `${d}d` : `${(sec / YEAR).toFixed(1)} yr`;
  }
  if (sec > 4e17) return 'effectively eternal';
  return `${sciText(sec / YEAR, 2)} yr`;
}

export function signed(x: number, digits = 2): string {
  const s = sciText(Math.abs(x), digits);
  return `${x < 0 ? '−' : '+'}${s}`;
}
