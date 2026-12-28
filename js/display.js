import { h } from './dom.js';

// Light or dark, and the colours of the answers. Both stay in this browser. The first lines of index.html apply them before the page is drawn.
const root = document.documentElement;
const SETS = { standard: 'Standard', deutan: 'Red-green (deuteranopia)', protan: 'Red-green (protanopia)', tritan: 'Blue-yellow (tritanopia)', grey: 'No colour (achromatopsia)' };
const ids = Object.keys(SETS);
const load = key => { try { return localStorage.getItem(`gatherslot.${key}`); } catch { return null; } };
const save = (key, value) => { try { localStorage.setItem(`gatherslot.${key}`, value); } catch { /* Then it lasts until the page is closed. */ } };
export const isDark = () => root.dataset.theme === 'dark';

// The first choice in a ranking has the strongest colour of the set. Every next one is paler.
const FIRST = { light: { standard: '#17803d', deutan: '#1a66b8', protan: '#0b6fae', tritan: '#087a69', grey: '#15181c' }, dark: { standard: '#35c267', deutan: '#6db3ff', protan: '#4fbcf7', tritan: '#2fd0b5', grey: '#ffffff' } };
const rgb = hex => [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16));
const light = c => c.map(x => (x / 255 <= 0.04045 ? x / 255 / 12.92 : ((x / 255 + 0.055) / 1.055) ** 2.4)).reduce((sum, x, i) => sum + x * [0.2126, 0.7152, 0.0722][i], 0);
/** The background and text colour of a place, in the colours chosen now or in those given. Eight shades at most, so that a long list still ends in one that shows. */
export function shade(rank, places, theme = root.dataset.theme, set = root.dataset.answers) {
  const of = Math.max(5, Math.min(8, places)), n = Math.min(rank, of), part = n === 1 ? 1 : 0.62 - 0.46 * (n - 2) / (of - 2), paper = rgb(theme === 'dark' ? '#18191b' : '#ffffff');
  const back = rgb(FIRST[theme][set]).map((x, i) => Math.round(x * part + paper[i] * (1 - part))), l = light(back), hex = c => `#${c.map(x => x.toString(16).padStart(2, '0')).join('')}`;
  return [hex(back), l * 20 + 1 > 21 / (l * 20 + 1) ? '#000000' : '#ffffff'];
}
/** For h(): gives an element the colour of a place, which follows when the colours change. */
export const tone = (rank, places) => { const [a, b] = shade(rank, places); return { 'data-rank': `${rank}/${places}`, style: { '--rank': a, '--rank-ink': b } }; };
export function setTone(el, rank, places) { for (const [k, v] of Object.entries(tone(rank, places).style)) el.style.setProperty(k, v); el.dataset.rank = `${rank}/${places}`; }
const retone = () => document.querySelectorAll('[data-rank]').forEach(e => setTone(e, ...e.dataset.rank.split('/').map(Number)));

/** A colour an organiser picked for white paper, made light enough to read on the dark background. */
export function forDark(hex) {
  let c = rgb(hex);
  while ((light(c) + 0.05) / (light([34, 36, 39]) + 0.05) < 5) c = c.map(x => Math.min(255, Math.ceil(x + (255 - x) * 0.08)));
  return `#${c.map(x => x.toString(16).padStart(2, '0')).join('')}`;
}

/** White or dark text on a button of this colour: white if it is easy to read, otherwise the clearer of the two. */
export function inkOn(hex) {
  const l = light(rgb(hex)) + 0.05, white = 1.05 / l, dark = l / (light([28, 36, 48]) + 0.05);
  return white >= 4.5 || white > dark ? '#ffffff' : '#1c2430';
}

const svg = inner => { const e = h('span.pic', { 'aria-hidden': 'true' }); e.innerHTML = `<svg viewBox="0 0 24 24">${inner}</svg>`; return e; };
const rays = [0, 45, 90, 135, 180, 225, 270, 315].map(a => `<path d="M12 1.6v2.6" transform="rotate(${a} 12 12)"/>`).join('');
let fading;
const block = h('button.theme', { type: 'button', role: 'switch', 'aria-label': 'Dark mode', title: 'Dark mode', onclick: () => {
  const next = isDark() ? 'light' : 'dark';
  save('theme', next); root.classList.add('switching'); clearTimeout(fading); fading = setTimeout(() => root.classList.remove('switching'), 300);
  block.classList.add('hit'); setTheme(next);
}, onanimationend: () => block.classList.remove('hit') }, h('span.brick'),
svg(`<circle cx="12" cy="12" r="4.6" fill="currentColor"/><g stroke="currentColor" stroke-width="2" stroke-linecap="round">${rays}</g>`), svg('<path fill="currentColor" d="M20 14.6A8.4 8.4 0 0 1 9.4 4 8.4 8.4 0 1 0 20 14.6z"/>'));
// The sets of answer colours, each with its three colours beside its name.
const choices = ids.map(id => h('button', { type: 'button', onclick: () => { save('answers', id); setAnswers(id); } }, h('span.trio', { 'data-answers': id, 'aria-hidden': 'true' }, h('i'), h('i'), h('i')), SETS[id]));
// Three sliders, whose knobs have the answer colours in use.
const sliders = svg([[7.2, 'y'], [16.4, 'm'], [10.4, 'n']].map(([x, a], i) => `<path d="M2.4 ${5 + 7 * i}h19.2"/><circle class="${a}" cx="${x}" cy="${5 + 7 * i}" r="3"/>`).join(''));
const opener = h('button.sliders', { type: 'button', 'aria-label': 'Display settings', title: 'Display settings', 'aria-expanded': 'false', 'aria-controls': 'display-panel', onclick: () => open(panel.hidden) }, sliders);
const panel = h('div.display-panel', { id: 'display-panel', hidden: true }, h('div', { role: 'group', 'aria-labelledby': 'colours-title' }, h('h2', { id: 'colours-title' }, 'Answer colours'), choices), h('div.mode', h('span', 'Light or dark'), block));
function open(on) { panel.hidden = !on; opener.setAttribute('aria-expanded', String(on)); }
/** The button in the header that opens the choice of answer colours and of light or dark. It stays open, to compare, until someone presses or moves elsewhere. */
export const display = h('div.display', { onfocusout: e => { if (e.relatedTarget && !display.contains(e.relatedTarget)) open(false); } }, opener, panel);
document.addEventListener('pointerdown', e => { if (!display.contains(e.target)) open(false); });
document.addEventListener('keydown', e => { if (e.key === 'Escape' && !panel.hidden) { open(false); opener.focus(); } });
addEventListener('hashchange', () => open(false));

/** Shows the site in light or dark without remembering it. */
export function setTheme(theme) {
  root.dataset.theme = theme; block.setAttribute('aria-checked', String(isDark())); retone();
  for (const b of choices) b.firstChild.dataset.theme = theme;
  dispatchEvent(new Event('themechange'));
}
function setAnswers(wanted) {
  const id = SETS[wanted] ? wanted : 'standard';
  root.dataset.answers = id; retone();
  choices.forEach((b, i) => b.setAttribute('aria-pressed', String(ids[i] === id)));
}
// Light on the first visit, whatever the device uses. After that, the last choice.
setTheme(load('theme') === 'dark' ? 'dark' : 'light');
setAnswers(load('answers'));
