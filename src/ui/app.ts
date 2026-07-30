import { K_B, K_B_TRUE } from '../sim/constants.ts';
import { ARTIFACTS, endingText, headroom, SEED_EFFECTS, stored } from '../sim/curation.ts';
import { effectiveTc } from '../sim/engine.ts';
import { EPOCHS, MECHANIC_LABELS } from '../sim/epochs.ts';
import type { Game } from '../sim/game.ts';
import { capacity, freeCapacity, hawkingTemperature, lifetime } from '../sim/holes.ts';
import { levelOf, previewAdvance, SPENDS, spendCost } from '../sim/negentropy.ts';
import { clockSweep, gateProgress } from '../sim/state.ts';
import { DEMON_UNLOCK_WORK } from '../sim/tuning.ts';
import { available, costOf, tierOf, UPGRADES } from '../sim/upgrades.ts';
import { Clock, displayYears } from './canvas/clock.ts';
import {
  drawBuffer,
  Gauge,
  GradientColumn,
  Horizon,
  LandauerPlot,
  TwoNumbers,
} from './canvas/instruments.ts';
import { makeSurface } from './canvas/surface.ts';
import {
  bigButton,
  buyButton,
  card,
  el,
  modal,
  readouts,
  show,
  slider,
  type BuyRef,
  type ModalRef,
} from './controls.ts';
import { bits, duration, pct, sciText, signed, temperature } from './format.ts';
import { applyPalette } from './theme.ts';

/**
 * The interface. Mobile first: one column, everything reachable with a thumb,
 * instruments rather than tables.
 *
 * The structural rule from §0 is that panels are *deleted* as you advance, so
 * every section is registered against the mechanic it belongs to and hidden the
 * moment that mechanic is gone. Nothing is ever re-added except by paying
 * Negentropy for it, and then it says so.
 */
export class App {
  private readonly clock: Clock;
  private readonly gradient: GradientColumn;
  private readonly etaGauge: Gauge;
  private readonly twoNumbers: TwoNumbers;
  private readonly landauer: LandauerPlot;
  private readonly horizon: Horizon;
  private readonly bufferSurface: ReturnType<typeof makeSurface>;

  private readonly sections: Array<{ node: HTMLElement; visible: () => boolean }> = [];
  private readonly buys = new Map<string, BuyRef>();
  private readonly updaters: Array<() => void> = [];
  private readonly modalRef: ModalRef = modal();

  constructor(root: HTMLElement, private readonly game: Game) {
    const g = game;

    // ---- Clock: the hero, sticky at the top ----------------------------
    const clockWrap = el('div', { class: 'clock' });
    this.clock = new Clock(makeSurface(clockWrap, 3.4, { maxH: 132, minH: 84 }));
    const epochLine = el('div', { class: 'epoch-line' });
    root.appendChild(el('header', { class: 'masthead' }, [clockWrap, epochLine]));

    // ---- The two numbers -----------------------------------------------
    const headline = el('div', { class: 'headline' });
    const sVal = el('div', { class: 'hl-value accent' });
    const wVal = el('div', { class: 'hl-value' });
    const sRate = el('div', { class: 'hl-rate accent' });
    const wRate = el('div', { class: 'hl-rate' });
    headline.appendChild(
      el('div', { class: 'hl' }, [
        el('div', { class: 'hl-k', text: 'ENTROPY  S  ↑' }),
        sVal,
        sRate,
      ]),
    );
    headline.appendChild(
      el('div', { class: 'hl' }, [el('div', { class: 'hl-k', text: 'WORK  W' }), wVal, wRate]),
    );
    root.appendChild(headline);

    const chartWrap = el('div');
    this.twoNumbers = new TwoNumbers(makeSurface(chartWrap, 5.5, { maxH: 84, minH: 54 }));
    root.appendChild(chartWrap);
    this.updaters.push(() => {
      const c = g.state.currencies;
      const r = g.last;
      // Rates alongside the totals, because the direction is the whole point.
      const dS = r ? r.dS / Math.max(1e-9, r.dt) : 0;
      const dW = r ? r.dW / Math.max(1e-9, r.dt) : 0;
      sVal.textContent = sciText(c.S, 3);
      wVal.textContent = sciText(c.W, 3);
      sVal.title = `+${sciText(dS, 2)}/s`;
      wVal.title = `+${sciText(dW, 2)}/s`;
      sRate.textContent = `+${sciText(dS, 2)}/s`;
      wRate.textContent = `+${sciText(dW, 2)}/s`;
    });

    // ---- The gradient ---------------------------------------------------
    const gradCard = card('The Gradient', 'everything comes out of this');
    const gradWrap = el('div');
    this.gradient = new GradientColumn(makeSurface(gradWrap, 1.15, { maxH: 340, minH: 200 }));
    gradCard.body.appendChild(gradWrap);
    const gradRo = readouts('Carnot limit', 'Engine ε', 'Actual η', 'Your exhaust in Tc');
    gradCard.body.appendChild(gradRo.root);
    // Goes with the engines. Once there is nothing that can run on a gradient,
    // a panel showing you one is furniture, and §0 says the furniture leaves.
    this.addSection(gradCard.root, () => g.live.has('heatEngines'));
    root.appendChild(gradCard.root);
    this.updaters.push(() => {
      const r = g.last;
      const s = g.state;
      gradRo.set(0, r ? pct(r.etaCarnot, 2) : '—');
      gradRo.set(1, s.plant.epsilon.toFixed(4));
      gradRo.set(2, r ? pct(r.etaActual, 2) : '—', r && r.etaActual < 0.02 ? 'warn' : '');
      const poll = r?.pollution ?? 0;
      gradRo.set(3, temperature(poll), poll > s.reservoirs.Tc ? 'warn' : '');
    });

    // ---- Plant: the draw dial and the engine gauge ----------------------
    const plantCard = card('Plant', 'heat engines');
    const etaWrap = el('div');
    this.etaGauge = new Gauge(makeSurface(etaWrap, 2.1, { maxH: 130, minH: 96 }), 'η CARNOT', {
      redBelow: 0.2,
    });
    plantCard.body.appendChild(etaWrap);

    const drawSlider = slider('DRAW', g.state.plant.draw, (v) => {
      g.state.plant.draw = v;
    });
    plantCard.body.appendChild(drawSlider.root);
    plantCard.body.appendChild(
      el('p', {
        class: 'hint',
        text:
          'Draw below what the stars supply and the hot side builds. Draw above it and you are spending the gradient faster than anything is replacing it.',
      }),
    );
    const plantRo = readouts('Engines N', 'Throughput ×', 'Heat drawn', 'Fusion in', 'Hydrogen left');
    plantCard.body.appendChild(plantRo.root);
    this.addSection(plantCard.root, () => g.live.has('heatEngines'));
    root.appendChild(plantCard.root);
    this.updaters.push(() => {
      const r = g.last;
      const s = g.state;
      drawSlider.setReadout(pct(s.plant.draw, 0));
      plantRo.set(0, sciText(s.plant.N, 2));
      plantRo.set(1, sciText(s.plant.M, 2));
      plantRo.set(2, r ? `${sciText(r.dQ / Math.max(1e-9, r.dt), 2)}/s` : '—');
      plantRo.set(3, r ? `${sciText(r.fusion / Math.max(1e-9, r.dt), 2)}/s` : '—');
      plantRo.set(
        4,
        g.live.has('fusion') ? sciText(s.plant.hydrogen, 2) : 'gone',
        s.plant.hydrogen <= 0 ? 'warn' : '',
      );
    });

    // ---- Upgrades -------------------------------------------------------
    const upCard = card('Build', '');
    for (const u of UPGRADES) {
      const ref = buyButton(u.name, u.blurb, () => {
        g.buy(u.id);
      });
      this.buys.set(u.id, ref);
      upCard.body.appendChild(ref.root);
      // A purchase for a system you have not switched on yet is noise, and on a
      // phone it is noise you have to scroll past.
      this.addSection(ref.root, () => available(u, g.state, g.live) && this.unlocked(u.mechanic));
    }
    this.addSection(upCard.root, () =>
      UPGRADES.some((u) => available(u, g.state, g.live) && this.unlocked(u.mechanic)),
    );
    root.appendChild(upCard.root);
    this.updaters.push(() => {
      const W = g.state.currencies.W;
      for (const u of UPGRADES) {
        const ref = this.buys.get(u.id);
        if (!ref) continue;
        const tier = tierOf(g.state, u.id);
        const maxed = u.max !== null && tier >= u.max;
        const cost = costOf(u, tier);
        ref.update({
          cost: maxed ? '—' : sciText(cost, 2),
          tier: maxed ? `TIER ${tier} · MAX` : `TIER ${tier}`,
          affordable: W >= cost,
          maxed,
        });
      }
    });

    // ---- Demon ----------------------------------------------------------
    const demonCard = card("Maxwell's Demon", 'restores gradient, still loses');
    this.bufferSurface = makeSurface(demonCard.body, 9, { maxH: 42, minH: 34 });
    const landauerWrap = el('div');
    this.landauer = new LandauerPlot(makeSurface(landauerWrap, 2.2, { maxH: 150, minH: 110 }));
    demonCard.body.appendChild(landauerWrap);
    const demonRo = readouts('Phase', 'Sorting σ', 'Heat restored', 'λ overhead', 'Wipe stalls for');
    demonCard.body.appendChild(demonRo.root);
    const demonOn = bigButton('BRING THE DEMON ONLINE', 'go', () => g.enableDemon());
    demonCard.body.appendChild(demonOn);
    this.addSection(demonCard.root, () => g.live.has('demon') && g.demonUnlocked);
    this.addSection(demonOn, () => !g.state.demon.enabled);
    root.appendChild(demonCard.root);
    this.updaters.push(() => {
      const s = g.state;
      const r = g.last;
      const d = s.demon;
      demonOn.textContent = `BRING THE DEMON ONLINE — ${sciText(DEMON_UNLOCK_WORK, 2)} W`;
      demonOn.disabled = s.currencies.W < DEMON_UNLOCK_WORK;
      demonRo.set(0, d.enabled ? d.phase : 'offline', d.phase === 'erasing' ? 'warn' : '');
      demonRo.set(1, `${sciText(d.sigma, 2)} b/s`);
      demonRo.set(2, r ? `${sciText(r.demonHeat / Math.max(1e-9, r.dt), 2)}/s` : '—');
      demonRo.set(3, d.lambda === 0 ? 'AT THE LIMIT' : d.lambda.toFixed(4), d.lambda === 0 ? 'good' : '');
      demonRo.set(4, duration(d.omegaRate > 0 ? d.capacity / d.omegaRate : Infinity));
    });

    // ---- Black hole -----------------------------------------------------
    const holeCard = card('The Horizon', 'entropy bank');
    const horizonWrap = el('div');
    this.horizon = new Horizon(makeSurface(horizonWrap, 1.5, { maxH: 200, minH: 150 }));
    holeCard.body.appendChild(horizonWrap);
    const infallSlider = slider('INFALL', g.state.plant.infall, (v) => {
      g.state.plant.infall = v;
    });
    holeCard.body.appendChild(infallSlider.root);
    const bankBtn = bigButton('BANK ALL LOCAL ENTROPY', '', () => {
      const moved = g.depositFraction(1);
      if (moved > 0) g.push(`Banked ${sciText(moved, 2)} behind the horizon.`, 'gain');
    });
    const feedBtn = bigButton('FEED 25% OF WORK AS MASS', '', () => {
      g.feedFraction(0.25);
    });
    holeCard.body.appendChild(bankBtn);
    holeCard.body.appendChild(feedBtn);
    const holeRo = readouts(
      'Mass M',
      'Capacity S ∝ M²',
      'Free capacity',
      'Local entropy S_loc',
      'Matter outside',
      'Hawking T ∝ 1/M',
      'Evaporates in',
    );
    holeCard.body.appendChild(holeRo.root);
    holeCard.body.appendChild(
      el('p', {
        class: 'hint',
        text:
          'Banking removes entropy from your environment so the sink cools and efficiency recovers — but lifetime S is untouched. Nothing is undone. A small hole is a liability: as it shrinks it hands everything back.',
      }),
    );
    this.addSection(holeCard.root, () => g.live.has('holes') && g.holeUnlocked);
    this.addSection(infallSlider.root, () => g.state.plant.matter > 0);
    root.appendChild(holeCard.root);
    this.updaters.push(() => {
      const s = g.state;
      infallSlider.setReadout(pct(s.plant.infall, 0));
      holeRo.set(0, sciText(s.hole.M, 2));
      holeRo.set(1, sciText(capacity(s.hole), 2));
      holeRo.set(2, sciText(freeCapacity(s.hole), 2), freeCapacity(s.hole) <= 0 ? 'warn' : '');
      holeRo.set(3, sciText(s.currencies.S_loc, 2), (g.last?.pollution ?? 0) > s.reservoirs.Tc ? 'warn' : '');
      holeRo.set(4, sciText(s.plant.matter, 2));
      holeRo.set(5, s.hole.M > 0 ? temperature(hawkingTemperature(s.hole)) : '—');
      holeRo.set(6, s.hole.M > 0 ? duration(lifetime(s.hole)) : '—');
      bankBtn.disabled = s.currencies.S_loc <= 0 || freeCapacity(s.hole) <= 0;
      feedBtn.disabled = s.currencies.W <= 0;
    });

    // ---- Curation, Epoch 4 ---------------------------------------------
    const curCard = card('Curation', 'the only verb is forget');
    const curRo = readouts('Bit budget', 'Stored', 'Headroom', 'Proton decay');
    curCard.body.appendChild(curRo.root);
    const artifactList = el('div', { class: 'artifacts' });
    curCard.body.appendChild(artifactList);
    const forgetRefs = new Map<string, HTMLButtonElement>();
    for (const a of ARTIFACTS) {
      const btn = el('button', { class: 'forget', type: 'button' }, [
        el('span', { class: 'buy-main' }, [
          el('span', { class: 'buy-name', text: a.name }),
          el('span', { class: 'buy-blurb', text: a.cost }),
        ]),
        el('span', { class: 'buy-right' }, [
          el('span', { class: 'buy-cost', text: `${bits(a.bits)} b` }),
          el('span', { class: 'buy-tier', text: 'FORGET' }),
        ]),
      ]) as HTMLButtonElement;
      btn.addEventListener('click', () => g.forgetArtifact(a.id));
      forgetRefs.set(a.id, btn);
      artifactList.appendChild(btn);
    }
    curCard.body.appendChild(
      el('p', {
        class: 'hint',
        text:
          'Proton decay shrinks the budget forever. When it can no longer hold what you are keeping, something has to go, and it goes permanently. What occupies the last of the budget decides how this ends.',
      }),
    );
    this.addSection(curCard.root, () => g.live.has('curation'));
    root.appendChild(curCard.root);
    this.updaters.push(() => {
      const s = g.state;
      const r = g.last;
      curRo.set(0, `${bits(s.curation.budget)} b`);
      curRo.set(1, `${bits(stored(s))} b`);
      const hr = headroom(s);
      curRo.set(2, `${hr < 0 ? '−' : ''}${bits(Math.abs(hr))} b`, hr < 0 ? 'warn' : 'good');
      curRo.set(3, r ? `${sciText(r.bitsDecayed / Math.max(1e-9, r.dt), 2)} b/s` : '—');
      for (const a of ARTIFACTS) {
        const btn = forgetRefs.get(a.id);
        if (!btn) continue;
        const kept = s.curation.kept.includes(a.id);
        btn.disabled = !kept;
        btn.classList.toggle('gone', !kept);
      }
    });

    // ---- Negentropy -----------------------------------------------------
    const omegaCard = card('Negentropy', 'preserved information');
    const omegaRefs = new Map<string, BuyRef>();
    for (const sp of SPENDS) {
      const ref = buyButton(sp.name, sp.blurb, () => g.buyOmega(sp.id));
      omegaRefs.set(sp.id, ref);
      omegaCard.body.appendChild(ref.root);
    }
    this.addSection(omegaCard.root, () => g.state.currencies.omega > 0 || g.state.progress.epoch > 1);
    root.appendChild(omegaCard.root);
    this.updaters.push(() => {
      const s = g.state;
      omegaCard.title.textContent = `${Math.floor(s.currencies.omega)} Ω`;
      for (const sp of SPENDS) {
        const ref = omegaRefs.get(sp.id);
        if (!ref) continue;
        const lv = levelOf(s, sp.id);
        const maxed = sp.max !== null && lv >= sp.max;
        const cost = spendCost(sp, lv);
        ref.update({
          cost: maxed ? '—' : `${cost} Ω`,
          tier: maxed ? `LV ${lv} · MAX` : `LV ${lv}`,
          affordable: s.currencies.omega >= cost,
          maxed,
        });
      }
    });

    // ---- Advance --------------------------------------------------------
    const advCard = card('Advance', 'there is no way back');
    const advNote = el('p', { class: 'hint' });
    const advBar = el('div', { class: 'gate' });
    const advFill = el('div', { class: 'gate-fill' });
    advBar.appendChild(advFill);
    const advBtn = bigButton('ADVANCE', 'danger', () => this.confirmAdvance());
    advCard.body.appendChild(advBar);
    advCard.body.appendChild(advNote);
    advCard.body.appendChild(advBtn);
    root.appendChild(advCard.root);
    this.updaters.push(() => {
      const p = previewAdvance(g.state);
      const prog = gateProgress(g.state);
      advFill.style.width = `${Math.min(100, prog * 100)}%`;
      advBtn.disabled = !p.available;
      if (p.to === null) {
        advNote.textContent = 'This is the last epoch. Nothing follows it.';
        advBtn.textContent = 'THE END OF TIME';
      } else {
        advBtn.textContent = `ADVANCE TO ${EPOCHS[p.to].name.toUpperCase()}`;
        advNote.textContent = p.available
          ? `Ready. +${p.omegaGain} Ω, and ${p.losing.length} mechanics are deleted.`
          : p.reason;
      }
    });

    // ---- Log ------------------------------------------------------------
    const logCard = card('Log', '');
    const logList = el('div', { class: 'log' });
    logCard.body.appendChild(logList);
    root.appendChild(logCard.root);
    let logLen = -1;
    this.updaters.push(() => {
      if (g.log.length === logLen) return;
      logLen = g.log.length;
      logList.replaceChildren(
        ...g.log.slice(0, 14).map((e) => el('div', { class: `log-${e.kind}`, text: e.text })),
      );
    });

    // ---- Footer ---------------------------------------------------------
    root.appendChild(
      el('footer', {}, [
        el('p', {
          text: `Erasure and sorting are priced with a scaled Boltzmann constant, k = ${K_B}, not the true ${K_B_TRUE.toExponential(3)}. With the real value the entire Landauer system would round to nothing at this scale. It is a change of units, not of law.`,
        }),
      ]),
    );

    root.appendChild(this.modalRef.root);
    applyPalette(g.state.progress.epoch, true);
    this.showOffline();
  }

  /** Whether a mechanic's own gate has been passed, beyond merely existing. */
  private unlocked(m: import('../sim/types.ts').MechanicId): boolean {
    if (m === 'demon') return this.game.state.demon.enabled;
    if (m === 'holes') return this.game.holeUnlocked;
    return true;
  }

  private addSection(node: HTMLElement, visible: () => boolean): void {
    this.sections.push({ node, visible });
  }

  /** §6 — a cold instrument readout. Deltas only, no judgement. */
  private showOffline(): void {
    const o = this.game.offline;
    if (!o) return;
    this.modalRef.open({
      kind: 'offline',
      title: 'While you were away',
      body: [
        el('div', { class: 'absence' }, [
          row('ABSENCE', duration(o.absence)),
          row('GRADIENT', pct(o.gradientDelta, 1)),
          row('ENTROPY', signed(o.entropyGained, 2)),
          row('EPOCH THRESHOLD', `${pct(o.thresholdBefore, 1)} → ${pct(o.thresholdAfter, 1)}`),
        ]),
      ],
      actions: [bigButton('RESUME', '', () => this.modalRef.close())],
    });
  }

  private confirmAdvance(): void {
    const p = previewAdvance(this.game.state);
    if (!p.available || p.to === null) return;
    const e = EPOCHS[p.to];
    this.modalRef.open({
      kind: 'advance',
      title: `Advance to ${e.name}`,
      body: [
        el('p', { class: 'modal-lead', text: e.epitaph }),
        el('p', { text: `You will gain ${p.omegaGain} Ω. You will lose, permanently:` }),
        el(
          'ul',
          { class: 'losing' },
          e.removes.map((m) => el('li', { text: MECHANIC_LABELS[m] })),
        ),
        el('p', { class: 'hint', text: 'There is no prestige for a better run. There is only forward.' }),
      ],
      actions: [
        bigButton('NOT YET', '', () => this.modalRef.close()),
        bigButton('ADVANCE', 'danger', () => {
          this.game.advance();
          this.modalRef.close();
        }),
      ],
    });
  }

  private showLandauer(): void {
    this.modalRef.open({
      kind: 'landauer',
      title: 'λ = 0',
      body: [
        el('p', { class: 'modal-lead', text: 'The overhead is gone. The cost is not.' }),
        el('p', {
          text:
            'Erasing one bit at temperature Tc requires k·Tc·ln2 of energy, and dumps k·ln2 of entropy. Not because the hardware is imperfect — because forgetting is a physical act and that is what it costs.',
        }),
        el('p', { text: 'There is no further upgrade. There is no further upgrade to buy.' }),
      ],
      actions: [bigButton('UNDERSTOOD', '', () => this.game.dismiss())],
    });
  }

  private showEnding(): void {
    const s = this.game.state;
    const ending = s.curation.ending!;
    this.modalRef.open({
      kind: 'ending',
      title: ending,
      body: [
        el('p', { class: 'modal-lead', text: endingText(ending) }),
        el('p', { class: 'hint', text: `Carried into the next universe: ${SEED_EFFECTS[ending] ?? '—'}` }),
      ],
      actions: [
        bigButton('BEGIN AGAIN', 'go', () => {
          this.game.newUniverse();
          this.modalRef.close();
          applyPalette(this.game.state.progress.epoch, true);
        }),
      ],
    });
  }

  /** One render pass. `dt` is real seconds since the previous frame. */
  render(dt: number): void {
    const g = this.game;
    const s = g.state;
    const epoch = s.progress.epoch;
    applyPalette(epoch);

    // Interrupts: the beats that stop play (§3.1, §5.1, §7.1).
    if (g.interrupt === 'landauer' && !this.modalRef.isOpen) this.showLandauer();
    if (g.interrupt === 'ending' && !this.modalRef.isOpen) this.showEnding();

    const TcEff = effectiveTc(s);
    this.clock.draw(epoch, displayYears(epoch, s.progress.clock, clockSweep(s)));
    this.gradient.draw(epoch, s.reservoirs.Th, s.reservoirs.Tc, TcEff);
    this.twoNumbers.draw(epoch, g.hS, g.hW);

    if (g.live.has('heatEngines')) {
      const eta = g.last?.etaCarnot ?? 0;
      this.etaGauge.draw(epoch, eta, pct(eta, 1), dt);
    }
    if (g.live.has('demon') && g.demonUnlocked) {
      drawBuffer(this.bufferSurface, epoch, s.demon.bits, s.demon.capacity, s.demon.phase === 'erasing');
      this.landauer.draw(epoch, s.demon.lambda, TcEff, s.demon.capacity);
    }
    if (g.live.has('holes') && g.holeUnlocked) {
      this.horizon.draw(epoch, s.hole, s.plant.matter);
    }

    for (const sec of this.sections) show(sec.node, sec.visible());
    for (const u of this.updaters) u();

    const eDef = EPOCHS[epoch];
    document.title = `${eDef.name} — The Last Gradient`;
    this.epochText(eDef.name, s);
  }

  private lastEpochText = '';
  private epochText(name: string, s: import('../sim/types.ts').GameState): void {
    const node = document.querySelector('.epoch-line');
    if (!node) return;
    const removed = s.progress.removed.length;
    const text = `EPOCH ${s.progress.epoch} · ${name.toUpperCase()}${removed ? ` · ${removed} MECHANICS DELETED` : ''}${s.progress.universes ? ` · UNIVERSE ${s.progress.universes + 1}` : ''}`;
    if (text !== this.lastEpochText) {
      node.textContent = text;
      this.lastEpochText = text;
    }
  }
}

function row(k: string, v: string): HTMLElement {
  return el('div', { class: 'ro' }, [
    el('span', { class: 'ro-k', text: k }),
    el('span', { class: 'ro-v', text: v }),
  ]);
}
