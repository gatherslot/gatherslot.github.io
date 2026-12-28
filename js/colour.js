import { h } from './dom.js';

// The colour of a poll: a block that opens a selector with a colour area, a hue scale, red, green and blue, and the hex code.
// The selectors of browsers differ, and most of them have no hex code.
const clamp = (n, max) => Math.min(max, Math.max(0, n));
/** "1F6B4A", "#1f6b4a" or "#abc" as "#rrggbb", or null. */
export const toHex = text => { const m = text.trim().match(/^#?([0-9a-f]{3}|[0-9a-f]{6})$/i); return m && `#${m[1].length === 3 ? [...m[1]].map(c => c + c).join('') : m[1]}`.toLowerCase(); };
const toRgb = hex => [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16));
const fromRgb = rgb => `#${rgb.map(x => Math.round(x).toString(16).padStart(2, '0')).join('')}`;
/** Hue from 0 to 360, saturation and brightness from 0 to 1. */
export function toHsv(hex) {
  const [r, g, b] = toRgb(hex).map(x => x / 255), max = Math.max(r, g, b), d = max - Math.min(r, g, b);
  const hue = !d ? 0 : max === r ? ((g - b) / d + 6) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [hue * 60, max ? d / max : 0, max];
}
export const fromHsv = (hue, s, v) => fromRgb([5, 3, 1].map(n => { const k = (n + hue / 60) % 6; return 255 * (v - v * s * Math.max(0, Math.min(k, 4 - k, 1))); }));

export function colourField(start) {
  let hex = start, [hue, s, v] = toHsv(start), wrong = false;
  const value = h('input', { type: 'hidden', name: 'colour', value: start });
  const block = h('button.swatch-button', { type: 'button', 'aria-label': 'Colour', 'aria-haspopup': 'dialog', 'aria-expanded': 'false', onclick: () => open(panel.hidden) }, h('i'));
  const knob = h('i'), area = h('div.shade', { tabindex: 0, role: 'slider', 'aria-label': 'Saturation and brightness', 'aria-valuemin': 0, 'aria-valuemax': 100,
    onpointerdown: e => { area.setPointerCapture(e.pointerId); point(e); }, onpointermove: e => { if (area.hasPointerCapture(e.pointerId)) point(e); },
    onkeydown: e => {
      const step = e.shiftKey ? 0.1 : 0.01, move = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, step], ArrowDown: [0, -step] }[e.key];
      if (move) { e.preventDefault(); s = clamp(s + move[0], 1); v = clamp(v + move[1], 1); mix(); }
    } }, knob);
  const scale = h('input.hue', { type: 'range', min: 0, max: 359, 'aria-label': 'Hue', oninput: () => { hue = +scale.value; mix(); } });
  const parts = ['Red', 'Green', 'Blue'].map(name => h('input', { type: 'number', min: 0, max: 255, 'aria-label': name, oninput: () => { if (parts.every(p => p.value !== '')) take(fromRgb(parts.map(p => clamp(+p.value, 255))), parts); }, onchange: () => draw() }));
  // The # stands in front of the field for good, and is taken out of what someone types or pastes.
  const code = h('input', { 'aria-label': 'Hex code', spellcheck: false, autocomplete: 'off', 'aria-describedby': 'hex-error', oninput: () => {
    const bare = code.value.replace(/[#\s]/g, '');
    if (bare !== code.value) { const at = code.value.slice(0, code.selectionStart).replace(/[#\s]/g, '').length; code.value = bare; code.setSelectionRange(at, at); }
    const c = toHex(bare); if (c) take(c, [code]); }, onchange: () => { if (toHex(code.value)) draw(); else fail(true); } });
  const error = h('p.error', { id: 'hex-error', role: 'alert' });
  const panel = h('div.colour-panel', { role: 'dialog', 'aria-label': 'Choose a colour', hidden: true }, area, h('div.hues', h('i'), scale),
    h('div.rgb', parts.map((p, i) => h('label', p, 'RGB'[i]))), h('label.code', h('span', 'Hex'), h('span.hash', h('span', { 'aria-hidden': 'true' }, '#'), code)), error);

  function fail(on) { wrong = on; code.setAttribute('aria-invalid', String(on)); error.textContent = on ? 'Use 3 or 6 characters from 0 to 9 and A to F.' : ''; }
  function point(e) { const r = area.getBoundingClientRect(); s = clamp((e.clientX - r.left) / r.width, 1); v = clamp(1 - (e.clientY - r.top) / r.height, 1); mix(); }
  function mix() { hex = fromHsv(hue, s, v); told(); }
  /** A colour that someone types. Grey has no hue and black no saturation, so those stay where they were. The fields in use are left alone. */
  function take(c, typing) { hex = c; const [a, b, d] = toHsv(c); if (b) hue = a; if (d) s = b; v = d; told(typing); }
  function told(typing) { draw(typing); value.value = hex; value.dispatchEvent(new Event('input', { bubbles: true })); }
  function draw(typing = []) {
    fail(false); field.style.setProperty('--now', hex); field.style.setProperty('--hue', `hsl(${hue} 100% 50%)`);
    knob.style.left = `${s * 100}%`; knob.style.top = `${(1 - v) * 100}%`; scale.value = hue;
    area.setAttribute('aria-valuenow', Math.round(s * 100)); area.setAttribute('aria-valuetext', `Saturation ${Math.round(s * 100)}%, brightness ${Math.round(v * 100)}%`);
    if (!typing.includes(code)) code.value = hex.slice(1);
    if (!typing.includes(parts[0])) toRgb(hex).forEach((n, i) => { parts[i].value = n; });
  }
  function open(on) { panel.hidden = !on; block.setAttribute('aria-expanded', String(on)); if (on) panel.scrollIntoView({ block: 'nearest' }); }
  // The selector stays open until someone closes it. It pushes the page down, so closing by itself would move a button away from under a press.
  const field = h('div.colour', { onkeydown: e => {
    if (panel.hidden || e.key !== 'Escape' && !(e.key === 'Enter' && e.target.matches('input'))) return;
    e.preventDefault(); if (e.key === 'Enter' && e.target === code && !toHex(code.value)) return fail(true);
    open(false); block.focus();
  } }, block, value, panel);
  draw();
  /** False, with the selector open at the hex code, if that is not a colour. */
  const valid = () => { if (!wrong && toHex(code.value)) return true; const d = field.closest('details'); if (d) d.open = true; open(true); fail(true); code.focus(); return false; };
  return { el: field, valid };
}
