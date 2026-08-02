// DOM panels. These render ObservedState only — they have no access to the
// true river state, by construction.
//
// Buttons are patched in place rather than rebuilt. The loop re-renders several
// times a second, and swapping a <button> out from under a pointer eats the
// click. Keys let us update label, cost and disabled state without touching
// element identity.

import type { Action } from '../core/actions.ts';
import type { GameState, ObservedSegment, ObservedState } from '../core/types.ts';
import * as C from '../core/config.ts';
import * as E from '../core/economy.ts';
import { cost, metres, num, pct, rate, span } from './format.ts';

export type Dispatch = (a: Action) => void;

const el = (id: string) => document.getElementById(id)!;

type ActSpec = {
  key: string;
  /** May contain markup. */
  label: string;
  detail: string;
  note: string;
  enabled: boolean;
  cls: string;
  onClick: () => void;
};

/** Patch a list of buttons in place; rebuild only when the set itself changes. */
function syncButtons(container: HTMLElement, specs: readonly ActSpec[]): void {
  const signature = specs.map((s) => s.key).join('|');
  if (container.dataset.sig !== signature) {
    container.innerHTML = '';
    for (const s of specs) {
      const b = document.createElement('button');
      b.className = s.cls;
      b.dataset.key = s.key;
      b.innerHTML = '<span class="act__body"></span><span class="act__cost"></span>';
      container.appendChild(b);
    }
    container.dataset.sig = signature;
  }

  const nodes = container.children;
  specs.forEach((s, i) => {
    const b = nodes[i] as HTMLButtonElement | undefined;
    if (!b) return;
    const body = b.querySelector('.act__body') as HTMLElement;
    const costEl = b.querySelector('.act__cost') as HTMLElement;

    const wantBody = s.note ? `${s.label}<span class="act__note">${s.note}</span>` : s.label;
    if (body.innerHTML !== wantBody) body.innerHTML = wantBody;
    if (costEl.textContent !== s.detail) costEl.textContent = s.detail;
    if (b.className !== s.cls) b.className = s.cls;
    b.disabled = !s.enabled;
    b.onclick = s.onClick;
  });
}

// --- Ledger ----------------------------------------------------------------

export function renderLedger(o: ObservedState): void {
  const short = o.labour.used > o.labour.total;
  const cells: [string, string, string, boolean][] = [
    ['Coin', '£' + num(o.resources.coin), rate(o.coinRate), false],
    ['Hats', num(o.resources.hats), `cap ${num(o.storage)}`, false],
    ['Stone', num(o.resources.stone), '', false],
    ['Hands', `${o.labour.used}/${o.labour.total}`, short ? 'short' : '', short],
    [
      'Into the streets',
      metres(o.progress.floodExcessTotal),
      '',
      o.progress.floodExcessTotal > 0,
    ],
  ];
  if (o.progress.records > 0) cells.push(['Records', num(o.progress.records), '', false]);

  el('ledger').innerHTML = cells
    .map(
      ([label, value, sub, warn]) => `
      <div class="ledger__cell">
        <p class="ledger__label">${label}</p>
        <p class="ledger__value${warn ? ' ledger__value--warn' : ''}">${value}${
          sub ? `<span class="ledger__rate">${sub}</span>` : ''
        }</p>
      </div>`,
    )
    .join('');
}

// --- Inspector -------------------------------------------------------------

export function renderInspector(
  s: GameState,
  o: ObservedState,
  selected: number | null,
  dispatch: Dispatch,
): void {
  const root = el('inspector');

  if (selected === null) {
    if (root.dataset.mode !== 'empty') {
      root.dataset.mode = 'empty';
      root.innerHTML =
        '<p class="inspector__eyebrow">No span selected</p>' +
        '<p class="inspector__title">The river</p>' +
        '<p class="inspector__empty">Twelve spans run through the town, upstream on ' +
        'the left. Pick one to work on it. While a span is open you can see the ' +
        'water in it. Once it is covered you cannot.</p>';
    }
    return;
  }

  const seg = o.segments[selected];
  const mode = `seg${selected}`;

  if (root.dataset.mode !== mode) {
    root.dataset.mode = mode;
    root.innerHTML =
      '<p class="inspector__eyebrow" id="insp-eyebrow"></p>' +
      '<h2 class="inspector__title" id="insp-title"></h2>' +
      '<div class="readout" id="insp-readout"></div>' +
      '<div class="actions" id="insp-actions"></div>';
  }

  el('insp-eyebrow').textContent = `Span ${span(selected)} · ${
    seg.cover === 'culverted' ? 'covered' : 'open channel'
  }`;
  el('insp-title').textContent =
    seg.cover === 'culverted' ? 'Under the street' : 'Open water';

  renderReadout(el('insp-readout'), seg);
  syncButtons(el('insp-actions'), segmentActions(s, o, seg, dispatch));
}

function renderReadout(box: HTMLElement, seg: ObservedSegment): void {
  const rows: [string, string, string][] = [];

  if (seg.reading.kind === 'seen') {
    rows.push(['Depth', metres(seg.reading.depth), '']);
  } else if (seg.reading.kind === 'gauged') {
    rows.push(['Gauge reads', metres(seg.reading.reading), 'readout__val--gauged']);
  } else {
    rows.push(['Depth', 'not measured', 'readout__val--unknown']);
  }

  rows.push(['Room to the lip', metres(seg.freeboard), '']);
  rows.push([
    'Silt',
    seg.siltVisible === null ? 'cannot be sounded' : metres(seg.siltVisible),
    seg.siltVisible === null ? 'readout__val--unknown' : '',
  ]);
  if (seg.damage > 0.005) rows.push(['Damage', pct(seg.damage), 'readout__val--warn']);

  let html = rows
    .map(
      ([k, v, cls]) =>
        `<div class="readout__row"><span class="readout__key">${k}</span>` +
        `<span class="readout__val ${cls}">${v}</span></div>`,
    )
    .join('');

  if (seg.reading.kind === 'gauged') {
    const c = seg.reading.condition;
    const note =
      c > 0.8
        ? `Calibration ${pct(c)}. Reading is sound.`
        : c > 0.45
          ? `Calibration ${pct(c)}. Beginning to wander.`
          : `Calibration ${pct(c)}. This number is not the river.`;
    html +=
      `<div class="confidence"><div class="confidence__fill${
        c < 0.45 ? ' confidence__fill--poor' : ''
      }" style="width:${Math.max(0, c) * 100}%"></div></div>` +
      `<p class="act__note" style="margin-top:6px">${note}</p>`;
  }

  if (box.innerHTML !== html) box.innerHTML = html;
}

function segmentActions(
  s: GameState,
  o: ObservedState,
  seg: ObservedSegment,
  dispatch: Dispatch,
): ActSpec[] {
  const out: ActSpec[] = [];
  const i = seg.index;
  const coin = o.resources.coin;
  const trueSeg = s.segments[i];

  if (seg.cover === 'open' && E.hasUnlock(s, 'underbanks')) {
    const c = E.culvertCost(s);
    out.push({
      key: 'cover',
      label: 'Cover the span',
      detail: cost(c),
      note: seg.hasGauge
        ? 'Roofs the river. You keep the gauge; you lose the view.'
        : 'Roofs the river. Two building plots. You will not see the water again.',
      enabled: E.canAfford(s, c),
      cls: 'act act--grave',
      onClick: () => dispatch({ type: 'cover', index: i }),
    });
  }

  if (!seg.hasGauge) {
    const c = E.gaugeCost(s);
    out.push({
      key: 'gauge',
      label: 'Sink a gauge',
      detail: cost(c),
      note:
        seg.cover === 'open'
          ? 'Pointless while you can see the water — but cheap now, and it stays after covering.'
          : 'The only way to learn anything about this span.',
      enabled: E.canAfford(s, c),
      cls: 'act',
      onClick: () => dispatch({ type: 'gauge', index: i }),
    });
  } else if (seg.reading.kind === 'gauged' && seg.reading.condition < 0.995) {
    out.push({
      key: 'recal',
      label: 'Recalibrate',
      detail: `£${num(E.RECALIBRATE_COST)}`,
      note: 'Back to telling the truth.',
      enabled: coin >= E.RECALIBRATE_COST,
      cls: 'act',
      onClick: () => dispatch({ type: 'recalibrate', index: i }),
    });
  }

  const dredge = E.dredgeCost(trueSeg);
  out.push({
    key: 'dredge',
    label: 'Dredge',
    detail: `£${num(dredge)}`,
    note:
      seg.siltVisible === null
        ? 'A gang goes in blind. You will not know whether it was needed.'
        : 'Clears the bed and buys back some room.',
    enabled: coin >= dredge,
    cls: 'act',
    onClick: () => dispatch({ type: 'dredge', index: i }),
  });

  if (!seg.cellar) {
    out.push({
      key: 'cellar',
      label: 'Cut a cellar',
      detail: `£${num(E.EXCAVATE_COST)}`,
      note: `+${E.EXCAVATE_STONE_YIELD} stone now, then a steady yield and ${C.CELLAR_STORAGE} storage. Floods drown it.`,
      enabled: coin >= E.EXCAVATE_COST,
      cls: 'act',
      onClick: () => dispatch({ type: 'excavate', index: i }),
    });
  }

  if (seg.damage > 0.005) {
    const c = E.repairCost(trueSeg);
    out.push({
      key: 'repair',
      label: 'Make good',
      detail: `£${num(c)}`,
      note: '',
      enabled: coin >= c,
      cls: 'act',
      onClick: () => dispatch({ type: 'repair', index: i }),
    });
  }

  const upper = E.hasUnlock(s, 'upperbanks');
  const room = E.plotCapacity(trueSeg, upper) - seg.buildings.length;
  for (const kind of ['market', 'dwelling', 'hatworks'] as const) {
    const spec = E.BUILDINGS[kind];
    if (spec.requires && !E.hasUnlock(s, spec.requires)) continue;
    const c = E.buildingCost(s, kind);
    out.push({
      key: `build-${kind}`,
      label: spec.label,
      detail: cost(c),
      note: room > 0 ? spec.blurb : 'No room left on this span.',
      enabled: room > 0 && E.canAfford(s, c),
      cls: 'act',
      onClick: () => dispatch({ type: 'build', index: i, kind }),
    });
  }

  return out;
}

// --- Public works ----------------------------------------------------------

export function renderWorks(s: GameState, dispatch: Dispatch): void {
  const root = el('works');
  if (!root.dataset.built) {
    root.innerHTML =
      '<p class="works__head">Public works</p><div class="works__grid" id="works-grid"></div>';
    root.dataset.built = '1';
  }

  const specs: ActSpec[] = [];
  const covered = E.culvertedCount(s);

  for (const spec of E.UNLOCKS) {
    if (E.hasUnlock(s, spec.id)) continue;
    specs.push({
      key: `unlock-${spec.id}`,
      label: `<span class="work__name">${spec.label}</span>`,
      detail: '',
      note:
        `<span class="work__blurb">${spec.blurb}</span>` +
        `<span class="work__cost">${cost(spec)}${
          spec.culverted > 0 ? ` · ${covered}/${spec.culverted} spans covered` : ''
        }</span>`,
      enabled: covered >= spec.culverted && E.canAfford(s, spec),
      cls: 'work',
      onClick: () => dispatch({ type: 'unlock', id: spec.id }),
    });
  }

  const records = E.pendingRecords(s);
  if (records >= 1) {
    specs.push({
      key: 'records',
      label: `<span class="work__name">Lodge the surveyors' records</span>`,
      detail: '',
      note:
        '<span class="work__blurb">Tear the town down and start again. Everything ' +
        'built is lost. What was measured is kept: gauges hold calibration longer.' +
        `</span><span class="work__cost">+${records} record${records === 1 ? '' : 's'}</span>`,
      enabled: true,
      cls: 'work',
      onClick: () => {
        if (confirm(`Start again, keeping ${records} record(s)? Everything built is lost.`)) {
          dispatch({ type: 'commitRecords' });
        }
      },
    });
  }

  if (specs.length === 0) {
    specs.push({
      key: 'none',
      label: '<span class="work__name">Nothing further to open</span>',
      detail: '',
      note: '<span class="work__blurb">Keep the water where it belongs.</span>',
      enabled: false,
      cls: 'work',
      onClick: () => {},
    });
  }

  syncButtons(el('works-grid'), specs);
}

// --- Forecast --------------------------------------------------------------

export function renderForecast(o: ObservedState): void {
  const peak = Math.max(C.STORM_INTENSITY, ...o.catchment);
  // catchment[0] is furthest out; the last entry arrives in town next tick.
  const bars = o.catchment
    .map((mm, idx) => {
      const h = Math.max(3, (mm / peak) * 44);
      const imminent = idx === o.catchment.length - 1;
      const heavy = mm > C.CALM_INTENSITY * 1.6;
      const cls =
        'forecast__bar' +
        (imminent ? ' forecast__bar--imminent' : '') +
        (heavy ? ' forecast__bar--heavy' : '');
      return `<div class="${cls}" style="height:${h}px"></div>`;
    })
    .join('');

  const incoming = o.catchment.filter((m) => m > C.CALM_INTENSITY * 1.6).length;

  el('forecast').innerHTML =
    '<p class="forecast__head">Rain crossing the moors</p>' +
    `<div class="forecast__bars">${bars}</div>` +
    `<p class="forecast__foot">${
      incoming > 0
        ? `Heavy water ${incoming} step${incoming === 1 ? '' : 's'} out.`
        : 'Settled, for now.'
    } Rightmost arrives next.</p>`;
}

// --- Log -------------------------------------------------------------------

let lastLogKey = '';

export function renderLog(o: ObservedState): void {
  const head = o.events[0];
  const key = head ? `${head.tick}:${o.events.length}:${head.text}` : 'empty';
  if (key === lastLogKey) return;
  lastLogKey = key;

  el('log').innerHTML = o.events
    .slice(0, 24)
    .map(
      (e) =>
        `<li class="log__row log__row--${e.kind}">` +
        `<span class="log__tick">${String(
          Math.floor(e.tick / C.TICKS_PER_SECOND),
        ).padStart(4, '0')}s</span>` +
        `<span>${e.text}</span></li>`,
    )
    .join('');
}

// --- Speed -----------------------------------------------------------------

export function renderSpeed(current: number, onSet: (n: number) => void): void {
  const root = el('speed');
  if (!root.dataset.built) {
    for (const n of [0, 1, 2, 4]) {
      const b = document.createElement('button');
      b.className = 'speedbtn';
      b.dataset.speed = String(n);
      b.textContent = n === 0 ? 'Hold' : `×${n}`;
      b.addEventListener('click', () => onSet(n));
      root.appendChild(b);
    }
    root.dataset.built = '1';
  }
  for (const b of Array.from(root.children) as HTMLButtonElement[]) {
    b.setAttribute('aria-pressed', String(Number(b.dataset.speed) === current));
  }
}

export function setHint(text: string): void {
  el('hint').textContent = text;
}
