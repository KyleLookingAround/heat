// The cross-section. This is the whole argument of the game rendered as one
// picture: an open span shows you living, moving water. A covered span shows
// you a brick soffit and a number. The information does not fade out politely
// when you culvert — it is replaced by an assertion.

import type { Building, ObservedSegment, ObservedState } from '../core/types.ts';
import * as C from '../core/config.ts';
import { span } from './format.ts';

const P = {
  soot: '#16130f',
  soot2: '#1e1a15',
  felt: '#2a2620',
  sandstone: '#c08a4e',
  sandstoneDim: '#8a6238',
  brick: '#9a4030',
  brickDark: '#6d2c21',
  brickLit: '#b85340',
  verdigris: '#7fbfa3',
  verdigrisDim: '#4c8570',
  silt: '#9a9384',
  parchment: '#e8dfce',
  flood: '#d9532c',
  water: '#3d6b7a',
  waterLit: '#5f95a4',
};

/** Vertical bands as fractions of canvas height. */
const BAND = {
  skyTop: 0.0,
  viaduct: 0.05,
  upper: 0.17,
  under: 0.33,
  deck: 0.5,
  channelTop: 0.52,
  channelBed: 0.79,
  rock: 0.79,
  bottom: 1.0,
};

export type ViewOpts = {
  readonly selected: number | null;
  readonly hover: number | null;
  /** Seconds since load, for water motion. */
  readonly time: number;
  readonly reducedMotion: boolean;
};

export type Geometry = {
  readonly w: number;
  readonly h: number;
  readonly padX: number;
  readonly colW: number;
};

export function geometryFor(w: number, h: number): Geometry {
  const padX = Math.max(8, w * 0.012);
  const colW = (w - padX * 2) / C.SEGMENT_COUNT;
  return { w, h, padX, colW };
}

export function segmentAt(g: Geometry, x: number): number | null {
  const i = Math.floor((x - g.padX) / g.colW);
  return i >= 0 && i < C.SEGMENT_COUNT ? i : null;
}

// ---------------------------------------------------------------------------

export function draw(
  ctx: CanvasRenderingContext2D,
  o: ObservedState,
  g: Geometry,
  opts: ViewOpts,
): void {
  const { w, h } = g;
  ctx.clearRect(0, 0, w, h);

  drawSky(ctx, g);
  drawRock(ctx, g, o);

  const viaduct = o.progress.unlocked.includes('viaduct');
  if (viaduct) drawViaduct(ctx, g);

  for (const seg of o.segments) {
    drawChannel(ctx, g, seg, opts);
  }

  drawDeck(ctx, g, o);

  for (const seg of o.segments) {
    drawBuildings(ctx, g, seg);
    drawFloodwater(ctx, g, seg, opts);
  }

  for (const seg of o.segments) {
    drawReadout(ctx, g, seg, opts);
  }

  drawColumnChrome(ctx, g, o, opts);
  drawStrataLabels(ctx, g, o);
}

function colX(g: Geometry, i: number): number {
  return g.padX + i * g.colW;
}

function y(g: Geometry, band: number): number {
  return g.h * band;
}

// --- Strata ----------------------------------------------------------------

function drawSky(ctx: CanvasRenderingContext2D, g: Geometry): void {
  const grad = ctx.createLinearGradient(0, 0, 0, y(g, BAND.deck));
  grad.addColorStop(0, '#221c16');
  grad.addColorStop(1, P.soot);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, g.w, y(g, BAND.deck));
}

function drawRock(ctx: CanvasRenderingContext2D, g: Geometry, o: ObservedState): void {
  const top = y(g, BAND.rock);
  ctx.fillStyle = '#4a3520';
  ctx.fillRect(0, top, g.w, g.h - top);

  // Bedding planes. Stockport's cellars are cut straight into this stuff.
  ctx.strokeStyle = 'rgba(0,0,0,0.22)';
  ctx.lineWidth = 1;
  const bands = 6;
  for (let b = 1; b < bands; b++) {
    const yy = top + ((g.h - top) * b) / bands;
    ctx.beginPath();
    ctx.moveTo(0, yy);
    for (let x = 0; x <= g.w; x += 24) {
      ctx.lineTo(x, yy + Math.sin(x * 0.03 + b) * 1.6);
    }
    ctx.stroke();
  }

  // Cellars: arched voids cut into the rock.
  for (const seg of o.segments) {
    if (!seg.cellar) continue;
    const x = colX(g, seg.index);
    const cw = g.colW * 0.56;
    const cx = x + (g.colW - cw) / 2;
    const cy = top + (g.h - top) * 0.24;
    const ch = (g.h - top) * 0.44;
    ctx.fillStyle = P.soot;
    roundedArch(ctx, cx, cy, cw, ch);
    ctx.fill();
    ctx.strokeStyle = 'rgba(0,0,0,0.4)';
    ctx.lineWidth = 1;
    ctx.stroke();
  }
}

function drawViaduct(ctx: CanvasRenderingContext2D, g: Geometry): void {
  const top = y(g, BAND.viaduct);
  const bot = y(g, BAND.upper) - 4;
  const h = bot - top;

  ctx.fillStyle = P.brickDark;
  ctx.fillRect(0, top, g.w, h * 0.26);

  // Arches, in the spirit of the twenty-seven.
  const n = 14;
  const aw = g.w / n;
  for (let i = 0; i < n; i++) {
    const x = i * aw;
    ctx.fillStyle = P.brickDark;
    ctx.fillRect(x, top, aw * 0.3, h);
    ctx.fillStyle = 'rgba(0,0,0,0.35)';
    roundedArch(ctx, x + aw * 0.3, top + h * 0.26, aw * 0.7, h * 0.74);
    ctx.fill();
  }
  ctx.fillStyle = P.brick;
  ctx.fillRect(0, top, g.w, 3);
}

function drawDeck(ctx: CanvasRenderingContext2D, g: Geometry, o: ObservedState): void {
  const dy = y(g, BAND.deck);
  for (const seg of o.segments) {
    const x = colX(g, seg.index);
    // A covered span carries a street. An open one has only its banks.
    if (seg.cover === 'culverted') {
      ctx.fillStyle = P.sandstoneDim;
      ctx.fillRect(x, dy, g.colW, 4);
    } else {
      ctx.fillStyle = P.sandstoneDim;
      ctx.fillRect(x, dy, g.colW * 0.2, 4);
      ctx.fillRect(x + g.colW * 0.8, dy, g.colW * 0.2, 4);
    }
  }
}

// --- The channel -----------------------------------------------------------

function drawChannel(
  ctx: CanvasRenderingContext2D,
  g: Geometry,
  seg: ObservedSegment,
  opts: ViewOpts,
): void {
  const x = colX(g, seg.index);
  const top = y(g, BAND.channelTop);
  const bed = y(g, BAND.channelBed);
  const zoneH = bed - top;

  // The void the water sits in.
  ctx.fillStyle = P.soot;
  ctx.fillRect(x, top, g.colW, zoneH);

  if (seg.cover === 'open') {
    drawOpenWater(ctx, g, seg, x, top, bed, opts);
  } else {
    drawVault(ctx, g, seg, x, top, bed);
  }
}

function drawOpenWater(
  ctx: CanvasRenderingContext2D,
  g: Geometry,
  seg: ObservedSegment,
  x: number,
  top: number,
  bed: number,
  opts: ViewOpts,
): void {
  const zoneH = bed - top;
  const scale = zoneH / C.BANK_FREEBOARD;

  // Silt sits on the bed and you can see exactly how much.
  const siltH = (seg.siltVisible ?? 0) * scale;
  if (siltH > 0.5) {
    ctx.fillStyle = '#4f4433';
    ctx.fillRect(x, bed - siltH, g.colW, siltH);
  }

  const depth = seg.reading.kind === 'seen' ? seg.reading.depth : 0;
  const wh = Math.max(0, depth * scale);
  if (wh > 0.5) {
    const surface = bed - wh;
    const grad = ctx.createLinearGradient(0, surface, 0, bed);
    grad.addColorStop(0, P.waterLit);
    grad.addColorStop(1, P.water);
    ctx.fillStyle = grad;

    ctx.beginPath();
    ctx.moveTo(x, bed);
    const amp = opts.reducedMotion ? 0 : Math.min(2.4, wh * 0.08);
    const steps = Math.max(4, Math.floor(g.colW / 6));
    for (let s = 0; s <= steps; s++) {
      const px = x + (g.colW * s) / steps;
      const wave = amp * Math.sin(px * 0.09 + opts.time * 2.1 + seg.index);
      ctx.lineTo(px, surface + wave);
    }
    ctx.lineTo(x + g.colW, bed);
    ctx.closePath();
    ctx.fill();

    // A bright line on the surface: this is what "you can see it" looks like.
    ctx.strokeStyle = 'rgba(190, 226, 235, 0.55)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let s = 0; s <= steps; s++) {
      const px = x + (g.colW * s) / steps;
      const wave = amp * Math.sin(px * 0.09 + opts.time * 2.1 + seg.index);
      if (s === 0) ctx.moveTo(px, surface + wave);
      else ctx.lineTo(px, surface + wave);
    }
    ctx.stroke();
  }

  // The lip: how much room is left before it's in the street.
  const lipY = bed - seg.freeboard * scale;
  ctx.strokeStyle = 'rgba(192, 138, 78, 0.3)';
  ctx.setLineDash([3, 3]);
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(x + 1, lipY);
  ctx.lineTo(x + g.colW - 1, lipY);
  ctx.stroke();
  ctx.setLineDash([]);
}

/**
 * A culverted span. Note what is NOT drawn here: any water at all. The player
 * has bought land and paid for it with sight. The vault is deliberately opaque
 * and slightly heavier than it needs to be.
 */
function drawVault(
  ctx: CanvasRenderingContext2D,
  g: Geometry,
  seg: ObservedSegment,
  x: number,
  top: number,
  bed: number,
): void {
  const zoneH = bed - top;
  const scale = zoneH / C.BANK_FREEBOARD;
  const soffitY = bed - C.SOFFIT_FREEBOARD * scale;

  // Brick haunches either side.
  ctx.fillStyle = P.brickDark;
  ctx.fillRect(x, soffitY - 6, g.colW, bed - soffitY + 6);

  // The dark inside of the culvert. Nothing legible in there.
  ctx.fillStyle = '#0d0b09';
  roundedArch(ctx, x + g.colW * 0.1, soffitY, g.colW * 0.8, bed - soffitY - 2);
  ctx.fill();

  // Coursing on the vault above the soffit.
  ctx.fillStyle = P.brick;
  ctx.fillRect(x, top, g.colW, soffitY - top - 6);
  ctx.strokeStyle = 'rgba(0,0,0,0.28)';
  ctx.lineWidth = 1;
  const courses = 5;
  for (let c = 1; c < courses; c++) {
    const yy = top + ((soffitY - top - 6) * c) / courses;
    ctx.beginPath();
    ctx.moveTo(x, yy);
    ctx.lineTo(x + g.colW, yy);
    ctx.stroke();
    // Stagger the perpends so it reads as brick rather than tile.
    const off = c % 2 === 0 ? g.colW / 4 : 0;
    for (let px = x + off; px < x + g.colW; px += g.colW / 2) {
      ctx.beginPath();
      ctx.moveTo(px, yy);
      ctx.lineTo(px, yy + (soffitY - top - 6) / courses);
      ctx.stroke();
    }
  }

  ctx.strokeStyle = 'rgba(0,0,0,0.5)';
  ctx.lineWidth = 1;
  ctx.strokeRect(x + 0.5, top + 0.5, g.colW - 1, bed - top - 1);
}

// --- Above ground ----------------------------------------------------------

function drawBuildings(
  ctx: CanvasRenderingContext2D,
  g: Geometry,
  seg: ObservedSegment,
): void {
  const x = colX(g, seg.index);
  const health = 1 - seg.damage;

  for (const b of seg.buildings) {
    const bandTop = b.storey === 1 ? y(g, BAND.upper) : y(g, BAND.under);
    const bandBot = b.storey === 1 ? y(g, BAND.under) : y(g, BAND.deck);
    drawBuilding(ctx, g, seg, b, x, bandTop, bandBot, health);
  }
}

function drawBuilding(
  ctx: CanvasRenderingContext2D,
  g: Geometry,
  seg: ObservedSegment,
  b: Building,
  colLeft: number,
  bandTop: number,
  bandBot: number,
  health: number,
): void {
  // Two buildings share a covered span; one sits alone on an open bank.
  const perStorey = seg.cover === 'culverted' ? 2 : 1;
  const slot = seg.buildings.filter((z) => z.storey === b.storey).indexOf(b);
  const slotW = g.colW / perStorey;
  const pad = slotW * 0.14;
  const bw = slotW - pad * 2;
  const bx = colLeft + slot * slotW + pad;

  const bandH = bandBot - bandTop;
  const heights: Record<Building['kind'], number> = {
    market: 0.5,
    dwelling: 0.76,
    hatworks: 0.92,
  };
  const bh = bandH * heights[b.kind];
  const by = bandBot - bh;

  const damaged = health < 0.85;
  const body =
    b.kind === 'hatworks' ? '#3f342a' : b.kind === 'dwelling' ? '#4a3b2e' : '#55452f';
  ctx.fillStyle = damaged ? mix(body, P.flood, (1 - health) * 0.5) : body;
  ctx.fillRect(bx, by, bw, bh);

  // Roof.
  ctx.fillStyle = 'rgba(0,0,0,0.35)';
  ctx.beginPath();
  ctx.moveTo(bx - 1, by);
  ctx.lineTo(bx + bw / 2, by - bandH * 0.13);
  ctx.lineTo(bx + bw + 1, by);
  ctx.closePath();
  ctx.fill();

  // Windows — a scattering of lit panes so the town looks inhabited.
  ctx.fillStyle = damaged ? 'rgba(217,83,44,0.5)' : 'rgba(232,223,206,0.34)';
  const cols = Math.max(1, Math.floor(bw / 9));
  const rows = Math.max(1, Math.floor(bh / 11));
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      if ((seg.index * 7 + r * 3 + c * 5 + b.storey) % 3 === 0) continue;
      ctx.fillRect(bx + 3 + c * 9, by + 5 + r * 11, 3.5, 4.5);
    }
  }

  // A hatworks has a stack. It is why the town wants more land.
  if (b.kind === 'hatworks') {
    ctx.fillStyle = '#2e251d';
    ctx.fillRect(bx + bw * 0.7, by - bandH * 0.24, bw * 0.16, bandH * 0.26);
  }
}

function drawFloodwater(
  ctx: CanvasRenderingContext2D,
  g: Geometry,
  seg: ObservedSegment,
  opts: ViewOpts,
): void {
  if (seg.ticksSinceFlood > 40) return;
  const fade = 1 - seg.ticksSinceFlood / 40;
  const x = colX(g, seg.index);
  const dy = y(g, BAND.deck);
  const depth = 10 * fade;

  ctx.fillStyle = `rgba(90, 130, 140, ${0.5 * fade})`;
  ctx.fillRect(x, dy - depth, g.colW, depth + 4);

  if (!opts.reducedMotion) {
    ctx.fillStyle = `rgba(217, 83, 44, ${0.1 * fade})`;
    ctx.fillRect(x, y(g, BAND.viaduct), g.colW, dy - y(g, BAND.viaduct));
  }
}

// --- Instrumentation -------------------------------------------------------

/**
 * The readout. On an open span there is nothing to print — you can see the
 * water. On a covered span this number is all there is, and it is the only
 * verdigris on the canvas.
 */
function drawReadout(
  ctx: CanvasRenderingContext2D,
  g: Geometry,
  seg: ObservedSegment,
  opts: ViewOpts,
): void {
  if (seg.cover !== 'culverted') return;

  const x = colX(g, seg.index);
  const cx = x + g.colW / 2;
  const ry = y(g, BAND.channelTop) - 9;

  ctx.textAlign = 'center';
  ctx.textBaseline = 'alphabetic';

  if (seg.reading.kind === 'unknown') {
    ctx.font = '600 13px "IBM Plex Mono", monospace';
    ctx.fillStyle = 'rgba(154, 147, 132, 0.55)';
    ctx.fillText('??', cx, ry);
    return;
  }

  if (seg.reading.kind !== 'gauged') return;

  const { reading, condition } = seg.reading;
  const alarming = reading > seg.freeboard * 0.8;

  ctx.font = '600 13px "IBM Plex Mono", monospace';
  ctx.fillStyle = alarming ? P.flood : P.verdigris;
  ctx.fillText(reading.toFixed(2), cx, ry);

  // Confidence bar. The player can always see that a gauge is drifting — the
  // trap is that watching twelve of them costs money, so they stop looking.
  const bw = g.colW * 0.56;
  const bx = cx - bw / 2;
  ctx.fillStyle = 'rgba(127,191,163,0.16)';
  ctx.fillRect(bx, ry + 3, bw, 2);
  ctx.fillStyle = condition < 0.45 ? P.flood : P.verdigrisDim;
  ctx.fillRect(bx, ry + 3, bw * condition, 2);

  if (!opts.reducedMotion && condition < 0.45) {
    const pulse = 0.5 + 0.5 * Math.sin(opts.time * 3 + seg.index);
    ctx.fillStyle = `rgba(217,83,44,${0.25 * pulse})`;
    ctx.fillRect(bx, ry + 3, bw, 2);
  }
}

function drawColumnChrome(
  ctx: CanvasRenderingContext2D,
  g: Geometry,
  o: ObservedState,
  opts: ViewOpts,
): void {
  const top = y(g, BAND.viaduct);
  for (const seg of o.segments) {
    const x = colX(g, seg.index);
    const on = opts.selected === seg.index;
    const hov = opts.hover === seg.index;

    if (on || hov) {
      ctx.fillStyle = on ? 'rgba(192,138,78,0.10)' : 'rgba(192,138,78,0.05)';
      ctx.fillRect(x, top, g.colW, g.h - top);
    }
    if (on) {
      ctx.strokeStyle = P.sandstone;
      ctx.lineWidth = 1.5;
      ctx.strokeRect(x + 0.75, top + 0.75, g.colW - 1.5, g.h - top - 1.5);
    }

    // Span numbers. These are an ordered sequence and the order is the
    // hydrology: 01 is upstream of 02, and water arrives in that order.
    ctx.font = '500 9px "IBM Plex Mono", monospace';
    ctx.fillStyle = on ? P.sandstone : 'rgba(154,147,132,0.5)';
    ctx.textAlign = 'center';
    ctx.fillText(span(seg.index), x + g.colW / 2, g.h - 4);
  }

  // Direction of flow.
  ctx.font = '500 9px "IBM Plex Mono", monospace';
  ctx.fillStyle = 'rgba(154,147,132,0.45)';
  ctx.textAlign = 'left';
  ctx.fillText('UPSTREAM', g.padX, top - 4);
  ctx.textAlign = 'right';
  ctx.fillText('DOWNSTREAM →', g.w - g.padX, top - 4);
}

function drawStrataLabels(
  ctx: CanvasRenderingContext2D,
  g: Geometry,
  o: ObservedState,
): void {
  ctx.font = '500 8.5px "IBM Plex Mono", monospace';
  ctx.textAlign = 'left';
  ctx.fillStyle = 'rgba(154,147,132,0.4)';

  const labels: [number, string][] = [
    [BAND.under + 0.02, 'UNDERBANKS'],
    [BAND.channelTop + 0.03, 'THE MERSEY'],
    [BAND.rock + 0.06, 'SANDSTONE'],
  ];
  if (o.progress.unlocked.includes('upperbanks')) {
    labels.unshift([BAND.upper + 0.02, 'UPPERBANKS']);
  }
  if (o.progress.unlocked.includes('viaduct')) {
    labels.unshift([BAND.viaduct + 0.02, 'VIADUCT']);
  }
  for (const [band, text] of labels) {
    ctx.fillText(text, 3, y(g, band));
  }
}

// --- helpers ---------------------------------------------------------------

function roundedArch(
  ctx: CanvasRenderingContext2D,
  x: number,
  yy: number,
  w: number,
  h: number,
): void {
  const r = Math.min(w / 2, h * 0.55);
  ctx.beginPath();
  ctx.moveTo(x, yy + h);
  ctx.lineTo(x, yy + r);
  ctx.quadraticCurveTo(x, yy, x + r, yy);
  ctx.lineTo(x + w - r, yy);
  ctx.quadraticCurveTo(x + w, yy, x + w, yy + r);
  ctx.lineTo(x + w, yy + h);
  ctx.closePath();
}

function mix(a: string, b: string, t: number): string {
  const pa = hex(a);
  const pb = hex(b);
  const c = pa.map((v, i) => Math.round(v + (pb[i] - v) * t));
  return `rgb(${c[0]},${c[1]},${c[2]})`;
}

function hex(h: string): number[] {
  const s = h.replace('#', '');
  return [
    parseInt(s.slice(0, 2), 16),
    parseInt(s.slice(2, 4), 16),
    parseInt(s.slice(4, 6), 16),
  ];
}
