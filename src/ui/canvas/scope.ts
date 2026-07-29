import type { Ring } from '../../sim/game.ts';
import { frame, type Surface } from './surface.ts';

/**
 * The oscilloscope. Design doc §7: an O-scope trace for the Information
 * sawtooth — burst, saturate, purge, recover, on a different clock to
 * everything else.
 *
 * Two traces share the graticule: the sorted-state buffer in green, and W_net
 * in amber against a zero line, because the moment W_net crosses that line is
 * the moment the run started going wrong and it should be visible at a glance.
 */
export class Scope {
  constructor(private readonly surface: Surface) {}

  draw(info: Ring, work: Ring, infoCap: number): void {
    const s = this.surface;
    s.sync();
    const ctx = frame(s);
    const { w, h } = s;
    if (w < 20 || h < 20) return;

    ctx.fillStyle = '#0a0c0b';
    ctx.fillRect(0, 0, w, h);

    // Graticule.
    ctx.strokeStyle = '#ffffff0e';
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let i = 1; i < 8; i++) {
      const x = (w * i) / 8;
      ctx.moveTo(x, 0);
      ctx.lineTo(x, h);
    }
    for (let i = 1; i < 4; i++) {
      const y = (h * i) / 4;
      ctx.moveTo(0, y);
      ctx.lineTo(w, y);
    }
    ctx.stroke();

    const pad = 3;
    const plotH = h - pad * 2;

    // W_net trace, symmetric about a zero line at mid-height.
    const wMax = Math.max(Math.abs(work.max()), 1);
    let wMin = 0;
    work.forEach((v) => {
      if (v < wMin) wMin = v;
    });
    const wScale = Math.max(wMax, Math.abs(wMin), 1);
    const zeroY = pad + plotH / 2;

    ctx.save();
    ctx.setLineDash([2, 3]);
    ctx.strokeStyle = '#ffffff20';
    ctx.beginPath();
    ctx.moveTo(0, zeroY);
    ctx.lineTo(w, zeroY);
    ctx.stroke();
    ctx.restore();

    ctx.beginPath();
    work.forEach((v, i, n) => {
      const x = n > 1 ? (w * i) / (n - 1) : 0;
      const y = zeroY - (v / wScale) * (plotH / 2) * 0.92;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    });
    ctx.strokeStyle = '#ffb45495';
    ctx.lineWidth = 1;
    ctx.stroke();

    // Information trace, full height, with a phosphor glow.
    const cap = Math.max(infoCap, info.max(), 1);
    ctx.beginPath();
    info.forEach((v, i, n) => {
      const x = n > 1 ? (w * i) / (n - 1) : 0;
      const y = pad + plotH * (1 - v / cap);
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    });
    ctx.save();
    ctx.shadowColor = '#5fe08a';
    ctx.shadowBlur = 5;
    ctx.strokeStyle = '#5fe08a';
    ctx.lineWidth = 1.4;
    ctx.stroke();
    ctx.restore();

    // Saturation line: where the sorter stalls.
    if (infoCap > 0 && infoCap <= cap) {
      const y = pad + plotH * (1 - infoCap / cap);
      ctx.save();
      ctx.setLineDash([4, 4]);
      ctx.strokeStyle = '#5fe08a40';
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(w, y);
      ctx.stroke();
      ctx.restore();
    }

    ctx.font = "8px 'DM Mono', monospace";
    ctx.fillStyle = '#5fe08aa0';
    ctx.textAlign = 'left';
    ctx.fillText('I / bits', 4, 10);
    ctx.fillStyle = '#ffb454a0';
    ctx.textAlign = 'right';
    ctx.fillText('W_net', w - 4, 10);
  }
}
