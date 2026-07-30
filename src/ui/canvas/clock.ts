import { EPOCHS } from '../../sim/epochs.ts';
import type { EpochId } from '../../sim/types.ts';
import { sci, superscript } from '../format.ts';
import { alpha, colours } from '../theme.ts';
import { frame, labelFont, monoFont, type Surface } from './surface.ts';

/**
 * Cosmic time to display.
 *
 * The spec's tick scale and its epoch spans cannot both be taken literally: at
 * 1e30 years per tick you would need 1e70 ticks to cross Epoch 3, so the clock
 * would sit frozen at 10⁴⁰ for the entire era. But §8 makes the clock the hero
 * element and says watching it cross 10⁴⁰ *is* the game, so a frozen clock is
 * not an option either.
 *
 * So it advances two ways at once: additively by the epoch's tick scale, which
 * is what makes the low digits tick over in the Stellar and Degenerate eras, and
 * by sweeping logarithmically from the epoch's start year to its end year as you
 * approach the next gate, which is what carries it across the decades in the
 * later ones. Whichever is further along wins, so it never runs backwards.
 */
export function displayYears(epoch: EpochId, clock: number, gateProgress: number): number {
  const e = EPOCHS[epoch];
  const endYear = Number.isFinite(e.endYear) ? e.endYear : 1e120;
  const logStart = Math.log10(e.startYear);
  const logEnd = Math.log10(endYear);
  const swept = logStart + (logEnd - logStart) * Math.min(1, Math.max(0, gateProgress));
  const additive = Math.log10(Math.max(1, clock));
  return Math.pow(10, Math.max(additive, swept));
}

/**
 * The clock. Top centre, always, larger than any other number on screen (§8).
 * Mantissa and exponent are drawn separately on a fixed pitch so nothing
 * reflows when a decade rolls over — the digits tick in place.
 */
export class Clock {
  constructor(private readonly s: Surface) {}

  draw(epoch: EpochId, years: number): void {
    const ctx = frame(this.s);
    const { w, h } = this.s;
    const c = colours(epoch);
    const { mantissa, exponent } = sci(years, 4);

    const big = Math.min(h * 0.52, w * 0.16);
    ctx.textBaseline = 'alphabetic';

    // "YEARS SINCE" caption.
    ctx.font = labelFont(8.5, 600);
    ctx.fillStyle = c.inkFaint;
    ctx.textAlign = 'center';
    ctx.letterSpacing = '0.28em';
    ctx.fillText('COSMIC TIME', w / 2, 12);
    ctx.letterSpacing = '0em';

    // Mantissa, then exponent, laid out from a measured total so it stays centred.
    ctx.font = monoFont(big, 500);
    const mw = ctx.measureText(mantissa).width;
    const expText = `×10${superscript(exponent)}`;
    ctx.font = monoFont(big * 0.44, 500);
    const ew = ctx.measureText(expText).width;
    const gap = big * 0.16;
    const total = mw + gap + ew;
    const x0 = (w - total) / 2;
    const baseline = 12 + big * 0.92;

    ctx.textAlign = 'left';
    ctx.font = monoFont(big, 500);
    ctx.fillStyle = c.ink;
    ctx.fillText(mantissa, x0, baseline);

    ctx.font = monoFont(big * 0.44, 500);
    ctx.fillStyle = c.accent;
    ctx.fillText(expText, x0 + mw + gap, baseline);

    ctx.font = labelFont(9, 600);
    ctx.fillStyle = c.inkFaint;
    ctx.textAlign = 'center';
    ctx.letterSpacing = '0.2em';
    ctx.fillText('YEARS', w / 2, h - 4);
    ctx.letterSpacing = '0em';

    // A hairline under it, because this is an instrument.
    ctx.strokeStyle = alpha(c.rule, 1);
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(w * 0.1, h - 16);
    ctx.lineTo(w * 0.9, h - 16);
    ctx.stroke();
  }
}
