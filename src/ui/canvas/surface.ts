/** DPI-aware canvas, sized from its CSS box. Every instrument draws through one. */
export interface Surface {
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
  w: number;
  h: number;
  sync(): void;
}

export function makeSurface(parent: HTMLElement, aspect: number, opts: { maxH?: number; minH?: number } = {}): Surface {
  const canvas = document.createElement('canvas');
  canvas.className = 'inst';
  parent.appendChild(canvas);
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('2D canvas unavailable');

  const s: Surface = {
    canvas,
    ctx,
    w: 0,
    h: 0,
    sync() {
      // Cap the ratio: a 3× phone display gains nothing here and costs fill rate.
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const cssW = canvas.clientWidth || parent.clientWidth || 320;
      let cssH = cssW / aspect;
      if (opts.maxH) cssH = Math.min(cssH, opts.maxH);
      if (opts.minH) cssH = Math.max(cssH, opts.minH);
      canvas.style.height = `${cssH}px`;
      s.w = cssW;
      s.h = cssH;
      const pw = Math.round(cssW * dpr);
      const ph = Math.round(cssH * dpr);
      if (canvas.width !== pw || canvas.height !== ph) {
        canvas.width = pw;
        canvas.height = ph;
      }
    },
  };
  s.sync();
  return s;
}

/** Begin a frame in CSS pixel space. */
export function frame(s: Surface): CanvasRenderingContext2D {
  s.sync();
  const dpr = s.canvas.width / Math.max(1, s.w);
  s.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  s.ctx.clearRect(0, 0, s.w, s.h);
  return s.ctx;
}

/** Monospace with tabular figures, for anything numeric. */
export function monoFont(px: number, weight = 400): string {
  return `${weight} ${px}px "DM Mono", ui-monospace, "SF Mono", Menlo, monospace`;
}

export function labelFont(px: number, weight = 500): string {
  return `${weight} ${px}px Inter, system-ui, -apple-system, sans-serif`;
}
