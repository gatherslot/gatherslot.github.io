import { h } from './dom.js';

// Light or dark, and the colours of the answers. Both stay in this browser. The first lines of index.html apply them before the page is drawn.
const root = document.documentElement, device = matchMedia('(prefers-color-scheme: dark)');
const SETS = { standard: ['Standard', 'answer colours'], deutan: ['Red-green', '(deuteranopia)'], protan: ['Red-green', '(protanopia)'], tritan: ['Blue-yellow', '(tritanopia)'], grey: ['No colour', '(achromatopsia)'] };
const ids = Object.keys(SETS);
const load = key => { try { return localStorage.getItem(`gatherslot.${key}`); } catch { return null; } };
const save = (key, value) => { try { localStorage.setItem(`gatherslot.${key}`, value); } catch { /* Then it lasts until the page is closed. */ } };
export const isDark = () => root.dataset.theme === 'dark';

/** A colour an organiser picked for white paper, made light enough to read on the dark background. */
export function forDark(hex) {
  let c = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16));
  const light = v => v.map(x => (x / 255 <= 0.04045 ? x / 255 / 12.92 : ((x / 255 + 0.055) / 1.055) ** 2.4)).reduce((sum, x, i) => sum + x * [0.2126, 0.7152, 0.0722][i], 0);
  while ((light(c) + 0.05) / (light([34, 36, 39]) + 0.05) < 5) c = c.map(x => Math.min(255, Math.ceil(x + (255 - x) * 0.08)));
  return `#${c.map(x => x.toString(16).padStart(2, '0')).join('')}`;
}

const svg = inner => { const e = h('span.pic', { 'aria-hidden': 'true' }); e.innerHTML = `<svg viewBox="0 0 24 24">${inner}</svg>`; return e; };
const rays = [0, 45, 90, 135, 180, 225, 270, 315].map(a => `<path d="M12 1.6v2.6" transform="rotate(${a} 12 12)"/>`).join('');
const block = h('button.theme', { type: 'button', role: 'switch', 'aria-label': 'Dark mode', title: 'Dark mode', onclick: () => {
  const next = isDark() ? 'light' : 'dark';
  save('theme', next); root.classList.add('switching'); setTimeout(() => root.classList.remove('switching'), 350);
  block.classList.add('hit'); setTheme(next);
}, onanimationend: () => block.classList.remove('hit') }, h('span.brick'),
svg(`<circle cx="12" cy="12" r="4.6" fill="currentColor"/><g stroke="currentColor" stroke-width="2" stroke-linecap="round">${rays}</g>`), svg('<path fill="currentColor" d="M20 14.6A8.4 8.4 0 0 1 9.4 4 8.4 8.4 0 1 0 20 14.6z"/>'));
// The swatches show the set in use and open a list of all of them.
const trio = (id, flip) => h(flip ? 'span.trio.flip' : 'span.trio', { 'aria-hidden': 'true', 'data-answers': id }, h('i'), h('i'), h('i'));
const label = id => h('span', SETS[id][0], h('br'), SETS[id][1]);
const button = h('button.sets', { type: 'button', 'aria-expanded': 'false', onclick: () => open(list.hidden) });
const options = ids.map(id => h('button', { type: 'button', onclick: () => { save('answers', id); setAnswers(id, id !== root.dataset.answers); open(false); button.focus(); } }, trio(id), label(id)));
const list = h('div.set-list', { role: 'group', 'aria-label': 'Answer colours', hidden: true }, options);
const open = on => { list.hidden = !on; button.setAttribute('aria-expanded', String(on)); };
/** Goes next to the answers, where the colours are used. There is one, which moves along to the page that shows it. */
export const swatches = h('div.palette-menu', { onkeydown: e => { if (e.key === 'Escape' && !list.hidden) { open(false); button.focus(); } }, onfocusout: e => { if (e.relatedTarget && !swatches.contains(e.relatedTarget)) open(false); } }, button, list);
document.addEventListener('click', e => { if (!swatches.contains(e.target)) open(false); });
addEventListener('hashchange', () => open(false));

function setTheme(theme) {
  root.dataset.theme = theme; block.setAttribute('aria-checked', String(isDark()));
  dispatchEvent(new Event('themechange'));
}
function setAnswers(wanted, flip = false) {
  const id = SETS[wanted] ? wanted : 'standard';
  root.dataset.answers = id;
  button.setAttribute('aria-label', `Answer colours: ${id === 'standard' ? 'Standard' : SETS[id].join(' ')}`);
  button.replaceChildren(trio(id, flip), label(id));
  options.forEach((o, i) => o.setAttribute('aria-pressed', String(ids[i] === id)));
}
setTheme(load('theme') ?? (device.matches ? 'dark' : 'light'));
setAnswers(load('answers'));
// Until someone chooses, the page follows the device, also when that changes in the evening.
device.addEventListener('change', () => { if (!load('theme')) setTheme(device.matches ? 'dark' : 'light'); });

export const themeSwitch = block;
