import { FLUIDS, FLUID_ORDER } from '../../sim/fluids.ts';
import type { Game } from '../../sim/game.ts';
import { SINKS } from '../../sim/params.ts';
import { previewRecurrence, previewScram } from '../../sim/prestige.ts';
import { NEGENTROPY_TREE, STRUCTURE_TREE, treeCost } from '../../sim/trees.ts';
import { UPGRADES, canSee, upgradeCost, type Panel } from '../../sim/upgrades.ts';
import { el, panel, show } from '../dom.ts';
import { duration, joules, si } from '../format.ts';

const TABS: Array<[Panel, string, number]> = [
  ['plant', 'Plant', 1],
  ['thermal', 'Thermal', 2],
  ['information', 'Info', 3],
  ['material', 'Material', 3],
];

/** Work-purchased upgrades, tabbed so Act I shows exactly one tab. */
export function upgradePanel(game: Game): { root: HTMLElement; update: () => void } {
  const p = panel('Plant Upgrades', '');
  let tab: Panel = 'plant';

  const tabBar = el('div', { class: 'tabs' });
  const tabBtns = new Map<Panel, HTMLButtonElement>();
  for (const [id, name] of TABS) {
    const b = el('button', { text: name }) as HTMLButtonElement;
    b.addEventListener('click', () => {
      tab = id;
      rebuild();
    });
    tabBtns.set(id, b);
    tabBar.appendChild(b);
  }
  p.body.appendChild(tabBar);

  const list = el('div');
  p.body.appendChild(list);

  const buttons = new Map<string, { btn: HTMLButtonElement; cost: HTMLElement; lvl: HTMLElement }>();

  function rebuild(): void {
    buttons.clear();
    const items = UPGRADES.filter((u) => u.panel === tab && canSee(u, game.state));
    list.replaceChildren(
      ...items.map((u) => {
        const lvl = el('span', { class: 'lv', text: '' });
        const cost = el('span', { class: 'cs', text: '' });
        const btn = el('button', { class: 'buy' }, [
          el('span', { class: 'nm', text: u.name }),
          cost,
          lvl,
          el('span', { class: 'bl', text: u.blurb }),
        ]) as HTMLButtonElement;
        btn.addEventListener('click', () => {
          if (game.buy(u.id)) refresh();
        });
        buttons.set(u.id, { btn, cost, lvl });
        return btn;
      }),
    );
    if (items.length === 0) {
      list.appendChild(el('div', { class: 'note', text: 'Nothing on this bench yet.' }));
    }
    for (const [id, b] of tabBtns) b.className = id === tab ? 'sel' : '';
    refresh();
  }

  function refresh(): void {
    const work = game.state.buffers.work;
    for (const [id, ref] of buttons) {
      const u = UPGRADES.find((x) => x.id === id);
      if (!u) continue;
      const level = game.state.upgrades[id] ?? 0;
      const maxed = level >= u.max;
      const c = upgradeCost(u, level);
      ref.lvl.textContent = maxed ? `LV ${level} · MAX` : `LV ${level}`;
      ref.cost.textContent = maxed ? '—' : joules(c);
      ref.btn.disabled = maxed || work < c;
    }
  }

  let lastAct = 0;
  let lastCount = 0;
  rebuild();

  return {
    root: p.root,
    update() {
      const act = game.state.progress.act;
      const visible = UPGRADES.filter((u) => canSee(u, game.state)).length;
      if (act !== lastAct || visible !== lastCount) {
        lastAct = act;
        lastCount = visible;
        for (const [id, name, minAct] of TABS) {
          show(tabBtns.get(id)!, act >= minAct);
          void name;
        }
        if (act < TABS.find(([t]) => t === tab)![2]) tab = 'plant';
        rebuild();
      }
      p.sub.textContent = joules(game.state.buffers.work);
      refresh();
    },
  };
}

/** Scram, the Negentropy tree, the sink ladder, fluids, and Recurrence. */
export function prestigePanel(game: Game): { root: HTMLElement; update: () => void } {
  const p = panel('Prestige', '');

  // --- Scram ---
  const scramInfo = el('div', { class: 'banner' });
  const scramBtn = el('button', { class: 'danger', text: 'Scram' }) as HTMLButtonElement;
  scramBtn.addEventListener('click', () => game.doScram());
  const ventBtn = el('button', { class: 'danger', text: 'Emergency Vent' }) as HTMLButtonElement;
  ventBtn.addEventListener('click', () => game.vent());
  p.body.appendChild(el('div', { class: 'btn-row' }, [ventBtn, scramBtn]));
  p.body.appendChild(scramInfo);

  // --- Sink ladder ---
  const sinkWrap = el('div');
  const sinkBtn = el('button', { text: '' }) as HTMLButtonElement;
  sinkBtn.addEventListener('click', () => game.climb());
  sinkWrap.appendChild(el('div', { class: 'branch', text: 'Heat Sink' }));
  sinkWrap.appendChild(sinkBtn);
  p.body.appendChild(sinkWrap);

  // --- Fluids ---
  const fluidWrap = el('div');
  fluidWrap.appendChild(el('div', { class: 'branch', text: 'Working Fluid' }));
  const fluidRow = el('div', { class: 'fluid-row' });
  const fluidBtns = new Map<string, HTMLButtonElement>();
  for (const id of FLUID_ORDER) {
    const f = FLUIDS[id];
    const b = el('button', { class: 'fluid' }, [
      el('span', { text: f.name }),
      el('small', { text: `${f.ThMin}–${f.ThMax} K` }),
    ]) as HTMLButtonElement;
    b.title = f.character;
    b.addEventListener('click', () => game.swap(id));
    fluidBtns.set(id, b);
    fluidRow.appendChild(b);
  }
  fluidWrap.appendChild(fluidRow);
  const changeNote = el('div', { class: 'note', text: '' });
  fluidWrap.appendChild(changeNote);
  p.body.appendChild(fluidWrap);

  // --- Negentropy tree ---
  const treeWrap = el('div');
  p.body.appendChild(treeWrap);
  const nodeRefs = new Map<string, { btn: HTMLButtonElement; cost: HTMLElement }>();
  for (const branch of ['remediation', 'efficiency', 'throughput', 'information'] as const) {
    treeWrap.appendChild(el('div', { class: 'branch', text: branch }));
    for (const n of NEGENTROPY_TREE.filter((x) => x.branch === branch)) {
      const cost = el('span', { class: 'cs', text: '' });
      const btn = el('button', { class: `node ${branch}` }, [
        el('span', { class: 'nm', text: n.name }),
        cost,
        el('span', { class: 'bl', text: n.blurb }),
      ]) as HTMLButtonElement;
      btn.addEventListener('click', () => game.buyNode(n.id));
      nodeRefs.set(n.id, { btn, cost });
      treeWrap.appendChild(btn);
    }
  }

  // --- Recurrence ---
  const recWrap = el('div');
  recWrap.appendChild(el('div', { class: 'branch', text: 'Recurrence' }));
  const recInfo = el('div', { class: 'banner alarm' });
  const recBtn = el('button', { class: 'danger', text: 'Let It Reach Heat Death' }) as HTMLButtonElement;
  recBtn.addEventListener('click', () => game.doRecurrence());
  recWrap.appendChild(recInfo);
  recWrap.appendChild(recBtn);
  const structWrap = el('div');
  recWrap.appendChild(structWrap);
  const structRefs = new Map<string, { btn: HTMLButtonElement; cost: HTMLElement }>();
  for (const n of STRUCTURE_TREE) {
    const cost = el('span', { class: 'cs', text: '' });
    const btn = el('button', { class: 'node' }, [
      el('span', { class: 'nm', text: n.name }),
      cost,
      el('span', { class: 'bl', text: n.blurb }),
    ]) as HTMLButtonElement;
    btn.addEventListener('click', () => game.buyStructureNode(n.id));
    structRefs.set(n.id, { btn, cost });
    structWrap.appendChild(btn);
  }
  p.body.appendChild(recWrap);

  return {
    root: p.root,
    update() {
      const s = game.state;
      const act = s.progress.act;
      const prev = previewScram(s);

      p.sub.textContent = `${s.progress.negentropy} N · ${s.progress.structure} S`;
      scramBtn.disabled = !prev.available;
      scramInfo.replaceChildren(
        el('b', { text: prev.available ? `+${prev.negentropy} Negentropy` : 'Scram unavailable' }),
        document.createTextNode(
          prev.available
            ? ` — and T_amb rises ${prev.ambRise.toFixed(3)} K to ${(s.reservoirs.Tamb + prev.ambRise).toFixed(2)} K. The ratchet only turns one way unless you buy it back.`
            : ` — ${prev.reason}`,
        ),
      );

      show(sinkWrap, act >= 4);
      const next = s.progress.sinkTier + 1;
      if (next <= 3) {
        const spec = SINKS[next as 1 | 2 | 3];
        sinkBtn.textContent = `${spec.name} — ${joules(spec.cost)}`;
        sinkBtn.disabled = act < 4 || s.buffers.work < spec.cost;
      } else {
        sinkBtn.textContent = 'Deep Space — at the CMB floor';
        sinkBtn.disabled = true;
      }

      show(fluidWrap, act >= 3);
      for (const [id, b] of fluidBtns) {
        const f = FLUIDS[id as keyof typeof FLUIDS];
        b.className = `fluid${s.progress.fluid === id ? ' sel' : ''}`;
        b.disabled = act < f.unlockAct || s.progress.fluid === id || s.progress.changeover > 0;
      }
      changeNote.textContent =
        s.progress.changeover > 0
          ? `Draining and refilling — ${duration(s.progress.changeover)} of no output.`
          : 'Swapping drains the loop. The hot/cold axis is a commitment, not a slider.';

      show(treeWrap, act >= 4 || s.progress.negentropy > 0);
      for (const [id, ref] of nodeRefs) {
        const n = NEGENTROPY_TREE.find((x) => x.id === id)!;
        const lv = s.negentropyTree[id] ?? 0;
        const maxed = lv >= n.max;
        const c = treeCost(n, lv);
        ref.cost.textContent = maxed ? `LV ${lv} · MAX` : `${c} N · LV ${lv}`;
        ref.btn.disabled = maxed || s.progress.negentropy < c;
      }

      const rec = previewRecurrence(s);
      show(recWrap, act >= 5 || s.progress.structure > 0 || s.progress.recurrences > 0);
      recBtn.disabled = !rec.available;
      recInfo.replaceChildren(
        el('b', { text: rec.available ? `+${rec.structure} Structure` : 'Not yet' }),
        document.createTextNode(
          rec.available
            ? ' — everything equalises, T_amb resets, and the Negentropy tree is gone. You keep Structure.'
            : ` — ${rec.reason}`,
        ),
      );
      show(structWrap, s.progress.structure > 0 || s.progress.recurrences > 0);
      for (const [id, ref] of structRefs) {
        const n = STRUCTURE_TREE.find((x) => x.id === id)!;
        const lv = s.structureTree[id] ?? 0;
        const maxed = lv >= n.max;
        ref.cost.textContent = maxed ? `LV ${lv} · MAX` : `${n.cost} S · LV ${lv}`;
        ref.btn.disabled = maxed || s.progress.structure < n.cost;
      }
      void si;
    },
  };
}
