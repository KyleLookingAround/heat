import { K_B_GAME, K_B_TRUE } from '../../sim/constants.ts';
import type { Game } from '../../sim/game.ts';
import { auditGroups } from '../../sim/ledger.ts';
import { el, panel, rows, show, slider, type SliderRef } from '../dom.ts';
import { entropy, joules, si, watts } from '../format.ts';

/**
 * The routing panel. Design doc §7: "Right: routing sliders with live
 * waste-heat readouts per channel." The readouts are the point — every
 * channel except Bank tells you, live, how much heat it is putting back into
 * the cold reservoir you are trying to keep cold.
 */
export function routingPanel(game: Game): {
  root: HTMLElement;
  update: () => void;
} {
  const p = panel('Power Routing', 'W_gross split');
  const banner = el('div', { class: 'banner' }, [
    el('b', { text: 'Everything except Bank costs you twice. ' }),
    document.createTextNode(
      'It spends gross output, and then it puts that output back into Tc as heat. That is the death spiral, and it is survivable.',
    ),
  ]);
  p.body.appendChild(banner);

  const ctl = game.state.controls;
  const set = (k: 'bank' | 'cool' | 'compute' | 'repair') => (v: number) => {
    ctl.routing[k] = v;
  };
  const s: Record<string, SliderRef> = {
    bank: slider('Bank', set('bank')),
    cool: slider('Cool', set('cool')),
    compute: slider('Compute', set('compute')),
    repair: slider('Repair', set('repair')),
  };
  for (const k of ['bank', 'cool', 'compute', 'repair'] as const) {
    s[k].input.value = String(ctl.routing[k]);
    p.body.appendChild(s[k].root);
  }

  const govBox = el('input', { type: 'checkbox' }) as HTMLInputElement;
  govBox.addEventListener('change', () => {
    ctl.governor = govBox.checked;
  });
  const govNote = el('div', {
    class: 'note',
    text:
      'The governor holds a cooling floor when Tc runs above its setpoint. It cannot chase a phase band or time a purge — it keeps you alive while you are away, it does not play for you.',
  });
  p.body.appendChild(el('label', { class: 'toggle' }, [govBox, el('span', { text: 'Governor' })]));
  p.body.appendChild(govNote);

  return {
    root: p.root,
    update() {
      const r = game.last;
      if (!r) return;
      const tot = r.pCool + r.pCompute + r.pRepair + r.pBank;
      const share = (x: number) => (tot > 0 ? ` · ${((x / tot) * 100).toFixed(0)}%` : '');
      s.bank.waste.textContent = `${watts(r.pBank)}${share(r.pBank)} · no waste`;
      s.bank.waste.className = 'waste';
      s.cool.waste.textContent = `${watts(r.pCool)} → rejects ${watts(r.qLift + r.pCool)} @ ${r.tRej.toFixed(0)} K`;
      s.cool.waste.className = r.pCool > 0 ? 'waste hot' : 'waste';
      s.compute.waste.textContent = `${watts(r.pCompute)} → ${watts(r.wasteCompute)} into Tc`;
      s.compute.waste.className = r.pCompute > 0 ? 'waste hot' : 'waste';
      s.repair.waste.textContent = `${watts(r.pRepair)} → ${watts(r.wasteRepair)} into Tc`;
      s.repair.waste.className = r.pRepair > 0 ? 'waste hot' : 'waste';
      if (govBox.checked !== game.state.controls.governor) govBox.checked = game.state.controls.governor;
    },
  };
}

/** Radiator allocation — the second routing decision (§3.6). */
export function radiatorPanel(game: Game): { root: HTMLElement; update: () => void } {
  const p = panel('Radiator Allocation', 'A_rad shared');
  const ctl = game.state.controls;
  const set = (k: 'condenser' | 'heatPump' | 'erasure') => (v: number) => {
    ctl.radiator[k] = v;
  };
  const s = {
    condenser: slider('Condenser', set('condenser')),
    heatPump: slider('Pump Rejection', set('heatPump')),
    erasure: slider('Erasure Plate', set('erasure')),
  };
  for (const k of ['condenser', 'heatPump', 'erasure'] as const) {
    s[k].input.value = String(ctl.radiator[k]);
    p.body.appendChild(s[k].root);
  }
  p.body.appendChild(
    el('div', {
      class: 'note',
      text:
        'Starve the pump of area and its rejection temperature climbs, which collapses the COP. Starve the erasure plate and the Landauer bill lands in Tc instead of going to sink.',
    }),
  );

  return {
    root: p.root,
    update() {
      const r = game.last;
      if (!r) return;
      const a = game.params.aRad;
      const norm = Math.max(1e-9, ctl.radiator.condenser + ctl.radiator.heatPump + ctl.radiator.erasure);
      s.condenser.waste.textContent = `${((a * ctl.radiator.condenser) / norm).toFixed(0)} m² · ${watts(r.qRad)}`;
      s.heatPump.waste.textContent = `${((a * ctl.radiator.heatPump) / norm).toFixed(0)} m² · T_rej ${r.tRej.toFixed(0)} K`;
      s.erasure.waste.textContent = `${((a * ctl.radiator.erasure) / norm).toFixed(0)} m²`;
    },
  };
}

/** The Demon: burst, saturate, purge, recover. */
export function demonPanel(game: Game): { root: HTMLElement; update: () => void } {
  const p = panel("Maxwell's Demon", 'information');
  const ctl = game.state.controls;
  const bypass = slider('Carnot Bypass', (v) => {
    ctl.demonBypass = v;
  });
  bypass.input.value = String(ctl.demonBypass);
  p.body.appendChild(bypass.root);

  const r = rows(
    ['Buffer', '—'],
    ['Sorting', '—'],
    ['Noise decay', '—'],
    ['Spent on bypass', '—'],
    ['η gained', '—'],
    ['Purge cost now', '—'],
  );
  p.body.appendChild(r.root);
  const purgeBtn = el('button', { class: 'danger', text: 'Purge Buffer' });
  purgeBtn.addEventListener('click', () => game.purge());
  p.body.appendChild(el('div', { class: 'btn-row' }, [purgeBtn]));
  p.body.appendChild(
    el('div', {
      class: 'note',
      text:
        'Sorting fills the buffer and costs continuous compute power. Spending bits lets η exceed Carnot — the deficit is repaid exactly, at a markup, in bits. Both the decay rate and the erasure bill scale with Tc, which is why the Demon is a cold-path weapon.',
    }),
  );

  return {
    root: p.root,
    update() {
      const t = game.last;
      if (!t) return;
      const info = game.state.buffers.info;
      const cap = game.params.infoCap;
      r.set(0, `${si(info, 2)}b / ${si(cap, 1)}b`, info > cap * 0.97 ? 'bad' : 'hi');
      r.set(1, `${si(t.bitsSorted / t.dt, 2)}b/s`);
      r.set(2, `${si(t.bitsDecayed / t.dt, 2)}b/s`, t.bitsDecayed > t.bitsSorted ? 'bad' : 'dim');
      r.set(3, `${si(t.bitsSpent / t.dt, 2)}b/s`);
      const gain = t.eta - t.etaBase;
      r.set(4, gain > 1e-6 ? `+${(gain * 100).toFixed(2)}%` : '—', gain > 1e-6 ? 'good' : 'dim');
      r.set(5, joules(info * K_B_GAME * game.state.reservoirs.Tc * Math.LN2));
      if (bypass.input.value !== String(ctl.demonBypass)) bypass.input.value = String(ctl.demonBypass);
    },
  };
}

/**
 * The entropy ledger. Design doc §7: "Bottom: the entropy ledger — a running
 * dS audit the player can actually inspect."
 *
 * This is the same accounting the test suite audits, rendered. If any line
 * here went negative the P0 gate would have failed, so it doubles as a
 * live assertion that the physics is still holding.
 */
export function ledgerPanel(game: Game): { root: HTMLElement; update: () => void } {
  const p = panel('Entropy Ledger', 'dS ≥ 0');
  const grid = el('div', { class: 'ledger-grid' });
  p.body.appendChild(grid);

  const values = new Map<string, HTMLElement>();
  for (const g of auditGroups(game.session)) {
    const v = el('span', { class: 'lv', text: '—' });
    values.set(g.id, v);
    grid.appendChild(
      el('div', { class: 'led' }, [
        el('span', { class: 'lk', text: g.label }),
        v,
        el('span', { class: 'law', text: g.law }),
      ]),
    );
  }
  const totalV = el('span', { class: 'lv', text: '—' });
  p.body.appendChild(el('div', { class: 'led total' }, [el('span', { class: 'lk', text: 'Total, this session' }), totalV]));

  p.body.appendChild(
    el('div', { class: 'note' }, [
      document.createTextNode('Erasure and bypass are priced with a scaled Boltzmann constant, '),
      el('code', { text: `k_B = ${K_B_GAME.toExponential(1)} J/K per bit` }),
      document.createTextNode(
        `, not the true ${K_B_TRUE.toExponential(3)} J/K. With the real value the entire Landauer system would vanish into rounding at this scale. It is a change of units, not of law: every term above uses the same constant, so the audit stays exact.`,
      ),
    ]),
  );

  return {
    root: p.root,
    update() {
      for (const g of auditGroups(game.session)) {
        const node = values.get(g.id);
        if (!node) continue;
        node.textContent = entropy(g.value);
        node.className = g.value < -1e-9 ? 'lv neg' : 'lv';
      }
      totalV.textContent = entropy(game.session.total);
    },
  };
}

/** Event log. Legible before fatal. */
export function logPanel(game: Game): { root: HTMLElement; update: () => void } {
  const p = panel('Annunciator');
  const list = el('div', { class: 'log' });
  p.body.appendChild(list);
  let seen = -1;
  return {
    root: p.root,
    update() {
      if (game.log.length === seen) return;
      seen = game.log.length;
      list.replaceChildren(
        ...game.log.map((e) =>
          el('div', { class: e.kind }, [
            el('span', { class: 't', text: fmtT(e.t) }),
            document.createTextNode(e.text),
          ]),
        ),
      );
    },
  };
}

function fmtT(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${String(m).padStart(3, '0')}:${String(s).padStart(2, '0')}`;
}

export { show };
