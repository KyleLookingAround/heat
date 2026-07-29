/** Terse DOM helpers. No framework — this is a control panel, not an app. */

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

/** A bezelled panel with corner screws and an engraved title. */
export function panel(title: string, sub = ''): { root: HTMLElement; body: HTMLElement; sub: HTMLElement } {
  const subEl = el('span', { class: 'sub', text: sub });
  const body = el('div');
  const root = el('section', { class: 'panel' }, [
    el('div', { class: 'screw tl' }),
    el('div', { class: 'screw tr' }),
    el('div', { class: 'screw bl' }),
    el('div', { class: 'screw br' }),
    el('h2', {}, [el('span', { text: title }), subEl]),
    body,
  ]);
  return { root, body, sub: subEl };
}

export function rows(...items: Array<[string, string, string?]>): { root: HTMLElement; set: (i: number, v: string, cls?: string) => void } {
  const vals: HTMLElement[] = [];
  const root = el('div', { class: 'rows' });
  for (const [k, v, cls] of items) {
    const val = el('span', { class: `v ${cls ?? ''}`, text: v });
    vals.push(val);
    root.appendChild(el('div', { class: 'row' }, [el('span', { class: 'k', text: k }), val]));
  }
  return {
    root,
    set(i, v, cls) {
      const n = vals[i];
      if (!n) return;
      if (n.textContent !== v) n.textContent = v;
      const want = `v ${cls ?? ''}`.trim();
      if (n.className !== want) n.className = want;
    },
  };
}

export interface SliderRef {
  root: HTMLElement;
  input: HTMLInputElement;
  waste: HTMLElement;
}

export function slider(label: string, onInput: (v: number) => void, max = 1, step = 0.01): SliderRef {
  const waste = el('span', { class: 'waste', text: '' });
  const input = el('input', {
    type: 'range',
    min: '0',
    max: String(max),
    step: String(step),
    value: '0',
  }) as HTMLInputElement;
  input.addEventListener('input', () => onInput(Number(input.value)));
  const root = el('div', { class: 'ctl' }, [
    el('div', { class: 'ctl-head' }, [el('span', { text: label }), waste]),
    input,
  ]);
  return { root, input, waste };
}

export function show(node: HTMLElement, visible: boolean): void {
  const want = visible ? '' : 'none';
  if (node.style.display !== want) node.style.display = want;
}
