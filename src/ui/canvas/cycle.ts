import type { Params } from '../../sim/params.ts';
import type { TickReport } from '../../sim/types.ts';
import { frame, type Surface } from './surface.ts';

/**
 * The live T–s diagram. Design doc §7: "Centre: the T–s or P–V diagram, live.
 * Watch the cycle deform as things go wrong."
 *
 * The cycle is drawn from the actual heat flows, so its shape *is* the tick:
 *
 *   heat in at Th      Δs_hot  = Q_extracted / Th
 *   heat out at Tc     Δs_cold = Q_waste / Tc
 *
 * A reversible cycle has Δs_cold = Δs_hot and closes as a clean rectangle
 * whose area is the work. Every real cycle has Δs_cold > Δs_hot, so the
 * expansion leg leans right by exactly the entropy generated — the lean is
 * the irreversibility, drawn to scale, and the red wedge it opens up is the
 * work you did not get.
 *
 * When the Demon is spending, Δs_cold < Δs_hot and the leg leans the *other*
 * way: the cycle visibly does something it should not be able to, and the
 * panel says what is paying for it.
 */
export class CycleDiagram {
  private easedTh = 300;
  private easedTc = 290;
  private easedSpan = 1;

  constructor(private readonly surface: Surface) {}

  draw(report: TickReport | null, p: Params, Th: number, Tc: number): void {
    const s = this.surface;
    s.sync();
    const ctx = frame(s);
    const { w, h } = s;
    const padL = 46;
    const padR = 16;
    const padT = 16;
    const padB = 30;
    const plotW = w - padL - padR;
    const plotH = h - padT - padB;
    if (plotW <= 10 || plotH <= 10) return;

    const dsHot = report && Th > 0 ? (report.qExtracted * report.dt) / Th : 0;
    const dsCold = report && Tc > 0 ? (report.qWaste * report.dt) / Tc : 0;
    const gen = dsCold - dsHot;

    // Ease the axes so the diagram breathes instead of snapping.
    const tTop = Math.max(Th * 1.12, p.tSink + 40);
    const tBot = Math.min(Tc * 0.88, p.tSink * 0.9);
    this.easedTh += (tTop - this.easedTh) * 0.08;
    this.easedTc += (tBot - this.easedTc) * 0.08;
    const spanTarget = Math.max(dsHot, dsCold, 1e-9) * 1.55;
    this.easedSpan += (spanTarget - this.easedSpan) * 0.08;

    const tHi = Math.max(this.easedTh, this.easedTc + 10);
    const tLo = this.easedTc;
    const sSpan = Math.max(this.easedSpan, 1e-9);

    const X = (sv: number) => padL + (sv / sSpan) * plotW;
    const Y = (t: number) => padT + plotH * (1 - (t - tLo) / (tHi - tLo));

    // Grid.
    ctx.strokeStyle = '#ffffff0d';
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let i = 0; i <= 5; i++) {
      const yy = padT + (plotH * i) / 5;
      ctx.moveTo(padL, yy);
      ctx.lineTo(padL + plotW, yy);
    }
    for (let i = 0; i <= 6; i++) {
      const xx = padL + (plotW * i) / 6;
      ctx.moveTo(xx, padT);
      ctx.lineTo(xx, padT + plotH);
    }
    ctx.stroke();

    // Temperature axis labels.
    ctx.fillStyle = '#5a5e60';
    ctx.font = "9px 'DM Mono', monospace";
    ctx.textAlign = 'right';
    for (let i = 0; i <= 5; i++) {
      const t = tLo + ((tHi - tLo) * (5 - i)) / 5;
      ctx.fillText(t.toFixed(0), padL - 6, padT + (plotH * i) / 5 + 3);
    }
    ctx.textAlign = 'left';
    ctx.fillStyle = '#4a4e50';
    ctx.fillText('T / K', 6, padT - 5);
    ctx.textAlign = 'right';
    ctx.fillText('s / J·K⁻¹', w - padR, h - 8);

    // Sink line: the floor you are radiating into.
    const ySink = Y(p.tSink);
    if (ySink > padT && ySink < padT + plotH) {
      ctx.save();
      ctx.setLineDash([3, 4]);
      ctx.strokeStyle = '#46c6d670';
      ctx.beginPath();
      ctx.moveTo(padL, ySink);
      ctx.lineTo(padL + plotW, ySink);
      ctx.stroke();
      ctx.restore();
      ctx.fillStyle = '#46c6d6a0';
      ctx.textAlign = 'right';
      ctx.font = "9px 'DM Mono', monospace";
      ctx.fillText(`T_sink ${p.tSink.toFixed(1)} K`, padL + plotW - 4, ySink - 4);
    }

    // Latent band: the strip worth living in.
    if (p.fluid.Tboil !== null) {
      const bw = p.fluid.bandWidth * (1 + p.bandBonus);
      const yA = Y(p.fluid.Tboil + bw);
      const yB = Y(p.fluid.Tboil - bw);
      if (yB > padT && yA < padT + plotH) {
        const top = Math.max(padT, yA);
        const bot = Math.min(padT + plotH, yB);
        ctx.fillStyle = '#4fd07a14';
        ctx.fillRect(padL, top, plotW, Math.max(1, bot - top));
        ctx.strokeStyle = '#4fd07a38';
        ctx.setLineDash([2, 3]);
        ctx.beginPath();
        ctx.moveTo(padL, Y(p.fluid.Tboil));
        ctx.lineTo(padL + plotW, Y(p.fluid.Tboil));
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.fillStyle = '#4fd07a90';
        ctx.textAlign = 'right';
        ctx.font = "9px 'DM Mono', monospace";
        ctx.fillText('LATENT', padL + plotW - 4, Y(p.fluid.Tboil) - 4);
      }
    }

    if (!report || dsHot <= 0 || Th <= Tc) {
      ctx.fillStyle = '#4a4e50';
      ctx.font = "10px 'DM Mono', monospace";
      ctx.textAlign = 'center';
      ctx.fillText('NO CYCLE — no gradient to run on', padL + plotW / 2, padT + plotH / 2);
      return;
    }

    const yTh = Y(Th);
    const yTc = Y(Tc);
    const x0 = X(0);
    const xHot = X(dsHot);
    const xCold = X(dsCold);

    // The ideal rectangle: what this cycle would be if it were reversible.
    ctx.save();
    ctx.setLineDash([2, 3]);
    ctx.strokeStyle = '#ffffff2e';
    ctx.lineWidth = 1;
    ctx.strokeRect(x0, yTh, xHot - x0, yTc - yTh);
    ctx.restore();

    // The lost-work wedge between ideal and actual, or the borrowed one.
    const borrowing = gen < -1e-15;
    if (Math.abs(gen) > 1e-15) {
      ctx.beginPath();
      ctx.moveTo(xHot, yTh);
      ctx.lineTo(xCold, yTc);
      ctx.lineTo(xHot, yTc);
      ctx.closePath();
      ctx.fillStyle = borrowing ? '#46c6d63a' : '#ff44362e';
      ctx.fill();
    }

    // The cycle itself.
    ctx.beginPath();
    ctx.moveTo(x0, yTh);
    ctx.lineTo(xHot, yTh);
    ctx.lineTo(xCold, yTc);
    ctx.lineTo(x0, yTc);
    ctx.closePath();
    ctx.fillStyle = '#ffb4541c';
    ctx.fill();
    ctx.strokeStyle = '#ffb454';
    ctx.lineWidth = 1.6;
    ctx.stroke();

    // Corner marks.
    for (const [px, py] of [
      [x0, yTh],
      [xHot, yTh],
      [xCold, yTc],
      [x0, yTc],
    ]) {
      ctx.beginPath();
      ctx.arc(px, py, 2.4, 0, Math.PI * 2);
      ctx.fillStyle = '#ffd9a0';
      ctx.fill();
    }

    // Isotherm labels.
    ctx.font = "9px 'DM Mono', monospace";
    ctx.textAlign = 'left';
    ctx.fillStyle = '#ffb454c0';
    ctx.fillText(`Th ${Th.toFixed(0)} K`, x0 + 3, yTh - 5);
    // Below the cold isotherm normally, above it when there is no room.
    ctx.fillText(`Tc ${Tc.toFixed(0)} K`, x0 + 3, yTc + plotH + padT - yTc > 16 ? yTc + 12 : yTc - 5);

    // What the lean means, in words, because the shape alone is not obvious.
    ctx.textAlign = 'center';
    const cx = padL + plotW / 2;
    if (borrowing) {
      ctx.fillStyle = '#46c6d6';
      ctx.fillText('SUPER-CARNOT — paid for in bits', cx, padT + plotH + 20);
    } else {
      ctx.fillStyle = '#ff6a5e';
      const frac = dsHot > 0 ? gen / dsHot : 0;
      ctx.fillText(`lost work ${(frac * 100).toFixed(1)}% of Q_in/Th`, cx, padT + plotH + 20);
    }
  }
}
