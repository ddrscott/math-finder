// Tiny DOM helper: h('div', { class: 'x', onclick }, child, 'text', [more]).
export function h(tag, props, ...kids) {
  const el = document.createElement(tag);
  if (props) {
    for (const [k, v] of Object.entries(props)) {
      if (v == null || v === false) continue;
      if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2), v);
      else if (k === 'style' && typeof v === 'object') Object.assign(el.style, v);
      else if (k === 'html') el.innerHTML = v;
      else if (k in el && k !== 'list' && typeof v !== 'string') el[k] = v;
      else el.setAttribute(k, v === true ? '' : v);
    }
  }
  append(el, kids);
  return el;
}

function append(el, kids) {
  for (const k of kids) {
    if (k == null || k === false) continue;
    if (Array.isArray(k)) append(el, k);
    else el.append(k instanceof Node ? k : document.createTextNode(String(k)));
  }
}

export function clear(el) { while (el.firstChild) el.firstChild.remove(); return el; }

export const $ = (sel, root = document) => root.querySelector(sel);

export function chipGroup({ options, value, onChange, multi = false, disabled = false, label }) {
  const wrap = h('div', { class: 'chips', role: multi ? 'group' : 'radiogroup', 'aria-label': label });
  const buttons = options.map(opt => {
    const b = h('button', { type: 'button', class: `chip ${opt.cls || ''}`, disabled, title: opt.title }, opt.label);
    b.addEventListener('click', () => {
      if (disabled) return;
      if (multi) {
        const set = new Set(value);
        if (set.has(opt.value)) { if (set.size > 1) set.delete(opt.value); } else set.add(opt.value);
        value = options.map(o => o.value).filter(v => set.has(v));
      } else value = opt.value;
      sync();
      onChange?.(value);
    });
    return [opt.value, b];
  });
  function sync() {
    for (const [v, b] of buttons) b.setAttribute('aria-pressed', String(multi ? value.includes(v) : v === value));
  }
  sync();
  wrap.append(...buttons.map(x => x[1]));
  wrap.set = (v) => { value = v; sync(); };
  return wrap;
}
