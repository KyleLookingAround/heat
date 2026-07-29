/**
 * Seven-segment numerics. Unlit segments stay faintly visible, the way a real
 * LED display does — the ghost of the missing digits is half the character.
 */

// a, b, c, d, e, f, g
const GLYPHS: Record<string, number[]> = {
  '0': [1, 1, 1, 1, 1, 1, 0],
  '1': [0, 1, 1, 0, 0, 0, 0],
  '2': [1, 1, 0, 1, 1, 0, 1],
  '3': [1, 1, 1, 1, 0, 0, 1],
  '4': [0, 1, 1, 0, 0, 1, 1],
  '5': [1, 0, 1, 1, 0, 1, 1],
  '6': [1, 0, 1, 1, 1, 1, 1],
  '7': [1, 1, 1, 0, 0, 0, 0],
  '8': [1, 1, 1, 1, 1, 1, 1],
  '9': [1, 1, 1, 1, 0, 1, 1],
  '-': [0, 0, 0, 0, 0, 0, 1],
  ' ': [0, 0, 0, 0, 0, 0, 0],
};

/** Draw one digit in a w×h box at (x, y). Returns the advance width. */
function digit(
  ctx: CanvasRenderingContext2D,
  ch: string,
  x: number,
  y: number,
  w: number,
  h: number,
  colour: string,
  ghost: string,
): void {
  const on = GLYPHS[ch] ?? GLYPHS[' '];
  const t = Math.max(1.6, h * 0.115); // segment thickness
  const g = t * 0.42; // gap between segments
  const mid = y + h / 2;

  const horiz = (cx: number, cy: number, len: number) => {
    ctx.beginPath();
    ctx.moveTo(cx + g, cy);
    ctx.lineTo(cx + t / 2 + g, cy - t / 2);
    ctx.lineTo(cx + len - t / 2 - g, cy - t / 2);
    ctx.lineTo(cx + len - g, cy);
    ctx.lineTo(cx + len - t / 2 - g, cy + t / 2);
    ctx.lineTo(cx + t / 2 + g, cy + t / 2);
    ctx.closePath();
    ctx.fill();
  };
  const vert = (cx: number, cy: number, len: number) => {
    ctx.beginPath();
    ctx.moveTo(cx, cy + g);
    ctx.lineTo(cx + t / 2, cy + t / 2 + g);
    ctx.lineTo(cx + t / 2, cy + len - t / 2 - g);
    ctx.lineTo(cx, cy + len - g);
    ctx.lineTo(cx - t / 2, cy + len - t / 2 - g);
    ctx.lineTo(cx - t / 2, cy + t / 2 + g);
    ctx.closePath();
    ctx.fill();
  };

  const segs: Array<[() => void]> = [
    [() => horiz(x, y + t / 2, w)],
    [() => vert(x + w - t / 2, y, h / 2)],
    [() => vert(x + w - t / 2, mid, h / 2)],
    [() => horiz(x, y + h - t / 2, w)],
    [() => vert(x + t / 2, mid, h / 2)],
    [() => vert(x + t / 2, y, h / 2)],
    [() => horiz(x, mid, w)],
  ];

  for (let i = 0; i < 7; i++) {
    ctx.fillStyle = on[i] ? colour : ghost;
    segs[i][0]();
  }
}

export interface SevenOptions {
  colour?: string;
  ghost?: string;
  glow?: number;
  align?: 'left' | 'centre' | 'right';
}

/**
 * Render a numeric string. Digits, '-', ' ' and '.' only; the decimal point
 * takes a narrow slot of its own so the digits stay on a fixed pitch.
 */
export function drawSeven(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  h: number,
  opts: SevenOptions = {},
): number {
  const colour = opts.colour ?? '#ffb454';
  const ghost = opts.ghost ?? '#ffffff0b';
  const dw = h * 0.56;
  const pitch = dw * 1.22;
  const dot = h * 0.26;

  let width = 0;
  for (const ch of text) width += ch === '.' ? dot : pitch;

  let cx = x;
  if (opts.align === 'centre') cx = x - width / 2;
  else if (opts.align === 'right') cx = x - width;

  ctx.save();
  if (opts.glow) {
    ctx.shadowColor = colour;
    ctx.shadowBlur = opts.glow;
  }
  for (const ch of text) {
    if (ch === '.') {
      ctx.fillStyle = colour;
      ctx.beginPath();
      ctx.arc(cx + dot * 0.4, y + h - h * 0.075, Math.max(1.4, h * 0.062), 0, Math.PI * 2);
      ctx.fill();
      cx += dot;
    } else {
      digit(ctx, ch, cx, y, dw, h, colour, ghost);
      cx += pitch;
    }
  }
  ctx.restore();
  return width;
}

export function sevenWidth(text: string, h: number): number {
  const dw = h * 0.56;
  let width = 0;
  for (const ch of text) width += ch === '.' ? h * 0.26 : dw * 1.22;
  return width;
}
