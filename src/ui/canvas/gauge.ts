import { drawSeven } from './seven.ts';

/**
 * A moving-coil gauge with real damping.
 *
 * The needle is a second-order system, not a lerp: it has momentum, it
 * overshoots a sudden step and settles. That is the whole reason to draw a
 * needle instead of printing the number — a value that is *moving* reads
 * differently from a value that has moved, and in this game the difference
 * between drifting and diverging is the thing you need to notice early.
 */
export interface GaugeSpec {
  label: string;
  unit: string;
  min: number;
  max: number;
  /** Fraction of the scale, from the top, painted red. */
  redFrom?: number;
  /** Fraction of the scale painted amber, below the red band. */
  amberFrom?: number;
  /** Digits after the decimal point in the readout. */
  decimals?: number;
  /** Log scale for values that span decades (fuel, work). */
  log?: boolean;
  colour?: string;
}

const SWEEP = Math.PI * 1.32;
const START = Math.PI / 2 + (Math.PI * 2 - SWEEP) / 2;

export class Gauge {
  private pos: number;
  private vel = 0;

  constructor(readonly spec: GaugeSpec) {
    this.pos = 0;
  }

  private norm(v: number): number {
    const { min, max, log } = this.spec;
    if (log) {
      const lo = Math.log10(Math.max(1e-6, min));
      const hi = Math.log10(Math.max(lo + 1e-6, max));
      return clamp01((Math.log10(Math.max(1e-6, v)) - lo) / (hi - lo));
    }
    return clamp01((v - min) / (max - min));
  }

  /** Advance the needle physics. `dt` in seconds. */
  update(target: number, dt: number): void {
    const t = this.norm(target);
    const k = 110;
    const c = 15;
    // Sub-step so a long frame cannot make the spring explode.
    let remaining = Math.min(dt, 0.25);
    while (remaining > 0) {
      const h = Math.min(remaining, 1 / 240);
      this.vel += (k * (t - this.pos) - c * this.vel) * h;
      this.pos += this.vel * h;
      remaining -= h;
    }
    if (this.pos < -0.04) {
      this.pos = -0.04;
      this.vel = 0;
    }
    if (this.pos > 1.06) {
      this.pos = 1.06;
      this.vel = 0;
    }
  }

  draw(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, value: number): void {
    const { label, unit, redFrom, amberFrom, decimals = 0, colour = '#d8dcde' } = this.spec;

    ctx.save();
    ctx.translate(x, y);

    // Dial face: a shallow bowl, lit from above.
    const face = ctx.createLinearGradient(0, -r, 0, r);
    face.addColorStop(0, '#1a1c1d');
    face.addColorStop(1, '#0d0e0f');
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, Math.PI * 2);
    ctx.fillStyle = face;
    ctx.fill();
    ctx.strokeStyle = '#000';
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(0, 0, r - 1, Math.PI, Math.PI * 2);
    ctx.strokeStyle = '#ffffff10';
    ctx.stroke();

    const ang = (f: number) => START + SWEEP * f;
    const arc = (from: number, to: number, rad: number, w: number, col: string) => {
      ctx.beginPath();
      ctx.arc(0, 0, rad, ang(from), ang(to));
      ctx.strokeStyle = col;
      ctx.lineWidth = w;
      ctx.stroke();
    };

    arc(0, 1, r * 0.82, 1, '#ffffff18');
    if (amberFrom !== undefined) arc(amberFrom, redFrom ?? 1, r * 0.82, 2.4, '#ffa62b70');
    if (redFrom !== undefined) arc(redFrom, 1, r * 0.82, 2.4, '#ff443680');

    // Ticks: majors every tenth, minors between.
    for (let i = 0; i <= 20; i++) {
      const f = i / 20;
      const major = i % 2 === 0;
      const a = ang(f);
      const r0 = r * (major ? 0.68 : 0.75);
      const r1 = r * 0.81;
      ctx.beginPath();
      ctx.moveTo(Math.cos(a) * r0, Math.sin(a) * r0);
      ctx.lineTo(Math.cos(a) * r1, Math.sin(a) * r1);
      ctx.strokeStyle = major ? '#8b9092' : '#5a5e60';
      ctx.lineWidth = major ? 1.4 : 0.8;
      ctx.stroke();
    }

    // Engraved label.
    ctx.fillStyle = '#74797b';
    ctx.font = `600 ${Math.max(7, r * 0.19)}px 'Inter', sans-serif`;
    ctx.textAlign = 'center';
    ctx.letterSpacing = '0.14em';
    ctx.fillText(label.toUpperCase(), 0, -r * 0.34);
    ctx.letterSpacing = '0em';

    // Needle.
    const a = ang(clamp(this.pos, -0.04, 1.06));
    const nx = Math.cos(a);
    const ny = Math.sin(a);
    ctx.save();
    ctx.shadowColor = '#000';
    ctx.shadowBlur = 4;
    ctx.shadowOffsetY = 1;
    ctx.beginPath();
    ctx.moveTo(-nx * r * 0.16, -ny * r * 0.16);
    ctx.lineTo(nx * r * 0.78, ny * r * 0.78);
    ctx.strokeStyle = colour;
    ctx.lineWidth = Math.max(1.4, r * 0.045);
    ctx.lineCap = 'round';
    ctx.stroke();
    ctx.restore();

    // Hub.
    ctx.beginPath();
    ctx.arc(0, 0, r * 0.1, 0, Math.PI * 2);
    const hub = ctx.createRadialGradient(-r * 0.03, -r * 0.03, 0, 0, 0, r * 0.1);
    hub.addColorStop(0, '#8a8e90');
    hub.addColorStop(1, '#2a2c2d');
    ctx.fillStyle = hub;
    ctx.fill();

    // Digital readout in the well beneath the pivot.
    const txt = formatValue(value, decimals);
    drawSeven(ctx, txt, 0, r * 0.3, r * 0.3, { align: 'centre', colour: '#ffb454', glow: 5 });
    ctx.fillStyle = '#4a4e50';
    ctx.font = `${Math.max(7, r * 0.17)}px 'DM Mono', monospace`;
    ctx.textAlign = 'center';
    ctx.fillText(unit, 0, r * 0.82);

    ctx.restore();
  }
}

function formatValue(v: number, decimals: number): string {
  if (!Number.isFinite(v)) return '----';
  const a = Math.abs(v);
  if (a >= 100000) return `${(v / 1000).toFixed(0)}k`;
  return v.toFixed(decimals);
}

function clamp01(x: number): number {
  return x < 0 ? 0 : x > 1 ? 1 : x;
}
function clamp(x: number, lo: number, hi: number): number {
  return x < lo ? lo : x > hi ? hi : x;
}
