/** Shared DPI-aware canvas setup. Every instrument draws through one of these. */
export interface Surface {
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
  w: number;
  h: number;
  /** Resize to the element's CSS box at device pixel ratio. Returns true if it changed. */
  sync(): boolean;
}

export function makeSurface(parent: HTMLElement, aspect: number, maxH = 1e9): Surface {
  const canvas = document.createElement('canvas');
  parent.appendChild(canvas);
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('2D canvas context unavailable');
  const s: Surface = {
    canvas,
    ctx,
    w: 0,
    h: 0,
    sync() {
      const dpr = Math.min(window.devicePixelRatio || 1, 2.5);
      const cssW = canvas.clientWidth || parent.clientWidth || 200;
      const cssH = Math.min(maxH, cssW / aspect);
      canvas.style.height = `${cssH}px`;
      const pw = Math.round(cssW * dpr);
      const ph = Math.round(cssH * dpr);
      if (canvas.width === pw && canvas.height === ph) {
        return false;
      }
      canvas.width = pw;
      canvas.height = ph;
      s.w = cssW;
      s.h = cssH;
      return true;
    },
  };
  s.sync();
  return s;
}

/** Begin a frame: reset the transform to CSS pixels and clear. */
export function frame(s: Surface): CanvasRenderingContext2D {
  const dpr = s.canvas.width / Math.max(1, s.w);
  s.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  s.ctx.clearRect(0, 0, s.w, s.h);
  return s.ctx;
}
