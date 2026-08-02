// Exercises the render layer headlessly. Catches wrong signatures, missing
// elements, non-finite geometry and API typos that would otherwise only show up
// as a blank canvas in the browser.
// node --experimental-strip-types src/test/render.test.ts

import { installDom, makeCtx, StubEl } from './harness.ts';

const reg = installDom();

const { apply, newGame } = await import('../core/actions.ts');
const { run } = await import('../core/sim.ts');
const { observe } = await import('../core/observe.ts');
const panels = await import('../shell/panels.ts');
const { draw, geometryFor, segmentAt } = await import('../shell/canvas.ts');
import type { GameState } from '../core/types.ts';
import type { Action } from '../core/actions.ts';

let passed = 0;
let failed = 0;

function check(name: string, fn: () => void) {
  try {
    fn();
    passed++;
    console.log(`  ok   ${name}`);
  } catch (e) {
    failed++;
    console.log(`  FAIL ${name} — ${(e as Error).message}`);
  }
}

const dispatch: (a: Action) => void = () => {};

/** Build a state that has reached the late game, so every branch is exercised. */
function developed(): GameState {
  let s = newGame(808);
  s = { ...s, resources: { coin: 1e6, hats: 400, stone: 1e5 } };
  s = apply(s, { type: 'unlock', id: 'underbanks' });
  for (let i = 0; i < 9; i++) s = apply(s, { type: 'cover', index: i });
  s = apply(s, { type: 'unlock', id: 'hatting' });
  s = apply(s, { type: 'unlock', id: 'upperbanks' });
  s = apply(s, { type: 'unlock', id: 'viaduct' });
  for (let i = 0; i < 12; i++) {
    s = apply(s, { type: 'excavate', index: i });
    if (i % 3 === 0) s = apply(s, { type: 'gauge', index: i });
    s = apply(s, { type: 'build', index: i, kind: 'dwelling' });
    s = apply(s, { type: 'build', index: i, kind: 'hatworks' });
    s = apply(s, { type: 'build', index: i, kind: 'market' });
  }
  return run(s, 2200);
}

const states: [string, GameState][] = [
  ['a fresh town', newGame(1)],
  ['an untouched river after a while', run(newGame(2), 900)],
  ['a fully developed town', developed()],
];

// --- Panels ----------------------------------------------------------------

for (const [label, s] of states) {
  console.log(`\npanels · ${label}`);
  const o = observe(s);

  check('ledger renders', () => {
    panels.renderLedger(o);
    const html = reg.get('ledger')!.innerHTML;
    if (!html.includes('Coin')) throw new Error('no coin cell');
    if (html.includes('undefined') || html.includes('NaN')) {
      throw new Error('ledger contains undefined/NaN');
    }
  });

  check('forecast renders', () => {
    panels.renderForecast(o);
    const html = reg.get('forecast')!.innerHTML;
    if (!html.includes('forecast__bar')) throw new Error('no bars');
    if (html.includes('NaN')) throw new Error('forecast contains NaN');
  });

  check('works render', () => {
    panels.renderWorks(s, dispatch);
    const grid = reg.get('works-grid');
    if (!grid) throw new Error('works-grid was never created');
    if (grid.children.length === 0) throw new Error('no work buttons');
  });

  check('empty inspector renders', () => {
    panels.renderInspector(s, o, null, dispatch);
    if (!reg.get('inspector')!.innerHTML.includes('The river')) {
      throw new Error('empty state missing');
    }
  });

  check('every span inspects without throwing', () => {
    for (let i = 0; i < o.segments.length; i++) {
      panels.renderInspector(s, o, i, dispatch);
      const acts = reg.get('insp-actions');
      if (!acts) throw new Error(`span ${i}: insp-actions missing`);
      if (acts.children.length === 0) throw new Error(`span ${i}: no actions`);
      const ro = reg.get('insp-readout')!;
      if (ro.innerHTML.includes('NaN') || ro.innerHTML.includes('undefined')) {
        throw new Error(`span ${i}: readout has NaN/undefined`);
      }
    }
  });

  check('log renders', () => {
    panels.renderLog(o);
  });
}

// --- Button patching -------------------------------------------------------

console.log('\nbutton identity');

check('buttons survive a re-render (clicks are not eaten)', () => {
  const s = developed();
  const o = observe(s);
  panels.renderInspector(s, o, 0, dispatch);
  const before = reg.get('insp-actions')!.children.slice();
  panels.renderInspector(s, o, 0, dispatch);
  const after = reg.get('insp-actions')!.children;
  if (before.length !== after.length) throw new Error('action count changed');
  for (let i = 0; i < before.length; i++) {
    if (before[i] !== after[i]) {
      throw new Error(`button ${i} was replaced instead of patched`);
    }
  }
});

check('buttons are rebuilt when the action set genuinely changes', () => {
  let s = newGame(5);
  s = { ...s, resources: { coin: 1e5, hats: 0, stone: 1e5 } };
  s = apply(s, { type: 'unlock', id: 'underbanks' });
  panels.renderInspector(s, observe(s), 0, dispatch);
  const openCount = reg.get('insp-actions')!.children.length;

  s = apply(s, { type: 'cover', index: 0 });
  panels.renderInspector(s, observe(s), 0, dispatch);
  const coveredCount = reg.get('insp-actions')!.children.length;

  if (openCount === coveredCount) {
    throw new Error('covering a span did not change the available actions');
  }
});

check('disabled state tracks affordability', () => {
  let s = newGame(6);
  s = { ...s, resources: { coin: 0, hats: 0, stone: 0 } };
  panels.renderInspector(s, observe(s), 0, dispatch);
  const anyEnabled = reg
    .get('insp-actions')!
    .children.some((c: StubEl) => c.disabled === false);
  if (anyEnabled) throw new Error('actions enabled with no money');
});

// --- Canvas ----------------------------------------------------------------

console.log('\ncanvas');

for (const [label, s] of states) {
  check(`draws ${label}`, () => {
    const { ctx, calls } = makeCtx();
    const g = geometryFor(900, 460);
    draw(ctx, observe(s), g, {
      selected: 3,
      hover: 7,
      time: 12.5,
      reducedMotion: false,
    });
    if (!calls.fillRect) throw new Error('nothing was drawn');
    if (!calls.fillText) throw new Error('no labels drawn');
  });
}

check('draws with reduced motion', () => {
  const { ctx } = makeCtx();
  draw(ctx, observe(developed()), geometryFor(900, 460), {
    selected: null,
    hover: null,
    time: 0,
    reducedMotion: true,
  });
});

check('draws at narrow mobile width', () => {
  const { ctx } = makeCtx();
  draw(ctx, observe(developed()), geometryFor(320, 200), {
    selected: 11,
    hover: null,
    time: 3,
    reducedMotion: false,
  });
});

check('hit testing maps x back to spans', () => {
  const g = geometryFor(900, 460);
  if (segmentAt(g, -50) !== null) throw new Error('left of canvas should miss');
  if (segmentAt(g, 5000) !== null) throw new Error('right of canvas should miss');
  const first = segmentAt(g, g.padX + 1);
  const last = segmentAt(g, g.padX + g.colW * 11.5);
  if (first !== 0) throw new Error(`expected span 0, got ${first}`);
  if (last !== 11) throw new Error(`expected span 11, got ${last}`);
});

check('every span is reachable by click', () => {
  const g = geometryFor(900, 460);
  const seen = new Set<number>();
  for (let x = g.padX; x < g.w - g.padX; x += 0.5) {
    const i = segmentAt(g, x);
    if (i !== null) seen.add(i);
  }
  if (seen.size !== 12) throw new Error(`only ${seen.size} spans reachable`);
});

console.log(`\n${passed} passed, ${failed} failed\n`);
process.exit(failed === 0 ? 0 : 1);
