/**
 * Touch controls. Mobile first: every target is at least 48 px on its short
 * axis, nothing depends on hover, and the sliders are pointer-driven rather
 * than native `input[type=range]` so the whole strip is draggable instead of a
 * 20 px thumb.
 */

type Attrs = Record<string, string | number | boolean | ((e: Event) => void)>;

export function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  attrs: Attrs = {},
  children: Array<Node | string> = [],
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (typeof v === 'function') node.addEventListener(k.replace(/^on/, ''), v as EventListener);
    else if (k === 'class') node.className = String(v);
    else if (k === 'text') node.textContent = String(v);
    else if (v === false) continue;
    else node.setAttribute(k, String(v));
  }
  for (const c of children) node.appendChild(typeof c === 'string' ? document.createTextNode(c) : c);
  return node;
}

export function show(node: HTMLElement, visible: boolean): void {
  const want = visible ? '' : 'none';
  if (node.style.display !== want) node.style.display = want;
}

export interface Card {
  root: HTMLElement;
  title: HTMLElement;
  body: HTMLElement;
}

/** A panel. Hairline rules, no shadows, no rounded chrome (§8). */
export function card(title: string, note = ''): Card {
  const t = el('span', { class: 'card-note', text: note });
  const titleEl = el('h2', {}, [el('span', { text: title }), t]);
  const body = el('div', { class: 'card-body' });
  const root = el('section', { class: 'card' }, [titleEl, body]);
  return { root, title: t, body };
}

export interface SliderRef {
  root: HTMLElement;
  set: (v: number) => void;
  setReadout: (s: string) => void;
}

/**
 * A big draggable strip. The whole control is the hit area, and it keeps
 * responding while the finger slides outside it, which a native range does not
 * do reliably on iOS.
 */
export function slider(
  label: string,
  initial: number,
  onChange: (v: number) => void,
): SliderRef {
  const fill = el('div', { class: 'slider-fill' });
  const readout = el('span', { class: 'slider-readout' });
  const track = el('div', { class: 'slider-track' }, [fill]);
  const root = el('div', { class: 'slider' }, [
    el('div', { class: 'slider-head' }, [el('span', { class: 'slider-label', text: label }), readout]),
    track,
  ]);

  let value = initial;
  const apply = (v: number) => {
    value = Math.min(1, Math.max(0, v));
    fill.style.width = `${value * 100}%`;
  };
  apply(initial);

  const fromEvent = (e: PointerEvent) => {
    const r = track.getBoundingClientRect();
    apply((e.clientX - r.left) / Math.max(1, r.width));
    onChange(value);
  };

  let dragging = false;
  track.addEventListener('pointerdown', (e) => {
    dragging = true;
    track.setPointerCapture(e.pointerId);
    fromEvent(e);
    e.preventDefault();
  });
  track.addEventListener('pointermove', (e) => {
    if (dragging) fromEvent(e);
  });
  const end = (e: PointerEvent) => {
    dragging = false;
    if (track.hasPointerCapture(e.pointerId)) track.releasePointerCapture(e.pointerId);
  };
  track.addEventListener('pointerup', end);
  track.addEventListener('pointercancel', end);

  return {
    root,
    set: apply,
    setReadout: (s) => {
      if (readout.textContent !== s) readout.textContent = s;
    },
  };
}

export interface BuyRef {
  root: HTMLButtonElement;
  update: (opts: { cost: string; tier: string; affordable: boolean; maxed: boolean }) => void;
}

/** A purchase. Full width, 64 px tall, cost on the right where the thumb is. */
export function buyButton(name: string, blurb: string, onTap: () => void): BuyRef {
  const cost = el('span', { class: 'buy-cost' });
  const tier = el('span', { class: 'buy-tier' });
  const root = el(
    'button',
    { class: 'buy', type: 'button' },
    [
      el('span', { class: 'buy-main' }, [
        el('span', { class: 'buy-name', text: name }),
        el('span', { class: 'buy-blurb', text: blurb }),
      ]),
      el('span', { class: 'buy-right' }, [cost, tier]),
    ],
  ) as HTMLButtonElement;
  root.addEventListener('click', onTap);
  return {
    root,
    update({ cost: c, tier: t, affordable, maxed }) {
      if (cost.textContent !== c) cost.textContent = c;
      if (tier.textContent !== t) tier.textContent = t;
      root.disabled = maxed || !affordable;
      root.classList.toggle('maxed', maxed);
    },
  };
}

/** A row of label/value pairs. Values are monospace and never reflow. */
export function readouts(...items: string[]): { root: HTMLElement; set: (i: number, v: string, cls?: string) => void } {
  const vals: HTMLElement[] = [];
  const root = el('div', { class: 'readouts' });
  for (const label of items) {
    const v = el('span', { class: 'ro-v', text: '—' });
    vals.push(v);
    root.appendChild(el('div', { class: 'ro' }, [el('span', { class: 'ro-k', text: label }), v]));
  }
  return {
    root,
    set(i, value, cls) {
      const n = vals[i];
      if (!n) return;
      if (n.textContent !== value) n.textContent = value;
      const want = `ro-v ${cls ?? ''}`.trim();
      if (n.className !== want) n.className = want;
    },
  };
}

/** A full-screen modal for the beats that must interrupt play. */
export interface ModalRef {
  root: HTMLElement;
  open: (opts: { kind: string; title: string; body: Node[]; actions: HTMLElement[] }) => void;
  close: () => void;
  readonly isOpen: boolean;
}

export function modal(): ModalRef {
  const titleEl = el('h1', { class: 'modal-title' });
  const bodyEl = el('div', { class: 'modal-body' });
  const actionsEl = el('div', { class: 'modal-actions' });
  const sheet = el('div', { class: 'modal-sheet' }, [titleEl, bodyEl, actionsEl]);
  const root = el('div', { class: 'modal' }, [sheet]);
  root.style.display = 'none';
  let open = false;
  return {
    root,
    open({ kind, title, body, actions }) {
      titleEl.textContent = title;
      bodyEl.replaceChildren(...body);
      actionsEl.replaceChildren(...actions);
      sheet.dataset.kind = kind;
      root.style.display = '';
      open = true;
    },
    close() {
      root.style.display = 'none';
      open = false;
    },
    get isOpen() {
      return open;
    },
  };
}

export function bigButton(text: string, cls: string, onTap: () => void): HTMLButtonElement {
  const b = el('button', { class: `big ${cls}`, type: 'button', text }) as HTMLButtonElement;
  b.addEventListener('click', onTap);
  return b;
}
