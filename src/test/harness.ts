// A deliberately small DOM + canvas stub so the render layer can be exercised
// without a browser. The canvas context is a strict allowlist of the real
// CanvasRenderingContext2D surface — calling anything not on it throws, which
// is what catches typos against the actual API.

type Listener = (e: unknown) => void;

export class StubEl {
  tagName: string;
  className = '';
  id = '';
  textContent = '';
  disabled = false;
  onclick: Listener | null = null;
  style: Record<string, string> = {};
  dataset: Record<string, string> = {};
  children: StubEl[] = [];
  attrs: Record<string, string> = {};
  listeners: Record<string, Listener[]> = {};
  #html = '';
  reg: Map<string, StubEl>;

  constructor(tag: string, reg: Map<string, StubEl>) {
    this.tagName = tag.toUpperCase();
    this.reg = reg;
  }

  get innerHTML(): string {
    return this.#html;
  }

  set innerHTML(v: string) {
    this.#html = v;
    this.children = [];
    // Crude parse: every tag with a class or id becomes a child stub. Enough
    // for querySelector('.act__body') and getElementById('insp-actions').
    const re = /<(\w+)([^>]*)>/g;
    let m: RegExpExecArray | null;
    while ((m = re.exec(v))) {
      const el = new StubEl(m[1], this.reg);
      const cls = /class="([^"]*)"/.exec(m[2]);
      const idm = /id="([^"]*)"/.exec(m[2]);
      if (cls) el.className = cls[1];
      if (idm) {
        el.id = idm[1];
        this.reg.set(idm[1], el);
      }
      this.children.push(el);
    }
  }

  appendChild(c: StubEl): StubEl {
    this.children.push(c);
    if (c.id) this.reg.set(c.id, c);
    return c;
  }

  append(...cs: StubEl[]): void {
    for (const c of cs) this.appendChild(c);
  }

  querySelector(sel: string): StubEl | null {
    const want = sel.replace(/^\./, '');
    const walk = (n: StubEl): StubEl | null => {
      for (const c of n.children) {
        if (c.className.split(/\s+/).includes(want)) return c;
        const deep = walk(c);
        if (deep) return deep;
      }
      return null;
    };
    return walk(this);
  }

  setAttribute(k: string, v: string): void {
    this.attrs[k] = v;
  }

  getAttribute(k: string): string | null {
    return this.attrs[k] ?? null;
  }

  addEventListener(type: string, fn: Listener): void {
    (this.listeners[type] ??= []).push(fn);
  }

  getBoundingClientRect() {
    return { left: 0, top: 0, width: 900, height: 460, right: 900, bottom: 460 };
  }

  get parentElement(): StubEl {
    return this;
  }
}

/** Exactly the 2D context surface the renderer is allowed to use. */
const CTX_METHODS = [
  'clearRect', 'fillRect', 'strokeRect', 'beginPath', 'closePath', 'moveTo',
  'lineTo', 'quadraticCurveTo', 'arc', 'fill', 'stroke', 'fillText',
  'strokeText', 'setLineDash', 'save', 'restore', 'translate', 'setTransform',
  'createLinearGradient', 'measureText',
] as const;

const CTX_PROPS = [
  'fillStyle', 'strokeStyle', 'lineWidth', 'font', 'textAlign', 'textBaseline',
  'globalAlpha',
];

export function makeCtx(): { ctx: any; calls: Record<string, number> } {
  const calls: Record<string, number> = {};
  const target: Record<string, unknown> = {};

  for (const m of CTX_METHODS) {
    target[m] = (...args: unknown[]) => {
      calls[m] = (calls[m] ?? 0) + 1;
      for (const a of args) {
        if (typeof a === 'number' && !Number.isFinite(a)) {
          throw new Error(`ctx.${m} received a non-finite number: ${a}`);
        }
      }
      if (m === 'createLinearGradient') {
        return { addColorStop: () => {} };
      }
      if (m === 'measureText') return { width: 10 };
      return undefined;
    };
  }
  for (const p of CTX_PROPS) target[p] = '';

  const ctx = new Proxy(target, {
    get(t, k) {
      const key = String(k);
      if (!(key in t)) {
        throw new Error(`renderer used ctx.${key}, which is not in the allowlist`);
      }
      return t[key];
    },
    set(t, k, v) {
      const key = String(k);
      if (!CTX_PROPS.includes(key)) {
        throw new Error(`renderer set ctx.${key}, which is not a known 2D property`);
      }
      t[key] = v;
      return true;
    },
  });

  return { ctx, calls };
}

export function installDom(): Map<string, StubEl> {
  const reg = new Map<string, StubEl>();
  const ids = [
    'ledger', 'inspector', 'works', 'forecast', 'log', 'speed', 'hint', 'section',
  ];
  for (const id of ids) {
    const e = new StubEl('div', reg);
    e.id = id;
    reg.set(id, e);
  }

  const doc = {
    getElementById: (id: string) => reg.get(id) ?? null,
    createElement: (tag: string) => new StubEl(tag, reg),
  };

  const g = globalThis as Record<string, unknown>;
  g.document = doc;
  g.confirm = () => true;
  return reg;
}
