// Imperative shell. All the mess lives here: timers, canvas sizing, pointer
// events, localStorage. The core stays pure and knows nothing about any of it.

import './style.css';

import type { Action } from './core/actions.ts';
import { apply, newGame } from './core/actions.ts';
import { observe } from './core/observe.ts';
import { run, tick } from './core/sim.ts';
import type { GameState } from './core/types.ts';
import * as C from './core/config.ts';
import { draw, geometryFor, segmentAt } from './shell/canvas.ts';
import type { Geometry } from './shell/canvas.ts';
import {
  renderForecast,
  renderInspector,
  renderLedger,
  renderLog,
  renderSpeed,
  renderWorks,
  setHint,
} from './shell/panels.ts';
import { metres, span } from './shell/format.ts';

const SAVE_KEY = 'culvert.save.v1';
const MAX_OFFLINE_TICKS = 4 * 60 * 60 * (1000 / C.TICK_MS); // cap catch-up at 4h

// --- State -----------------------------------------------------------------

let state: GameState = load() ?? newGame();
let selected: number | null = null;
let hover: number | null = null;
let speed = 1;
let started = performance.now();

const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

// --- Canvas ----------------------------------------------------------------

const canvas = document.getElementById('section') as HTMLCanvasElement;
const ctx = canvas.getContext('2d')!;
let geo: Geometry = geometryFor(900, 460);

function resize(): void {
  const rect = canvas.parentElement!.getBoundingClientRect();
  const cssW = Math.max(320, rect.width - 16);
  const cssH = Math.round(Math.min(520, Math.max(320, cssW * 0.52)));
  const dpr = Math.min(2, window.devicePixelRatio || 1);

  canvas.style.height = cssH + 'px';
  canvas.width = Math.round(cssW * dpr);
  canvas.height = Math.round(cssH * dpr);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

  geo = geometryFor(cssW, cssH);
}

// --- Loop ------------------------------------------------------------------

let acc = 0;
let last = performance.now();

function frame(now: number): void {
  const dt = Math.min(250, now - last);
  last = now;

  if (speed > 0) {
    acc += dt * speed;
    let steps = 0;
    while (acc >= C.TICK_MS && steps < 40) {
      state = tick(state);
      acc -= C.TICK_MS;
      steps++;
    }
    if (steps > 0) renderCheap();
  }

  draw(ctx, observe(state), geo, {
    selected,
    hover,
    time: (now - started) / 1000,
    reducedMotion,
  });

  requestAnimationFrame(frame);
}

// --- Rendering -------------------------------------------------------------

/** Called every tick batch: cheap, high-frequency panels. */
function renderCheap(): void {
  const o = observe(state);
  renderLedger(o);
  renderForecast(o);
  renderLog(o);
  renderWorks(state, dispatch);
  renderInspector(state, o, selected, dispatch);
}

/** Called after an action: everything, including cost-dependent buttons. */
function renderAll(): void {
  const o = observe(state);
  renderLedger(o);
  renderForecast(o);
  renderLog(o);
  renderWorks(state, dispatch);
  renderInspector(state, o, selected, dispatch);
  renderSpeed(speed, setSpeed);
}

function dispatch(a: Action): void {
  const before = state;
  state = apply(state, a);
  if (state !== before) {
    renderAll();
    save();
  }
}

function setSpeed(n: number): void {
  speed = n;
  acc = 0;
  renderSpeed(speed, setSpeed);
}

// --- Input -----------------------------------------------------------------

function pointerSegment(e: PointerEvent | MouseEvent): number | null {
  const rect = canvas.getBoundingClientRect();
  const x = ((e.clientX - rect.left) / rect.width) * geo.w;
  return segmentAt(geo, x);
}

canvas.addEventListener('pointermove', (e) => {
  const i = pointerSegment(e);
  if (i === hover) return;
  hover = i;
  if (i === null) {
    setHint('Choose a span to work on it.');
    return;
  }
  const seg = observe(state).segments[i];
  if (seg.cover === 'open') {
    setHint(
      `Span ${span(i)} · open · ${
        seg.reading.kind === 'seen' ? metres(seg.reading.depth) : ''
      } of ${metres(seg.freeboard)} to the lip`,
    );
  } else if (seg.reading.kind === 'gauged') {
    setHint(
      `Span ${span(i)} · covered · gauge reads ${metres(seg.reading.reading)}, ` +
        `calibration ${Math.round(seg.reading.condition * 100)}%`,
    );
  } else {
    setHint(`Span ${span(i)} · covered · no gauge, no idea`);
  }
});

canvas.addEventListener('pointerleave', () => {
  hover = null;
  setHint('Choose a span to work on it.');
});

canvas.addEventListener('click', (e) => {
  const i = pointerSegment(e);
  selected = i === selected ? null : i;
  renderAll();
});

window.addEventListener('keydown', (e) => {
  if (e.key === ' ') {
    e.preventDefault();
    setSpeed(speed === 0 ? 1 : 0);
  } else if (e.key === 'ArrowLeft' && selected !== null) {
    selected = Math.max(0, selected - 1);
    renderAll();
  } else if (e.key === 'ArrowRight' && selected !== null) {
    selected = Math.min(C.SEGMENT_COUNT - 1, selected + 1);
    renderAll();
  } else if (e.key === 'Escape') {
    selected = null;
    renderAll();
  }
});

window.addEventListener('resize', () => {
  resize();
});

// --- Persistence -----------------------------------------------------------

type Saved = { state: GameState; at: number };

function save(): void {
  try {
    localStorage.setItem(SAVE_KEY, JSON.stringify({ state, at: Date.now() }));
  } catch {
    /* private browsing, quota — not worth interrupting play over */
  }
}

function load(): GameState | null {
  try {
    const raw = localStorage.getItem(SAVE_KEY);
    if (!raw) return null;
    const saved = JSON.parse(raw) as Saved;
    if (!saved?.state?.segments?.length) return null;

    // Catch up on time away. The river did not stop while the tab was shut.
    const elapsed = Math.max(0, Date.now() - saved.at);
    const owed = Math.min(MAX_OFFLINE_TICKS, Math.floor(elapsed / C.TICK_MS));
    return owed > 0 ? run(saved.state, owed) : saved.state;
  } catch {
    return null;
  }
}

setInterval(save, 10_000);
window.addEventListener('beforeunload', save);

// --- Go --------------------------------------------------------------------

resize();
renderAll();
started = performance.now();
last = performance.now();
requestAnimationFrame(frame);

// Expose for debugging in the console without leaking into gameplay.
(window as unknown as Record<string, unknown>).__culvert = {
  get state() {
    return state;
  },
  reset() {
    localStorage.removeItem(SAVE_KEY);
    location.reload();
  },
};
