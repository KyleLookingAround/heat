import { T_AMB_BASE, T_CMB } from '../sim/constants.ts';
import type { Game } from '../sim/game.ts';
import { SINKS } from '../sim/params.ts';
import { CycleDiagram } from './canvas/cycle.ts';
import { Gauge } from './canvas/gauge.ts';
import { Scope } from './canvas/scope.ts';
import { drawSeven, sevenWidth } from './canvas/seven.ts';
import { frame, makeSurface, type Surface } from './canvas/surface.ts';
import { el, panel, rows, show, slider } from './dom.ts';
import { clock, duration, joules, pct, si, temp, watts } from './format.ts';
import { demonPanel, ledgerPanel, logPanel, radiatorPanel, routingPanel } from './panels/controls.ts';
import { prestigePanel, upgradePanel } from './panels/progression.ts';

const ACT_NAMES = ['', 'Steam', 'Parasitics', 'Divergence', 'The Sink Ladder', 'The CMB Floor', 'Recurrence'];

interface LampRef {
  root: HTMLElement;
  act: number;
  set: (on: boolean) => void;
}

/**
 * An annunciator lamp. Each one carries the act it becomes meaningful in —
 * a lamp for a system you have not unlocked yet is noise, and Act I is meant
 * to be almost too simple (§8, complexity cliff).
 */
function lamp(label: string, colour: string, act: number): LampRef {
  const bulb = el('div', { class: 'bulb' });
  const root = el('div', { class: 'lamp' }, [bulb, el('span', { text: label })]);
  root.style.setProperty('--c', colour);
  let state = false;
  return {
    root,
    act,
    set(on) {
      if (on === state) return;
      state = on;
      root.className = on ? 'lamp on' : 'lamp';
    },
  };
}

export class App {
  private readonly ambient: Surface;
  private readonly gaugeSurface: Surface;
  private readonly cycle: CycleDiagram;
  private readonly scope: Scope;
  private readonly gauges: Record<string, Gauge>;
  private readonly parts: Array<{ update: () => void }> = [];
  private readonly lamps: Record<string, LampRef>;
  private readonly plantRows: ReturnType<typeof rows>;
  private readonly cycleRows: ReturnType<typeof rows>;
  private readonly statusRows: ReturnType<typeof rows>;
  private readonly routingSection: HTMLElement;
  private readonly radiatorSection: HTMLElement;
  private readonly demonSection: HTMLElement;
  private readonly scopeSection: HTMLElement;
  private readonly ledgerSection: HTMLElement;
  private readonly actLabel: HTMLElement;
  private readonly burnInput: HTMLInputElement;
  private readonly burnWaste: HTMLElement;

  constructor(root: HTMLElement, private readonly game: Game) {
    // ---- Masthead -------------------------------------------------------
    const ambWrap = el('div', { class: 'ambient' });
    this.ambient = makeSurface(ambWrap, 3.05, 108);
    const drift = el('div', { class: 'drift flat', text: '' });
    const ambPanel = el('div', {}, [el('div', { class: 'cap', text: 'Ambient Temperature' }), ambWrap, drift]);

    this.actLabel = el('span', { text: 'Act I · Steam' });
    this.lamps = {
      net: lamp('W_net < 0', 'var(--lamp-red)', 1),
      stack: lamp('Stack Loss', 'var(--lamp-amber)', 1),
      starved: lamp('Fuel Starved', 'var(--lamp-amber)', 1),
      spiral: lamp('Spiral', 'var(--lamp-red)', 2),
      dead: lamp('Dead Zone', 'var(--lamp-cyan)', 2),
      band: lamp('Latent Band', 'var(--lamp-green)', 3),
      integrity: lamp('Integrity', 'var(--lamp-amber)', 3),
      demon: lamp('Buffer Saturated', 'var(--lamp-cyan)', 3),
    };
    const lampBar = el('div', { class: 'lamps' }, Object.values(this.lamps).map((l) => l.root));

    root.appendChild(
      el('div', { class: 'masthead' }, [
        el('div', { class: 'title' }, [el('b', { text: 'Entropy Engine' }), this.actLabel]),
        ambPanel,
        lampBar,
      ]),
    );

    // ---- Left column: reservoirs and the plant --------------------------
    const gaugePanel = panel('Reservoirs', '');
    const gWrap = el('div');
    gaugePanel.body.appendChild(gWrap);
    this.gaugeSurface = makeSurface(gWrap, 1.0, 420);
    this.gauges = {
      Th: new Gauge({ label: 'Th', unit: 'K', min: 250, max: 1800, redFrom: 0.86, amberFrom: 0.7 }),
      Tc: new Gauge({ label: 'Tc', unit: 'K', min: 0, max: 800, redFrom: 0.75, amberFrom: 0.55 }),
      sigma: new Gauge({ label: 'σ_mat', unit: 'integrity', min: 0, max: 1, decimals: 2, colour: '#ffb454' }),
      fuel: new Gauge({ label: 'Fuel', unit: 'units', min: 0, max: 600 }),
    };

    const plantPanel = panel('Plant', 'thermal balance');
    this.plantRows = rows(
      ['Fuel released', '—'],
      ['Absorbed by fluid', '—'],
      ['Up the stack', '—'],
      ['Casing loss', '—'],
      ['Extracted', '—'],
      ['Waste to Tc', '—'],
      ['Radiated to sink', '—'],
      ['Standing load', '—'],
    );
    plantPanel.body.appendChild(this.plantRows.root);

    const burn = slider('Burn Rate', (v) => {
      this.game.state.controls.burnRate = v;
    }, 1, 0.005);
    this.burnInput = burn.input;
    this.burnWaste = burn.waste;
    plantPanel.body.appendChild(burn.root);

    const statusPanel = panel('Run', '');
    this.statusRows = rows(
      ['Elapsed', '—'],
      ['Banked Work', '—', 'hi'],
      ['W_net', '—'],
      ['∫ η·W dt', '—'],
      ['Heat dumped', '—'],
      ['Cold-exergy', '—'],
      ['Sink', '—'],
      ['Fluid', '—'],
    );
    statusPanel.body.appendChild(this.statusRows.root);

    // ---- Centre column: the cycle ---------------------------------------
    const cyclePanel = panel('Cycle', 'T–s, live');
    const cWrap = el('div');
    cyclePanel.body.appendChild(cWrap);
    this.cycle = new CycleDiagram(makeSurface(cWrap, 1.62, 420));
    this.cycleRows = rows(
      ['η plant — work per joule burnt', '—', 'hi'],
      ['η cycle achieved', '—'],
      ['η Carnot limit', '—'],
      ['η cycle without Demon', '—'],
      ['W_gross', '—'],
      ['W_net', '—'],
      ['Latent band', '—'],
      ['Stages', '—'],
    );
    cyclePanel.body.appendChild(this.cycleRows.root);
    cyclePanel.body.appendChild(
      el('div', {
        class: 'note',
        text:
          'Cycle η rises with Th — a hotter boiler against the same condenser really is a better engine. Plant η is the one that goes the wrong way: past the fluid’s range the fire stops being absorbed, and the fraction of burnt fuel that becomes work collapses. It peaks early. Find the peak.',
      }),
    );

    const scopePanel = panel('Scope', 'I and W_net');
    const sWrap = el('div');
    scopePanel.body.appendChild(sWrap);
    this.scope = new Scope(makeSurface(sWrap, 3.1, 190));
    this.scopeSection = scopePanel.root;

    const logs = logPanel(this.game);
    this.parts.push(logs);

    // ---- Right column ---------------------------------------------------
    const routing = routingPanel(this.game);
    const radiator = radiatorPanel(this.game);
    const demon = demonPanel(this.game);
    const upgrades = upgradePanel(this.game);
    const prestige = prestigePanel(this.game);
    this.routingSection = routing.root;
    this.radiatorSection = radiator.root;
    this.demonSection = demon.root;
    this.parts.push(routing, radiator, demon, upgrades, prestige);

    const ledger = ledgerPanel(this.game);
    this.ledgerSection = ledger.root;
    this.parts.push(ledger);

    // Panels are distributed to keep the three columns roughly the same
    // height at every act, rather than grouped by theme — a control panel
    // with a two-thousand-pixel void down the middle of it is not a control
    // panel. Left is instrumentation, centre is the cycle and the long-form
    // decisions, right is the moment-to-moment controls.
    root.appendChild(
      el('div', { class: 'grid' }, [
        el('div', { class: 'col' }, [gaugePanel.root, plantPanel.root, statusPanel.root, logs.root]),
        el('div', { class: 'col centre' }, [cyclePanel.root, scopePanel.root, prestige.root]),
        el('div', { class: 'col' }, [routing.root, radiator.root, demon.root, upgrades.root]),
      ]),
    );
    root.appendChild(el('div', { style: 'height:12px' }));
    root.appendChild(ledger.root);
    root.appendChild(
      el('div', {
        class: 'note',
        style: 'text-align:center;max-width:760px;margin:14px auto 24px',
        text:
          'Everything above descends from η = 1 − Tc/Th. The simulation is headless, deterministic and fixed-timestep; the entropy audit you are reading is the same one the test suite runs against a million randomised ticks.',
      }),
    );
  }

  /** One render pass. `dt` is real seconds since the last frame. */
  render(dt: number): void {
    const g = this.game;
    const s = g.state;
    const r = g.last;
    const p = g.params;
    const act = s.progress.act;

    this.drawAmbient();
    this.drawGauges(dt);
    this.cycle.draw(r, p, s.reservoirs.Th, s.reservoirs.Tc);
    this.scope.draw(g.hInfo, g.hWork, p.infoCap);

    this.actLabel.textContent = ` Act ${'I'.repeat(Math.min(act, 3)).replace('IIII', 'IV')}`.replace(
      /Act .*/,
      `Act ${romanise(act)} · ${ACT_NAMES[act] ?? ''}`,
    );

    // Act gating: introduce exactly one system at a time (§8, complexity cliff).
    show(this.routingSection, act >= 2);
    show(this.radiatorSection, act >= 2);
    show(this.demonSection, act >= 3);
    show(this.scopeSection, act >= 3);
    show(this.ledgerSection, act >= 2);
    for (const l of Object.values(this.lamps)) show(l.root, act >= l.act);

    if (r) {
      this.plantRows.set(0, watts(r.qIn));
      this.plantRows.set(1, watts(r.qAbsorbed), 'good');
      this.plantRows.set(2, watts(r.qStack), r.qStack > r.qAbsorbed ? 'bad' : 'dim');
      this.plantRows.set(3, watts(r.qCasing), 'dim');
      this.plantRows.set(4, watts(r.qExtracted), 'hi');
      this.plantRows.set(5, watts(r.qWaste));
      this.plantRows.set(6, watts(r.qRad), r.qRad < 0 ? 'bad' : '');
      this.plantRows.set(7, watts(p.overhead), 'dim');

      this.cycleRows.set(0, pct(r.etaPlant, 2), r.etaPlant < 0.05 ? 'bad' : 'hi');
      this.cycleRows.set(1, pct(r.eta, 2), r.eta > r.etaCarnot ? 'good' : '');
      this.cycleRows.set(2, pct(r.etaCarnot, 2));
      this.cycleRows.set(3, pct(r.etaBase, 2), 'dim');
      this.cycleRows.set(4, watts(r.wGross));
      this.cycleRows.set(5, watts(r.wNet), r.wNet < 0 ? 'bad' : 'good');
      this.cycleRows.set(
        6,
        p.fluid.Tboil === null ? 'none — sCO₂' : r.inPhaseBand > 0 ? `${pct(r.inPhaseBand, 0)} · ×${r.phaseMultiplier.toFixed(2)}` : 'out',
        r.inPhaseBand > 0.5 ? 'good' : r.inPhaseBand > 0 ? 'hi' : 'dim',
      );
      this.cycleRows.set(7, `${p.stages}`, p.stages > 1 ? 'hi' : 'dim');

      this.burnWaste.textContent = `${(s.controls.burnRate).toFixed(2)} / ${p.maxBurn.toFixed(2)} u·s⁻¹`;
      if (this.burnInput.max !== String(p.maxBurn)) this.burnInput.max = String(Math.max(0.01, p.maxBurn));
      if (document.activeElement !== this.burnInput) this.burnInput.value = String(s.controls.burnRate);

      const f = r.flags;
      this.lamps.net.set(f.netNegative);
      this.lamps.spiral.set(f.spiral);
      this.lamps.dead.set(f.deadZone);
      this.lamps.band.set(r.inPhaseBand > 0);
      this.lamps.integrity.set(f.integrityLow);
      this.lamps.starved.set(f.starved);
      this.lamps.demon.set(f.demonSaturated);
      this.lamps.stack.set(r.qStack > r.qAbsorbed && r.qIn > 0);
    }

    this.statusRows.set(0, clock(s.run.elapsed));
    this.statusRows.set(1, joules(s.buffers.work), 'hi');
    this.statusRows.set(2, r ? watts(r.wNet) : '—', r && r.wNet < 0 ? 'bad' : 'good');
    this.statusRows.set(3, joules(s.run.effWorkIntegral));
    this.statusRows.set(4, joules(s.run.heatDumped));
    this.statusRows.set(5, `${si(s.buffers.cold)}J`, s.buffers.cold > 0 ? 'good' : 'dim');
    this.statusRows.set(6, `${SINKS[s.progress.sinkTier].name} · ${temp(p.tSink, 2)}`, p.atCmbFloor ? 'good' : '');
    this.statusRows.set(
      7,
      s.progress.changeover > 0 ? `changeover ${duration(s.progress.changeover)}` : p.fluid.name,
      s.progress.changeover > 0 ? 'bad' : '',
    );

    for (const part of this.parts) part.update();
  }

  private drawAmbient(): void {
    const s = this.ambient;
    s.sync();
    const ctx = frame(s);
    const t = this.game.state.reservoirs.Tamb;
    const h = s.h * 0.82;
    drawSeven(ctx, t.toFixed(1), s.w / 2, (s.h - h) / 2, h, {
      align: 'centre',
      colour: t > T_AMB_BASE + 0.05 ? '#ff6a4d' : '#ffb454',
      glow: 12,
    });
    ctx.font = `${Math.max(8, s.h * 0.15)}px 'DM Mono', monospace`;
    ctx.fillStyle = '#6a6e70';
    ctx.textAlign = 'left';
    ctx.fillText('K', s.w / 2 + sevenWidth(t.toFixed(1), h) / 2 + 6, (s.h - h) / 2 + h * 0.9);

    const rise = this.game.state.progress.ambRise;
    const drift = s.canvas.parentElement?.nextElementSibling as HTMLElement | null;
    if (drift) {
      if (rise > 0.0005) {
        drift.textContent = `+${rise.toFixed(3)} K since the last Recurrence · floor ${T_CMB} K`;
        drift.className = 'drift';
      } else {
        drift.textContent = 'baseline — nothing you have done has moved it yet';
        drift.className = 'drift flat';
      }
    }
  }

  private drawGauges(dt: number): void {
    const s = this.gaugeSurface;
    s.sync();
    const ctx = frame(s);
    const st = this.game.state;
    const p = this.game.params;

    this.gauges.Tc.spec.max = Math.max(400, Math.ceil((st.reservoirs.Tc * 1.5) / 100) * 100);
    this.gauges.Th.spec.max = Math.max(800, Math.ceil((st.reservoirs.Th * 1.35) / 200) * 200);
    this.gauges.fuel.spec.max = Math.max(100, p.fuelCap);

    const vals: Array<[string, number]> = [
      ['Th', st.reservoirs.Th],
      ['Tc', st.reservoirs.Tc],
      ['sigma', st.materials.sigma],
      ['fuel', st.buffers.fuel],
    ];
    // Four dials on a 2×2 grid: each cell is half the surface, so the dial
    // radius is a quarter of the smaller dimension, less a margin.
    const r = (Math.min(s.w, s.h) / 4) * 0.87;
    const cx = s.w / 4;
    const cy = s.h / 4;
    vals.forEach(([k, v], i) => {
      const gauge = this.gauges[k];
      gauge.update(v, dt);
      gauge.draw(ctx, cx + (i % 2) * (s.w / 2), cy + Math.floor(i / 2) * (s.h / 2), r, v);
    });
  }
}

function romanise(n: number): string {
  return ['', 'I', 'II', 'III', 'IV', 'V', 'VI'][n] ?? String(n);
}
