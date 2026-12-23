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
  save('theme', next);
  block.classList.add('hit'); setTheme(next);
}, onanimationend: () => block.classList.remove('hit') }, h('span.brick'),
svg(`<circle cx="12" cy="12" r="4.6" fill="currentColor"/><g stroke="currentColor" stroke-width="2" stroke-linecap="round">${rays}</g>`), svg('<path fill="currentColor" d="M20 14.6A8.4 8.4 0 0 1 9.4 4 8.4 8.4 0 1 0 20 14.6z"/>'));
const button = h('button.sets', { type: 'button', onclick: () => {
  const next = ids[(ids.indexOf(root.dataset.answers) + 1) % ids.length];
  save('answers', next); setAnswers(next, true);
} });
/** Goes next to the answers, where the colours are used. There is one, which moves along to the page that shows it. */
export const swatches = h('div.colours', h('span', { 'aria-hidden': 'true' }, 'Change colours'), button);

function setTheme(theme) {
  root.dataset.theme = theme; block.setAttribute('aria-checked', String(isDark()));
  dispatchEvent(new Event('themechange'));
}
function setAnswers(wanted, flip = false) {
  const id = SETS[wanted] ? wanted : 'standard', [name, more] = SETS[id];
  root.dataset.answers = id;
  button.setAttribute('aria-label', `Change colours. Now: ${name} ${more}`);
  const next = svg('<path fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" d="M20 12a8 8 0 1 1-2.6-5.9L20 8.5M20 3.5v5h-5"/>');
  next.classList.add(flip ? 'turn' : 'still');
  button.replaceChildren(h(flip ? 'span.trio.flip' : 'span.trio', { 'aria-hidden': 'true' }, h('i'), h('i'), h('i')), h('span', name, h('br'), more), next);
}
setTheme(load('theme') ?? (device.matches ? 'dark' : 'light'));
setAnswers(load('answers'));
// Until someone chooses, the page follows the device, also when that changes in the evening.
device.addEventListener('change', () => { if (!load('theme')) setTheme(device.matches ? 'dark' : 'light'); });

export const themeSwitch = block;
