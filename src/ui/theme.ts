import { EPOCHS } from '../sim/epochs.ts';
import type { Palette } from '../sim/epochs.ts';
import type { EpochId } from '../sim/types.ts';

/**
 * Applies an epoch's palette to CSS custom properties. §8: paper-white ground
 * in Epoch 1 giving way to black, desaturating as it goes.
 *
 * The transition is deliberately slow — a couple of seconds — because an epoch
 * change is supposed to feel like the lights going down, not like a theme
 * toggle.
 */
let applied: EpochId | null = null;

export function applyPalette(epoch: EpochId, immediate = false): void {
  if (applied === epoch) return;
  applied = epoch;
  const p = EPOCHS[epoch].palette;
  const root = document.documentElement;
  root.style.setProperty('--transition', immediate ? '0ms' : '2200ms');
  for (const [k, v] of Object.entries(p) as Array<[string, string]>) {
    root.style.setProperty(`--${cssName(k)}`, v);
  }
  root.dataset.epoch = String(epoch);
  // The browser chrome tracks the palette too, so the phone's status bar goes
  // out with the universe rather than staying cream against a black page.
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute('content', p.bg);
}

function cssName(k: string): string {
  return k.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`);
}

export function paletteOf(epoch: EpochId): Palette {
  return EPOCHS[epoch].palette;
}

/** Read a resolved custom property, for canvas drawing. */
export function cssVar(name: string, fallback: string): string {
  const v = getComputedStyle(document.documentElement).getPropertyValue(`--${name}`).trim();
  return v || fallback;
}

/**
 * Canvas colours, cached per epoch. Reading computed style every frame on a
 * phone is a measurable cost and the values only change when the epoch does.
 */
export interface CanvasColours {
  ink: string;
  inkDim: string;
  inkFaint: string;
  accent: string;
  rule: string;
  warn: string;
  panel: string;
  bg: string;
}

let cache: { epoch: EpochId; colours: CanvasColours } | null = null;

export function colours(epoch: EpochId): CanvasColours {
  if (cache && cache.epoch === epoch) return cache.colours;
  const p = EPOCHS[epoch].palette;
  const c: CanvasColours = {
    ink: p.ink,
    inkDim: p.inkDim,
    inkFaint: p.inkFaint,
    accent: p.accent,
    rule: p.rule,
    warn: p.warn,
    panel: p.panel,
    bg: p.bg,
  };
  cache = { epoch, colours: c };
  return c;
}

/** Mix two hex colours. Used for gauge bands and fills. */
export function mix(a: string, b: string, t: number): string {
  const pa = hex(a);
  const pb = hex(b);
  const r = Math.round(pa[0] + (pb[0] - pa[0]) * t);
  const g = Math.round(pa[1] + (pb[1] - pa[1]) * t);
  const bl = Math.round(pa[2] + (pb[2] - pa[2]) * t);
  return `rgb(${r},${g},${bl})`;
}

export function alpha(c: string, a: number): string {
  const p = hex(c);
  return `rgba(${p[0]},${p[1]},${p[2]},${a})`;
}

function hex(c: string): [number, number, number] {
  const s = c.replace('#', '');
  const n =
    s.length === 3
      ? s
          .split('')
          .map((x) => x + x)
          .join('')
      : s;
  return [
    parseInt(n.slice(0, 2), 16) || 0,
    parseInt(n.slice(2, 4), 16) || 0,
    parseInt(n.slice(4, 6), 16) || 0,
  ];
}
