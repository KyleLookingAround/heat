import { K_B, LN2 } from '../../sim/constants.ts';
import type { Ring } from '../../sim/game.ts';
import { capacity } from '../../sim/holes.ts';
import type { BlackHole, EpochId } from '../../sim/types.ts';
import { sciText, superscript, temperature } from '../format.ts';
import { alpha, colours } from '../theme.ts';
import { frame, labelFont, monoFont, type Surface } from './surface.ts';

/**
 * THE GRADIENT — the hero instrument.
 *
 * One vertical log-temperature scale with the hot reservoir marked above, the
 * cold one below, and the band between them filled. That band *is* the game:
 * everything you can ever do comes out of its height, and it closes for the
 * whole run. The portion of the cold side that is your own accumulated exhaust
 * is drawn as a separate hatched band eating upward into the gradient, so §2.2's
 * punishment is visible rather than merely tabulated.
 *
 * Log scale because the game spans 1 to 4e4 kelvin and a linear axis would show
 * nothing for the last three epochs.
 */
/** [low, high] powers of ten the column spans, per epoch. */
const DECADE_WINDOW: Record<EpochId, [number, number]> = {
  1: [1.5, 4.4],
  2: [0.4, 3.2],
  3: [-0.4, 1.4],
  4: [-0.6, 0.6],
};

export class GradientColumn {
  private easedTh = 1e4;
  private easedTc = 1e2;

  constructor(private readonly s: Surface) {}

  draw(epoch: EpochId, Th: number, Tc: number, TcEff: number): void {
    const ctx = frame(this.s);
    const { w, h } = this.s;
    const c = colours(epoch);

    // Ease so the column glides instead of snapping between frames.
    this.easedTh += (Th - this.easedTh) * 0.14;
    this.easedTc += (TcEff - this.easedTc) * 0.14;

    const padT = 20;
    const padB = 26;
    const axisX = 46;
    const colL = axisX + 10;
    const colR = w - 14;
    const plotH = h - padT - padB;

    // Decade window per epoch. Fixed within an epoch so the band's height is
    // directly comparable as it closes, but retargeted between them, because a
    // window that fits the Stellar era's 10⁴ shows nothing at all by the Dark.
    const [lo, hi] = DECADE_WINDOW[epoch];
    const Y = (t: number) => {
      const l = Math.log10(Math.max(1e-6, t));
      return padT + plotH * (1 - (l - lo) / (hi - lo));
    };

    // Decade rules.
    ctx.strokeStyle = alpha(c.rule, 0.9);
    ctx.lineWidth = 1;
    ctx.font = monoFont(9);
    ctx.fillStyle = c.inkFaint;
    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';
    for (let d = lo; d <= hi; d++) {
      const y = Y(Math.pow(10, d));
      ctx.beginPath();
      ctx.moveTo(axisX, y);
      ctx.lineTo(colR, y);
      ctx.stroke();
      ctx.fillText(`10${superscript(d)}`, axisX - 6, y);
    }

    const yh = Y(this.easedTh);
    const yc = Y(this.easedTc);
    const ycClean = Y(Tc);

    // The gradient itself.
    if (yc > yh) {
      const grad = ctx.createLinearGradient(0, yh, 0, yc);
      grad.addColorStop(0, alpha(c.accent, 0.42));
      grad.addColorStop(1, alpha(c.accent, 0.06));
      ctx.fillStyle = grad;
      ctx.fillRect(colL, yh, colR - colL, yc - yh);

      // Pollution: the part of the cold side that is your own exhaust, hatched
      // so it reads as encroachment rather than as more gradient.
      if (ycClean > yc + 0.5) {
        ctx.save();
        ctx.beginPath();
        ctx.rect(colL, yc, colR - colL, ycClean - yc);
        ctx.clip();
        ctx.strokeStyle = alpha(c.warn, 0.5);
        ctx.lineWidth = 1;
        const step = 6;
        ctx.beginPath();
        for (let x = colL - plotH; x < colR + plotH; x += step) {
          ctx.moveTo(x, ycClean);
          ctx.lineTo(x + (ycClean - yc), yc);
        }
        ctx.stroke();
        ctx.restore();
      }
    } else {
      ctx.fillStyle = c.inkFaint;
      ctx.font = labelFont(11);
      ctx.textAlign = 'center';
      ctx.fillText('NO GRADIENT', (colL + colR) / 2, padT + plotH / 2);
    }

    // Reservoir marks.
    const mark = (y: number, label: string, value: string, col: string, above: boolean) => {
      ctx.strokeStyle = col;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(colL, y);
      ctx.lineTo(colR, y);
      ctx.stroke();
      ctx.fillStyle = col;
      ctx.textAlign = 'left';
      ctx.textBaseline = above ? 'bottom' : 'top';
      ctx.font = monoFont(12, 500);
      ctx.fillText(value, colL + 4, y + (above ? -4 : 5));
      ctx.font = labelFont(9, 600);
      ctx.textAlign = 'right';
      ctx.fillText(label, colR - 2, y + (above ? -5 : 6));
    };
    mark(yh, 'Th', temperature(Th), c.ink, true);
    mark(yc, 'Tc', temperature(TcEff), c.accent, false);

    // The number the whole game is about.
    ctx.textAlign = 'center';
    ctx.textBaseline = 'alphabetic';
    ctx.font = labelFont(9, 600);
    ctx.fillStyle = c.inkFaint;
    ctx.textAlign = 'left';
    ctx.fillText('GRADIENT  Th − Tc', colL, h - 8);
    ctx.font = monoFont(13, 500);
    ctx.fillStyle = Th - TcEff > 0 ? c.ink : c.warn;
    ctx.textAlign = 'right';
    ctx.fillText(sciText(Math.max(0, Th - TcEff), 2), colR, h - 8);
  }
}

/**
 * A moving-coil gauge with real damping. §8: the only animation is the needle
 * and the digits, so the needle has to be worth watching — it is a second-order
 * system with momentum, not a lerp.
 */
export class Gauge {
  private pos = 0;
  private vel = 0;

  constructor(
    private readonly s: Surface,
    private readonly label: string,
    private readonly opts: { min?: number; max?: number; redBelow?: number } = {},
  ) {}

  draw(epoch: EpochId, value: number, text: string, dt: number): void {
    const ctx = frame(this.s);
    const { w, h } = this.s;
    const c = colours(epoch);
    const min = this.opts.min ?? 0;
    const max = this.opts.max ?? 1;
    const target = Math.min(1, Math.max(0, (value - min) / (max - min)));

    // Sub-stepped spring so a long frame cannot make it explode.
    let left = Math.min(dt, 0.25);
    while (left > 0) {
      const hStep = Math.min(left, 1 / 240);
      this.vel += (95 * (target - this.pos) - 14 * this.vel) * hStep;
      this.pos += this.vel * hStep;
      left -= hStep;
    }
    this.pos = Math.min(1.05, Math.max(-0.05, this.pos));

    const cx = w / 2;
    const cy = h * 0.86;
    const r = Math.min(w * 0.44, h * 0.78);
    const sweep = Math.PI * 0.86;
    const start = Math.PI + (Math.PI - sweep) / 2;
    const ang = (f: number) => start + sweep * f;

    // Scale arc, with a red band if one was asked for.
    ctx.lineWidth = 2;
    ctx.strokeStyle = alpha(c.rule, 1);
    ctx.beginPath();
    ctx.arc(cx, cy, r, ang(0), ang(1));
    ctx.stroke();
    // The red band sits at the *low* end: for an efficiency, falling is the
    // bad news, and this needle only ever falls.
    if (this.opts.redBelow !== undefined && this.opts.redBelow > 0) {
      ctx.strokeStyle = alpha(c.warn, 0.75);
      ctx.beginPath();
      ctx.arc(cx, cy, r, ang(0), ang(this.opts.redBelow));
      ctx.stroke();
    }

    // Ticks.
    for (let i = 0; i <= 10; i++) {
      const a = ang(i / 10);
      const major = i % 5 === 0;
      const r0 = r - (major ? 9 : 5);
      ctx.strokeStyle = major ? c.inkDim : c.inkFaint;
      ctx.lineWidth = major ? 1.5 : 1;
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(a) * r0, cy + Math.sin(a) * r0);
      ctx.lineTo(cx + Math.cos(a) * r, cy + Math.sin(a) * r);
      ctx.stroke();
    }

    // Needle.
    const a = ang(this.pos);
    ctx.strokeStyle = c.ink;
    ctx.lineWidth = 2;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(cx - Math.cos(a) * r * 0.12, cy - Math.sin(a) * r * 0.12);
    ctx.lineTo(cx + Math.cos(a) * r * 0.9, cy + Math.sin(a) * r * 0.9);
    ctx.stroke();
    ctx.fillStyle = c.ink;
    ctx.beginPath();
    ctx.arc(cx, cy, 3, 0, Math.PI * 2);
    ctx.fill();

    ctx.textAlign = 'center';
    ctx.font = labelFont(9, 600);
    ctx.fillStyle = c.inkFaint;
    ctx.fillText(this.label, cx, 12);
    ctx.font = monoFont(15, 500);
    ctx.fillStyle = c.ink;
    ctx.fillText(text, cx, cy - r * 0.3);
  }
}

/**
 * The Landauer plot. §3.1 asks for this by name: erasure cost against λ, with a
 * horizontal red line at the bound, and an upgrade curve that approaches it and
 * stops. It is the best teaching moment in the game, so it gets its own panel.
 */
export class LandauerPlot {
  constructor(private readonly s: Surface) {}

  draw(epoch: EpochId, lambda: number, Tc: number, bufferBits: number): void {
    const ctx = frame(this.s);
    const { w, h } = this.s;
    const c = colours(epoch);
    const padL = 8;
    const padR = 8;
    const padT = 16;
    const padB = 20;
    const plotW = w - padL - padR;
    const plotH = h - padT - padB;

    // Cost per bit is k·Tc·ln2·(1+λ). The x-axis is λ from 3 down to 0, which is
    // the order the upgrades walk it in.
    const floor = K_B * Tc * LN2;
    const maxCost = floor * 4;
    const X = (l: number) => padL + plotW * (1 - l / 3);
    const Y = (cost: number) => padT + plotH * (1 - Math.min(1, cost / maxCost));

    // The bound. Everything above it is overhead you can remove; the line
    // itself is not removable.
    const yFloor = Y(floor);
    ctx.strokeStyle = c.warn;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(padL, yFloor);
    ctx.lineTo(padL + plotW, yFloor);
    ctx.stroke();

    ctx.fillStyle = alpha(c.warn, 0.1);
    ctx.fillRect(padL, yFloor, plotW, padT + plotH - yFloor);

    // The cost curve.
    ctx.strokeStyle = c.accent;
    ctx.lineWidth = 2;
    ctx.beginPath();
    for (let i = 0; i <= 60; i++) {
      const l = 3 * (1 - i / 60);
      const x = X(l);
      const y = Y(floor * (1 + l));
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.stroke();

    // Where you are.
    const px = X(Math.min(3, lambda));
    const py = Y(floor * (1 + Math.min(3, lambda)));
    ctx.fillStyle = c.ink;
    ctx.beginPath();
    ctx.arc(px, py, 4, 0, Math.PI * 2);
    ctx.fill();

    ctx.font = labelFont(9, 600);
    ctx.fillStyle = c.warn;
    ctx.textAlign = 'left';
    ctx.fillText('LANDAUER LIMIT  k·Tc·ln2', padL + 2, yFloor - 5);
    ctx.fillStyle = c.inkFaint;
    ctx.textAlign = 'left';
    ctx.fillText('λ = 3', padL, h - 6);
    ctx.textAlign = 'right';
    ctx.fillText('λ = 0', padL + plotW, h - 6);
    ctx.textAlign = 'center';
    ctx.font = monoFont(10);
    ctx.fillStyle = c.ink;
    ctx.fillText(
      `wipe of ${sciText(bufferBits, 2)} bits costs ${sciText(bufferBits * floor * (1 + lambda), 2)}`,
      w / 2,
      10,
    );
  }
}

/** The horizon: a disc whose radius tracks mass, with a fill ring for how full it is. */
export class Horizon {
  private eased = 0;

  constructor(private readonly s: Surface) {}

  draw(epoch: EpochId, hole: BlackHole, matter: number): void {
    const ctx = frame(this.s);
    const { w, h } = this.s;
    const c = colours(epoch);
    const cx = w / 2;
    const cy = h / 2;
    const rMax = Math.min(w, h) * 0.36;

    // Radius on a log scale — mass spans 30 orders of magnitude.
    const target = hole.M > 0 ? Math.min(1, Math.max(0.06, Math.log10(hole.M + 1) / 30)) : 0;
    this.eased += (target - this.eased) * 0.1;
    const r = rMax * this.eased;

    // Matter still outside, as a dashed ring waiting to fall in.
    if (matter > 0) {
      ctx.setLineDash([3, 5]);
      ctx.strokeStyle = alpha(c.inkFaint, 1);
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.arc(cx, cy, rMax * 0.98, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
    }

    if (hole.M <= 0) {
      ctx.fillStyle = c.inkFaint;
      ctx.font = labelFont(11);
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('no horizon', cx, cy);
      return;
    }

    // The hole. Genuinely black in every palette — it is the one thing that is.
    ctx.fillStyle = '#000';
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = c.accent;
    ctx.lineWidth = 1.5;
    ctx.stroke();

    // How much of its capacity is spoken for.
    const cap = capacity(hole);
    const full = cap > 0 ? Math.min(1, hole.stored / cap) : 0;
    if (full > 0) {
      ctx.strokeStyle = c.accent;
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.arc(cx, cy, r + 6, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * full);
      ctx.stroke();
    }

    ctx.textAlign = 'center';
    ctx.textBaseline = 'alphabetic';
    ctx.font = labelFont(9, 600);
    ctx.fillStyle = c.inkFaint;
    ctx.fillText('HORIZON', cx, 11);
    ctx.font = monoFont(10);
    ctx.fillStyle = c.inkDim;
    ctx.fillText(`${(full * 100).toFixed(0)}% full`, cx, h - 4);
  }
}

/**
 * The two-number chart. §0: entropy rises forever and available work falls
 * forever, both satisfying, only one progress. Drawing them on one pair of axes
 * is the clearest statement of that the interface can make.
 */
export class TwoNumbers {
  constructor(private readonly s: Surface) {}

  draw(epoch: EpochId, sHist: Ring, wHist: Ring): void {
    const ctx = frame(this.s);
    const { w, h } = this.s;
    const c = colours(epoch);
    const pad = 6;
    const plotH = h - pad * 2 - 10;

    const line = (ring: Ring, col: string, logScale: boolean, dashed: boolean) => {
      if (ring.length < 2) return;
      let lo = Infinity;
      let hi = -Infinity;
      ring.forEach((v) => {
        const x = logScale ? Math.log10(Math.max(1e-6, v)) : v;
        if (x < lo) lo = x;
        if (x > hi) hi = x;
      });
      if (!(hi > lo)) hi = lo + 1;
      ctx.beginPath();
      ring.forEach((v, i, n) => {
        const x = pad + ((w - pad * 2) * i) / (n - 1);
        const t = ((logScale ? Math.log10(Math.max(1e-6, v)) : v) - lo) / (hi - lo);
        const y = pad + 10 + plotH * (1 - t);
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      });
      ctx.strokeStyle = col;
      ctx.lineWidth = 1.75;
      ctx.setLineDash(dashed ? [4, 3] : []);
      ctx.stroke();
      ctx.setLineDash([]);
    };

    line(sHist, c.accent, true, false);
    line(wHist, c.inkDim, true, true);

    ctx.font = labelFont(9, 600);
    ctx.textAlign = 'left';
    ctx.fillStyle = c.accent;
    ctx.fillText('ENTROPY  ↑', pad, 9);
    ctx.textAlign = 'right';
    ctx.fillStyle = c.inkDim;
    ctx.fillText('WORK  ↓', w - pad, 9);
  }
}

/** The demon's buffer, as a bar that fills and then empties while it stalls. */
export function drawBuffer(
  s: Surface,
  epoch: EpochId,
  bits: number,
  cap: number,
  erasing: boolean,
): void {
  const ctx = frame(s);
  const { w, h } = s;
  const c = colours(epoch);
  const barH = 14;
  const y = (h - barH) / 2 + 4;
  const f = cap > 0 ? Math.min(1, bits / cap) : 0;

  ctx.strokeStyle = c.rule;
  ctx.lineWidth = 1;
  ctx.strokeRect(0.5, y + 0.5, w - 1, barH - 1);
  ctx.fillStyle = erasing ? alpha(c.warn, 0.8) : alpha(c.accent, 0.8);
  ctx.fillRect(1, y + 1, (w - 2) * f, barH - 2);

  // Tick marks at quarters so the fill is readable at a glance.
  ctx.strokeStyle = alpha(c.bg, 0.7);
  for (let i = 1; i < 4; i++) {
    const x = (w * i) / 4;
    ctx.beginPath();
    ctx.moveTo(x, y + 1);
    ctx.lineTo(x, y + barH - 1);
    ctx.stroke();
  }

  ctx.font = labelFont(9, 600);
  ctx.textAlign = 'left';
  ctx.fillStyle = c.inkFaint;
  ctx.fillText(erasing ? 'ERASING — RESTORING NOTHING' : 'BUFFER', 0, 9);
  ctx.textAlign = 'right';
  ctx.fillStyle = c.inkDim;
  ctx.font = monoFont(9);
  ctx.fillText(`${(f * 100).toFixed(0)}%`, w, 9);
}
