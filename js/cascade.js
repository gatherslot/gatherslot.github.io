// Cascading bookings. In each stage people mark their availability for the times that the earlier stages leave.
// The organiser then selects a final time for each respondent of the last stage. It is kept with their response, as `reasons.final`.
// Everyone who fills in a form is a respondent. Only the organiser sees the stages.
import { act, download, h, toast } from './dom.js';
import * as db from './db.js';
import * as S from './slots.js';
import { icon } from './board.js';
import { addToCalendar } from './addtocalendar.js';
import { and, dialog, n } from './allocation.js';
import { parse, readRows } from './spreadsheet.js';

const key = () => S.newId(8), same = (a, b) => a.trim().toLowerCase() === b.trim().toLowerCase(), sameCode = (a, b) => db.plainCode(a) === db.plainCode(b);
export const newStage = () => ({ id: key(), cats: [{ id: key(), name: '' }] });
/** A new poll starts with two stages and nothing filled in. A copy keeps the stages, without any names. */
export const freshCascade = stages => ({ stages: stages ? stages.map(x => ({ id: key(), cats: x.cats.map(c => ({ id: key(), name: c.name })) })) : [newStage(), newStage()], stage: '', closed: true, byId: false, books: false, people: false, rooms: 0, showResponses: false });
/** Eight random characters without 0, O, 1, I or L. That is far too many to try them all. */
function randomCode() {
  const abc = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'; let out = '';
  while (out.length < 8) for (const b of crypto.getRandomValues(new Uint8Array(8))) if (b < 248 && out.length < 8) out += abc[b % 31];
  return out;
}
/** What a press on a cell changes each answer to. A maybe is still offered to the people who come next. */
const NEXT = { y: 'm', m: 'n', n: 'y' };
/** What a maybe can count as for the organiser. The answer itself never changes. */
const COUNT = [['m', 'Not yet confirmed'], ['y', 'Available'], ['n', 'Not available']];
const tick = (v, on, label, onclick) => h(on ? 'button.pick.on' : 'button.pick', { type: 'button', 'aria-pressed': String(on), 'aria-label': `${label}: ${S.DATES[v]}`, onclick }, icon(v), S.DATES[v]);

// ---------------------------------------------------------------- Organiser

/** `priv` is the organiser's private table, and `docs` are the documents that respondents can open now. */
export function cascadeManager({ poll, responses, priv, docs, tz, redo, linkFor, copy, xlsx, file, idle = false }) {
  const slots = S.sortSlots(poll.slots), J = slots.map(x => x.id), byId = new Map(slots.map(x => [x.id, x]));
  const date = j => S.fmtDay(byId.get(j), tz).replace(/ \d{4}$/, ''), from = j => (byId.get(j).allDay ? 'Whole day' : S.fmtClock(byId.get(j).start, tz)), hours = j => S.fmtTime(byId.get(j), tz), short = j => `${date(j)}, ${from(j)}`, long = j => `${date(j)}, ${hours(j)}`;
  let view = 'time', shape = 'cascade', shown = null; const el = h('div.tb');
  const s = load();
  function load() {
    const last = poll.stages.at(-1).id, people = [], answer = (st, r) => ({ resp: r, a: Object.keys(r.answers).length ? r.answers : null, at: st === last && byId.has(r.reasons?.final) ? r.reasons.final : null, ask: !!r.ask, prefs: r.prefs ?? {} });
    const stages = poll.stages.map(x => { const c = priv?.stages?.[x.id]; return { id: x.id, cats: structuredClone(x.cats), ids: c?.ids ?? true, show: c?.show ?? false, cols: c?.cols ?? [], off: new Set(c?.off ?? []), opened: c?.opened ?? false, said: '' }; });
    const cat = (st, id) => { const x = stages.find(x => x.id === st); return x.cats.some(c => c.id === id) ? id : x.cats[0].id; };
    for (const p of priv?.rows ?? []) { if (!stages.some(x => x.id === p.st)) continue; const r = responses.find(r => r.id === p.id); people.push({ ...p, cat: cat(p.st, p.cat), team: [], a: null, at: null, ask: false, ...(r ? answer(p.st, r) : {}) }); }
    for (const r of responses) if (stages.some(x => x.id === r.stage) && !people.some(p => p.id === r.id)) people.push({ id: r.id, st: r.stage, cat: cat(r.stage, r.cat), name: r.name, code: '', cells: {}, team: r.team ?? [], ...answer(r.stage, r) });
    for (const p of people) p.count = priv?.maybes?.[p.id] ?? '';
    const open = poll.stage ? stages.findIndex(x => x.id === poll.stage) : -1;
    return { stages, people, maybe: priv?.maybe ?? 'm', k: open >= 0 ? open : Math.min(priv?.k ?? 0, stages.length - 1), open: open >= 0 };
  }

  const at = st => s.stages.indexOf(st), stageOf = p => s.stages.find(x => x.id === p.st), person = id => s.people.find(p => p.id === id), named = st => s.people.filter(p => p.st === st.id && p.name.trim());
  const earlier = k => s.stages.slice(0, k).flatMap(named), catOf = id => s.stages.flatMap(x => x.cats).find(c => c.id === id), catLabel = c => c.name.trim() || `Stage ${s.stages.findIndex(x => x.cats.includes(c)) + 1}`, cat = p => { const c = catOf(p.cat); return c ? catLabel(c) : ''; };
  const label = st => and(st.cats.map(c => c.name.trim()).filter(Boolean)), isLast = st => at(st) === s.stages.length - 1, listed = p => at(stageOf(p)) > 0 && stageOf(p).ids;
  const blank = st => ({ id: `p${S.newId(12)}`, st: st.id, cat: st.cats[0].id, name: '', code: '', auto: '', cells: {}, team: [], a: null, at: null, ask: false, prefs: {}, count: '' });
  /** The people someone depends on: chosen by the organiser in the table, or by the respondent. */
  const direct = p => { const st = stageOf(p); return at(st) ? [...new Set(st.ids ? st.cols.map(c => p.cells[c.id]) : p.team)].map(person).filter(Boolean) : []; };
  const everyone = p => [...new Set(direct(p).flatMap(q => [q, ...everyone(q)]))], names = l => and(l.map(p => p.name)) || 'Nobody selected yet';
  /** The answer of one person, with a maybe counted as the organiser decided for this person or for everyone. */
  const counted = (p, j) => { const v = p.a?.[j] ?? 'n'; return v === 'm' ? p.count || s.maybe : v; };
  /** What a time is for someone together with everyone they depend on: 'n' if one of them cannot attend, and 'm' if one of them is not certain. */
  const level = (p, j) => { const l = [counted(p, j), ...direct(p).map(q => level(q, j))]; return l.includes('n') ? 'n' : l.includes('m') ? 'm' : 'y'; };
  const free = (p, j) => level(p, j) !== 'n', unsure = (p, j) => [p, ...everyone(p)].filter(q => counted(q, j) === 'm').map(q => q.name), booked = () => s.people.filter(p => p.at && p.name.trim());
  const clash = (p, j) => booked().filter(b => b !== p && b.at === j && everyone(b).some(q => everyone(p).includes(q)));
  const offered = p => { const need = direct(p); return J.filter(j => need.every(q => free(q, j))); }, loose = p => { const need = direct(p); return offered(p).filter(j => need.some(q => level(q, j) === 'm')); };
  const newId = () => { let c; do c = randomCode(); while (s.people.some(r => sameCode(r.code, c))); return c; };
  const days = (list, row) => [...new Set(list.map(date))].map(d => h('div', h('h3.day-h', d), list.filter(j => date(j) === d).map(row)));

  // ---- Saving. Everything that respondents can open is worked out again after each change, and only what differs is written.
  const text = v => JSON.stringify(v, (_, x) => (x && typeof x === 'object' && !Array.isArray(x) ? Object.fromEntries(Object.keys(x).sort().map(k => [k, x[k]])) : x));
  const known = new Map([...docs].map(([p, d]) => [p, text(d)])); if (priv) known.set('private/cascade', text(priv));
  let stagesKnown = text(poll.stages), timer = 0, line = Promise.resolve();
  const plainStages = () => s.stages.map(x => ({ id: x.id, cats: x.cats.map(c => ({ id: c.id, name: c.name.trim() })) }));
  async function wanted() {
    const kept = s.people.filter(p => p.count).map(p => [p.id, p.count]), out = new Map([['private/cascade', { k: s.k, ...(s.maybe === 'm' ? {} : { maybe: s.maybe }), ...(kept.length ? { maybes: Object.fromEntries(kept) } : {}), stages: Object.fromEntries(s.stages.map(x => [x.id, { ids: x.ids, show: x.show, cols: x.cols, off: [...x.off], opened: x.opened }])), rows: s.people.filter(p => listed(p) && !empty(p)).map(p => ({ id: p.id, st: p.st, cat: p.cat, name: p.name.trim(), code: p.code.trim(), auto: p.auto ?? '', cells: p.cells })) }]]);
    for (const st of s.stages) if (at(st) && st.ids && st.opened) for (const p of named(st)) {
      if (!p.code.trim()) continue; const own = p.auto !== p.code, team = everyone(p), need = direct(p), open = isLast(st) ? loose(p) : [];
      out.set(`tickets/${await db.ticketId(poll.id, p.code)}`, { pid: p.id, stage: st.id, cat: p.cat, slots: offered(p), ...(open.length ? { maybe: open } : {}), needs: team.map(q => q.id), name: own ? '' : p.name.trim(), with: st.show && !own ? need.map(q => `${q.name} (${cat(q).toLowerCase()})`) : [] });
    }
    const now = s.stages[s.k];
    if (s.open && s.k && !now.ids) for (const p of earlier(s.k)) { const open = isLast(now) ? J.filter(j => level(p, j) === 'm') : []; out.set(`people/${p.id}`, { name: p.name.trim(), cat: cat(p), slots: J.filter(j => free(p, j)), ...(open.length ? { maybe: open } : {}), needs: everyone(p).map(q => q.id) }); }
    return out;
  }
  async function write(patch) {
    if (s.stages.some(st => at(st) && st.ids && st.opened && faults(st).size)) return; // Waits until the table is right again, as two people cannot share an ID.
    const want = await wanted(), changes = [...want].filter(([p, d]) => known.get(p) !== text(d)); for (const p of known.keys()) if (!want.has(p)) changes.push([p, null]);
    const st = plainStages(); if (text(st) !== stagesKnown) patch = { ...patch, stages: st };
    if (!changes.length && !patch) return;
    await db.saveCascade(poll.id, changes, patch);
    for (const [p, d] of changes) d ? known.set(p, text(d)) : known.delete(p); stagesKnown = text(st); Object.assign(poll, patch);
  }
  /** One save after another, so that an older one never lands on top of a newer one. */
  const flush = patch => { clearTimeout(timer); timer = 0; line = line.catch(() => {}).then(() => write(patch)); return line; };
  const failed = e => { console.error(e); toast('The last change could not be saved. Check your connection and reload the page.'); };
  const keep = () => { clearTimeout(timer); timer = setTimeout(() => flush().catch(failed), 700); };
  const done = () => (timer ? flush() : line).catch(failed);
  const go = fn => () => { fn(); keep(); draw(); };
  const reload = async () => { await done(); await redo(); };
  /** Saves someone's response in the organiser's name. A response that came from a browser stays with that browser. */
  const respondFor = (p, answers) => { const r = p.resp; const data = { ...(r ? { uid: r.uid } : {}), name: p.name.trim(), stage: p.st, cat: p.cat, team: everyone(p).map(q => q.id), answers, ...(r?.ticket ? { ticket: r.ticket } : {}), ...(r?.reasons ? { reasons: r.reasons } : {}), ...(r?.prefs ? { prefs: Object.fromEntries(Object.entries(r.prefs).filter(([j]) => j in answers)) } : {}) };
    p.resp = { ...r, ...data, id: p.id }; line = line.catch(() => {}).then(() => db.saveCascadeResponse(poll.id, p.id, data)); line.catch(failed); keep(); };
  const setFinal = (p, j) => { p.at = j; p.resp.reasons = j ? { final: j } : {}; line = line.catch(() => {}).then(() => db.saveFinalTime(poll.id, p.id, j)); line.catch(failed); draw(); };
  const wipe = p => { if (p.resp) { line = line.catch(() => {}).then(() => db.deleteResponse(poll.id, p.id)); line.catch(failed); } Object.assign(p, { resp: undefined, a: null, at: null, ask: false, prefs: {}, count: '' }); };
  function clear(p) { if (!confirm(`Clear the response of ${p.name}? They can then respond again, also from another device.`)) return; wipe(p); if (!listed(p)) s.people = s.people.filter(x => x !== p); keep(); draw(); }
  function drop(p) { wipe(p); s.people = s.people.filter(x => x !== p); for (const x of s.people) { x.team = x.team.filter(i => i !== p.id); for (const c in x.cells) if (x.cells[c] === p.id) x.cells[c] = ''; } }
  function remove(p) { if (p.resp && !confirm(`Remove ${p.name} and their response?`)) return; drop(p); keep(); draw(); }

  /** Changes the details of someone in an earlier stage, or adds a person there. */
  function edit(p, k) {
    const f = { name: p?.name ?? '', cat: p?.cat ?? s.stages[0].cats[0].id }, cats = p ? stageOf(p).cats : s.stages.slice(0, k).flatMap(x => x.cats), name = h('input', { type: 'text', value: f.name, maxlength: 60, oninput: e => { f.name = e.target.value; } });
    const save = () => { const st = s.stages.find(x => x.cats.some(c => c.id === f.cat)); if (!f.name.trim()) { name.focus(); return toast('Fill in a name.'); } if (named(st).some(x => x !== p && same(x.name, f.name))) return toast('This name has already been used.');
      const q = p ?? blank(st); Object.assign(q, { name: f.name.trim(), cat: f.cat }); if (!p) { s.people.push(q); if (listed(q)) q.code = q.auto = newId(); } if (!listed(q)) respondFor(q, q.resp?.answers ?? {}); d.shut(); keep(); draw(); };
    const d = dialog(p ? 'Edit details' : 'Add a respondent', null, h('label.field', h('span', 'Name'), name), cats.length > 1 && h('label.field', h('span', 'Category'), h('select', { onchange: e => { f.cat = e.target.value; } }, cats.map(c => h('option', { value: c.id, selected: c.id === f.cat }, catLabel(c))))), p && h('button.link.gone', { onclick: () => { d.shut(); remove(p); } }, 'Remove this respondent'),
      h('div.acts', h('button.primary', { onclick: save }, 'Save'), h('button', { onclick: () => d.shut() }, 'Cancel')));
  }
  function columns(st) { const cats = s.stages.slice(0, at(st)).flatMap(x => x.cats); st.cols = st.cols.filter(c => cats.some(x => x.id === c.cat)); for (const c of cats) if (!st.off.has(c.id) && !st.cols.some(x => x.cat === c.id)) st.cols.push({ id: key(), cat: c.id }); if (!st.cols.length) st.cols.push({ id: key(), cat: cats.at(-1).id }); st.cols.sort((a, b) => cats.findIndex(x => x.id === a.cat) - cats.findIndex(x => x.id === b.cat)); }
  const colName = (st, c) => { const l = st.cols.filter(x => x.cat === c.cat), base = catLabel(catOf(c.cat)); return l.length > 1 ? `${base} ${l.indexOf(c) + 1}` : base; };
  function empty(r) { return !r.name.trim() && !r.code.trim() && !Object.values(r.cells).some(Boolean); }
  /** What is wrong with the table, by cell. */
  function faults(st) {
    const out = new Map(), used = s.people.filter(r => r.st === st.id && !empty(r)), count = f => { const m = new Map(); for (const r of used) { const v = f(r); m.set(v, (m.get(v) ?? 0) + 1); } return m; }, N = count(r => r.name.trim().toLowerCase()), C = count(r => db.plainCode(r.code));
    for (const r of used) { if (!r.name.trim()) out.set(`${r.id}name`, 'Every row needs a name.'); else if (N.get(r.name.trim().toLowerCase()) > 1) out.set(`${r.id}name`, `${r.name.trim()} is in the table more than once.`); if (!db.plainCode(r.code)) out.set(`${r.id}code`, 'Every row needs an ID.'); else if (C.get(db.plainCode(r.code)) > 1) out.set(`${r.id}code`, `The ID ${r.code.trim()} is used more than once.`); }
    return out;
  }
  /** The times that someone put in order of preference, best first. */
  const ranked = p => Object.keys(p.prefs).filter(j => byId.has(j)).sort((a, b) => p.prefs[a] - p.prefs[b]);
  // The last stage first, then everyone they depend on. An answer takes in the people someone depends on, so a respondent is not available where one of them is not.
  function schedule(st, k) {
    const cats = s.stages.slice(0, k).flatMap(x => x.cats), order = p => (p.at ? J.indexOf(p.at) : J.length), list = [...named(st).sort((a, b) => order(a) - order(b)), ...earlier(k)], chosen = list.some(p => ranked(p).length), before = 4 + cats.length + chosen;
    return xlsx(`${file}-schedule`, [['Name', 'Category', ...cats.map(catLabel), 'Final date', 'Final time', ...(chosen ? ['Preferences'] : []), ...J.map(long)], ...list.map(p => [p.name, cat(p), ...cats.map(c => everyone(p).filter(q => q.cat === c.id).map(q => q.name).join(', ')), p.at ? S.fmtDay(byId.get(p.at), tz) : '', p.at ? hours(p.at) : '', ...(chosen ? [ranked(p).map((j, i) => `${i + 1}: ${long(j)}`).join('\n')] : []), ...J.map(j => (p.a ? S.DATES[level(p, j)] : ''))])], null,
      { from: before + 1, words: Object.entries(S.DATES).map(([v, t]) => [t, ...S.TINTS[v]]) });
  }
  /** How maybes count, for everyone and for each response. Shown as soon as someone has answered with a maybe. */
  function maybes(k) {
    const all = [...earlier(k), ...named(s.stages[k])].map(p => [p, J.filter(j => p.a?.[j] === 'm')]).filter(([, l]) => l.length); if (!all.length) return null;
    const pick = (label, value, options, set) => h('select', { 'aria-label': label, onchange: e => { set(e.target.value); keep(); draw(); } }, options.map(([v, t]) => h('option', { value: v, selected: v === value }, t)));
    const word = COUNT.find(([v]) => v === s.maybe)[1].toLowerCase();
    return h('section.maybes', h('h2', 'Maybe answers'), h('p.quiet', 'Decide how a maybe counts. The response itself does not change, so this can be reversed. “Not yet confirmed” keeps the time on offer and labels it, “Available” counts it as a yes, and “Not available” takes it away from everyone who depends on that person.'),
      h('label.final-row', h('span', h('b', 'All responses')), pick('Count every maybe as', s.maybe, COUNT, v => { s.maybe = v; })),
      all.map(([p, l]) => h('label.final-row', h('span', h('b', p.name), h('small', `Maybe: ${and(l.map(short))}`)), pick(`Count the maybes of ${p.name} as`, p.count, [['', `As for all responses (${word})`], ...COUNT], v => { p.count = v; }))));
  }
  const links = (st, extra = '') => xlsx(`${file}-links${extra}`, [['Name', 'ID', 'Personal link', 'Response'], ...named(st).map(p => [p.name, p.code, linkFor(poll.id, `${st.id}/${encodeURIComponent(p.code)}`), p.a ? 'Received' : 'Not received'])], [24, 16, 90, 16], { from: 4, words: [['Received', ...S.TINTS.y], ['Not received', ...S.TINTS.m]] });
  const HEAD = { name: ['name', 'full name', 'names', 'respondent', 'respondents'], code: ['id', 'ids', 'code', 'number'], cat: ['category', 'role'] };
  /** Puts rows from a file or from copied cells into the table, below what is there. A row for a name that is there already changes that row. */
  function take(st, rows, from = null) {
    if (!rows.length) return toast('There are no rows to add.');
    const pool = earlier(at(st)), many = st.cats.length > 1, plain = x => x.toLowerCase().replace(/[:*]+$/, '').trim(), bare = x => plain(x).replace(/\s*\d+$/, ''), cats = s.stages.slice(0, at(st)).flatMap(x => x.cats);
    const kind = x => { const t = plain(x); if (!t) return null; for (const k in HEAD) if (HEAD[k].includes(t) && (k !== 'cat' || many)) return k; const c = cats.find(c => [plain(catLabel(c)), `${plain(catLabel(c))}s`].includes(bare(x))); return c ? c.id : null; };
    // A first row counts as headers if it names a column and holds nobody who responded earlier.
    const head = rows[0].some(x => kind(x)) && !rows[0].some(x => pool.some(p => same(p.name, x)));
    let map, skipped = [];
    if (head) { const used = {}; map = rows[0].map(x => { const k = kind(x); if (!k) return null; if (HEAD[k]) return used[k] ? null : (used[k] = true, k); const i = used[k] = (used[k] ?? 0) + 1; while (st.cols.filter(c => c.cat === k).length < i) st.cols.push({ id: key(), cat: k }); st.off.delete(k); return st.cols.filter(c => c.cat === k)[i - 1]; });
      if (!map.includes('name')) { const i = map.findIndex((x, i) => !x && rows[0][i]); if (i >= 0) map[i] = 'name'; } skipped = rows[0].filter((x, i) => x && !map[i]); rows = rows.slice(1);
    } else { // Without headers: a name, then an ID if the second column holds no earlier respondents, then the people in the order of the columns.
      const width = Math.max(...rows.map(r => r.length)), known = i => rows.some(r => r[i] && pool.some(p => same(p.name, r[i]))), id = width > 1 && !known(1), rest = [...(many ? ['cat'] : []), ...st.cols]; map = ['name', ...(id ? ['code'] : []), ...rest]; }
    const mine = () => s.people.filter(p => p.st === st.id), lost = new Set(); let added = 0, changed = 0;
    s.people = s.people.filter(p => p.st !== st.id || !empty(p) || p === from); if (rows.length > 2000) { rows = rows.slice(0, 2000); toast('Only the first 2 000 rows were added.'); }
    for (const r of rows) { const val = k => { const i = map.indexOf(k); return i < 0 ? '' : r[i] ?? ''; }, name = val('name').slice(0, 60); let p = name && mine().find(p => same(p.name, name)); if (p) changed++; else { p = from && empty(from) ? from : blank(st); if (!s.people.includes(p)) s.people.push(p); if (p === from) from = null; added++; p.name = name; }
      if (val('code')) p.code = val('code').slice(0, 24); if (!p.code) p.code = p.auto = newId(); const c = val('cat') && st.cats.find(c => same(catLabel(c), val('cat'))); if (c) p.cat = c.id; else if (val('cat')) lost.add(val('cat'));
      map.forEach((col, i) => { if (!col?.cat || !r[i]) return; const q = pool.find(q => same(q.name, r[i])); if (q) p.cells[col.id] = q.id; else lost.add(r[i]); }); }
    st.said = [added && `${n(added, 'respondent')} added.`, changed && `${n(changed, 'respondent')} updated.`, lost.size && `Not found among the earlier respondents: ${and([...lost])}.`, skipped.length && `Columns left out: ${and(skipped)}.`].filter(Boolean).join(' '); keep(); draw();
  }
  const template = st => download('respondents.csv', S.toCsv([['Name', 'ID', ...(st.cats.length > 1 ? ['Category'] : []), ...st.cols.map(c => colName(st, c))]]), 'text/csv');
  function sheet(st) {
    columns(st);
    const all = () => s.people.filter(p => p.st === st.id), k = at(st), many = st.cats.length > 1, pool = earlier(k), add = () => { const p = blank(st); s.people.push(p); return p; };
    const pad = () => { while (all().length < 4 || !empty(all().at(-1))) add(); }, say = h('p.xs-say', { role: 'status' }), body = h('div.xs-body'), wide = s.open;
    const grid = { '--n': st.cols.length + (many ? 1 : 0), '--last': wide ? '118px 44px' : '44px' };
    const check = () => { const f = faults(st), rows = all(); body.querySelectorAll('input').forEach(e => { const bad = f.has(e.dataset.cell); e.setAttribute('aria-invalid', String(bad)); }); [...body.children].forEach((e, i) => e.classList.toggle('unused', empty(rows[i]))); say.textContent = [...new Map([...f.values()].map(x => [x.toLowerCase(), x])).values()].join(' '); };
    const changed = () => { keep();  const k = all().length; pad(); all().slice(k).forEach(r => body.append(line(r))); check(); };
    const paste = (e, r) => { const text = e.clipboardData.getData('text'); if (!/[\t\n]/.test(text.trim())) return; e.preventDefault(); take(st, parse(text, '\t'), r); };
    const cell = (label, e) => h('label.xc', h('span', label), e);
    const line = r => { const no = () => all().indexOf(r) + 1, code = h('input.code', { type: 'text', value: r.code, maxlength: 24, autocomplete: 'off', spellcheck: false, 'data-cell': `${r.id}code`, 'aria-label': `ID, row ${no()}`, oninput: e => { r.code = e.target.value; changed(); }, onpaste: e => paste(e, r) });
      return h('div.xs-row', { style: grid }, h('small.num', String(no())), cell('Name', h('input', { type: 'text', value: r.name, maxlength: 60, autocomplete: 'off', 'data-cell': `${r.id}name`, 'aria-label': `Name, row ${no()}`, oninput: e => { r.name = e.target.value; if (r.name.trim() && !r.code) code.value = r.code = r.auto = newId(); changed(); }, onpaste: e => paste(e, r) })), cell('ID', code),
        many && cell('Category', h('select', { 'aria-label': `Category, row ${no()}`, onchange: e => { r.cat = e.target.value; keep(); } }, st.cats.map(c => h('option', { value: c.id, selected: c.id === r.cat }, catLabel(c))))),
        st.cols.map(c => { const now = r.cells[c.id], l = pool.filter(p => p.cat === c.cat || p.id === now), opt = p => h('option', { value: p.id, selected: p.id === now }, p.name);
          return cell(colName(st, c), h('select', { 'aria-label': `${colName(st, c)}, row ${no()}`, onchange: e => { r.cells[c.id] = e.target.value; changed(); } }, h('option', { value: '' }, '–'), l.map(opt))); }),
        wide && h('span.xc.at', h('span', 'Response'), h('em', !r.name.trim() ? '' : r.a ? `${n(J.filter(j => r.a[j] === 'y' || r.a[j] === 'm').length, 'time')}` : 'None yet'), r.resp && h('button.link', { type: 'button', 'aria-label': `Clear the response of ${r.name}`, onclick: () => clear(r) }, 'Clear')),
        h('button.x', { type: 'button', 'aria-label': `Remove row ${no()}`, onclick: () => remove(r) }, '×')); };
    pad(); body.append(...all().map(line)); check();
    const head = h('div.xs-row.xs-head', { style: grid }, h('span'), h('b', 'Name'), h('b', 'ID'), many && h('b', 'Category'), st.cols.map(c => h('b', colName(st, c))), wide && h('b', 'Response'), h('span'));
    const extra = st.cols.length > 1 ? st.cols : [];
    return h('div.xs', h('p.quiet', 'Upload a spreadsheet, paste cells copied from one, or fill in the table. The first row can hold headers, such as Name, ID and the categories. An ID is added where there is none.'),
      h('p.quiet', 'Automatic IDs are random and too long to guess. If you use your own, such as student numbers, someone may guess the ID of another person and respond in their place. For your own IDs, the page therefore never shows a name.'),
      h('div.acts.xs-top', h('label.upload', h('input', { type: 'file', accept: '.xlsx,.csv,.tsv,.txt', onchange: async e => { const f = e.target.files[0]; e.target.value = ''; if (!f) return; try { take(st, await readRows(f)); } catch (x) { toast(/^This/.test(x.message) ? x.message : 'This file could not be read.'); } } }), h('span', 'Upload a spreadsheet')), h('button', { type: 'button', onclick: () => template(st) }, 'Download a template'), h('button', { type: 'button', disabled: !named(st).length, onclick: () => links(st) }, 'Download IDs and links')), h('p.xs-said', { role: 'status' }, st.said), h('div.xs-table', head, body), say,
      h('div.xs-cols', h('label', h('span', 'Add a column'), h('select', { 'aria-label': 'Add a column', onchange: e => { const v = e.target.value; if (v) { st.cols.push({ id: key(), cat: v }); keep(); draw(); } } }, h('option', { value: '' }, 'Choose'), s.stages.slice(0, k).flatMap(x => x.cats).map(c => h('option', { value: c.id }, catLabel(c))))),
        extra.length > 0 && h('label', h('span', 'Remove a column'), h('select', { 'aria-label': 'Remove a column', onchange: e => { const c = st.cols.find(c => c.id === e.target.value); if (!c) return; st.cols = st.cols.filter(x => x !== c); if (!st.cols.some(x => x.cat === c.cat)) st.off.add(c.cat); keep(); draw(); } }, h('option', { value: '' }, 'Choose'), extra.map(c => h('option', { value: c.id }, colName(st, c)))))));
  }
  /** Everyone in the earlier stages. A cell is locked where someone they depend on is not available. */
  const press = (p, j) => { p.a = { ...(p.a ?? Object.fromEntries(J.map(x => [x, 'n']))) }; p.a[j] = NEXT[p.a[j]] ?? 'y'; respondFor(p, p.a); draw(); };
  const says = (p, j) => { const v = p.a?.[j], c = v === 'm' ? counted(p, j) : v; return v ? S.DATES[v].toLowerCase() + (c === v ? '' : `, counted as ${S.DATES[c].toLowerCase()}`) : 'no answer'; };
  /** One respondent with everyone they depend on, drawn like the example on the home page: a row of arrows for each time. */
  function chain(p) {
    const team = everyone(p), all = [...s.stages.flatMap(st => team.filter(q => q.st === st.id)), p], last = all.length - 1, val = (i, j) => (all[i].a ? counted(all[i], j) : ''), open = (i, j) => all.slice(0, i).every((_, x) => val(x, j) !== 'n');
    const block = (i, j) => {
      const q = all[i], v = val(i, j), next = i < last && v && v !== 'n';
      if (!open(i, j)) return open(i - 1, j) && h('span.hatch', { role: 'img', style: { gridColumn: 'span ' + (last - i + 1) }, 'aria-label': `${long(j)} can no longer be booked` });
      return h(`button.seg.${v || 'ask'}${i && val(i - 1, j) ? '.on' : ''}${next ? '.pass' : ''}`, { type: 'button', 'data-k': `${p.id}-${i}-${j}`, 'aria-label': `${q.name}, ${long(j)}: ${says(q, j)}`, onclick: () => { press(q, j); el.querySelector(`[data-k="${p.id}-${i}-${j}"]`)?.focus({ preventScroll: true }); } }, h('span', v ? icon(v) : '–'));
    };
    const suits = l => J.filter(j => all.every(q => q.a) && level(p, j) === l), yes = suits('y'), some = suits('m');
    return h('div.casc.chain', { style: { '--n': all.length }, role: 'group', 'aria-label': p.name }, h('div.fl-row.fl-head', h('b', 'Time'), all.map(q => h('b', q.name, h('small', cat(q))))),
      J.map(j => h(`div.fl-row${p.at === j ? '.final-at' : ''}`, { role: 'group', 'aria-label': long(j) }, h('b', h('small', date(j)), from(j), p.at === j && h('small', 'Final time')), all.map((_, i) => block(i, j)))),
      all.every(q => q.a) ? [h('p', h('b', 'Suits everyone: '), yes.length ? `${and(yes.map(short))}.` : 'no time yet.'), some.length > 0 && h('p', h('b', 'Possible, with a maybe: '), `${and(some.map(short))}.`)] : h('p.quiet', `No response yet from ${and(all.filter(q => !q.a).map(q => q.name))}.`));
  }
  function chains() {
    const l = named(s.stages[s.k]); if (!l.length) return h('p.quiet', `This view shows a respondent of stage ${s.k + 1} together with everyone they depend on. It is available once that stage has respondents.`);
    const now = shown === 'all' ? l : [l.find(p => p.id === shown) ?? l[0]];
    return [h('p.quiet', 'Each row is a time, passed on from one person to the next. Press a block to change it. A maybe passes the time on, and diagonal lines mean that it can no longer be booked.'),
      l.length > 1 && h('label.field', h('span', 'Respondent'), h('select', { 'aria-label': 'Respondent', onchange: e => { shown = e.target.value; draw(); } }, [...l.map(p => [p.id, p.name]), ['all', 'All respondents']].map(([v, t]) => h('option', { value: v, selected: shown === 'all' ? v === 'all' : v === now[0].id }, t)))), now.map(p => h('div.chain-box', chain(p)))];
  }
  /** Who can attend when, as arrows for one respondent at a time or as one table for everyone. */
  const availTable = k => h('section.availability', h('h2', 'Availability'), h('div.views', { role: 'group', 'aria-label': 'Show the availability' }, [['cascade', 'Cascade'], ['table', 'Table']].map(([v, t]) => h('button', { type: 'button', 'aria-pressed': String(shape === v), onclick: () => { shape = v; draw(); } }, t))), shape === 'cascade' ? chains() : grid(k));
  const grid = k => h('div', h('p.quiet', 'Press a cell to change it. A grey cell is not available because of an earlier response.'), s.stages.slice(0, k).flatMap(x => x.cats).map(c => [catLabel(c), earlier(k).filter(p => p.cat === c.id)]).flatMap(([title, all]) => Array.from({ length: Math.ceil(all.length / 3) }, (_, i) => all.slice(i * 3, i * 3 + 3)).map(l => h('table.grid.fit.avail', h('thead', h('tr', h('th', title), l.map(p => h('th', p.name)), Array.from({ length: 3 - l.length }, () => h('td')))), h('tbody', J.map(j => h('tr', h('th', h('span', date(j)), h('b', from(j))), l.map(p => { const lock = !direct(p).every(q => free(q, j)), v = p.a?.[j], c = v === 'm' ? counted(p, j) : v; return h(`td.pcell.${lock ? 'lock' : c || 'e'}`, h('button', { type: 'button', disabled: lock, 'aria-label': `${p.name}, ${long(j)}: ${lock ? 'not available because of an earlier response' : says(p, j)}`, onclick: () => press(p, j) }, lock ? icon('n') : v ? [icon(c), c !== v && h('small', 'Maybe')] : '–')); }), Array.from({ length: 3 - l.length }, () => h('td')))))))));
  const people = (l, k) => l.map(p => h('div.who', h('span', h('b', p.name), h('small', cat(p))), h('span', h('small', p.a ? `${n(J.filter(j => level(p, j) === 'y').length, 'time')} available${J.some(j => level(p, j) === 'm') ? `, ${J.filter(j => level(p, j) === 'm').length} maybe` : ''}` : 'No response yet'), k !== undefined && h('button.link', { 'aria-label': `Edit ${p.name}`, onclick: () => edit(p, k) }, 'Edit'), k === undefined && p.resp && h('button.link', { 'aria-label': `Clear the response of ${p.name}`, onclick: () => clear(p) }, 'Clear'))));
  /** The stages, each a step further to the right. */
  const fall = () => h('ol.fall', { 'aria-label': 'Stages' }, s.stages.map((st, i) => { const now = i === s.k, count = named(st).filter(p => p.a).length; return h('li', { style: { '--i': Math.min(i, 5) }, ...(now ? { 'aria-current': 'step' } : {}) }, h('span', h('small', `Stage ${i + 1}`), h('b', label(st) || 'Respondents')), h('em', i < s.k ? `Closed, ${n(count, 'response')}` : i > s.k ? 'Not started' : s.open ? `Open, ${n(count, 'response')}` : i ? 'Preparation' : 'Setup')); }));

  const move = (t, i, open, main) => h(main ? 'button.primary.big' : 'button', { onclick: act(async () => {
    const st = s.stages[i], before = [s.k, s.open, st.opened]; s.k = i; s.open = open; if (open) st.opened = true;
    try { await flush(open ? { stage: st.id, closed: false, byId: i > 0 && st.ids, books: false, people: i > 0 && !st.ids } : { stage: '', closed: true, byId: false, books: false, people: false }); } catch (e) { [s.k, s.open, st.opened] = before; throw e; }
    await redo(); scrollTo(0, 0);
  }) }, t);
  function setup() {
    return [h('p', 'Each stage offers only the times that the earlier stages leave. Respondents mark every time as available, maybe or not available. A maybe stays on offer in the next stage, and you see who is not certain. After the last stage, you select the final times.'),
      s.stages.map((x, i) => h('fieldset.goal.stage-box', h('legend', `Stage ${i + 1}`), h('div.cats', x.cats.map((c, q) => h('div', h('input', { type: 'text', 'aria-label': `Stage ${i + 1}, category ${q + 1}`, placeholder: 'Category (optional), such as judge', value: c.name, maxlength: 40, oninput: e => { c.name = e.target.value; keep(); }, onchange: () => el.querySelector('.fall').replaceWith(fall()) }), x.cats.length > 1 && h('button', { 'aria-label': `Remove stage ${i + 1}, category ${q + 1}`, onclick: go(() => { x.cats.splice(q, 1); s.people.forEach(p => { if (p.cat === c.id) p.cat = x.cats[0].id; }); }) }, 'Remove')))),
        h('div.acts', x.cats.length < 12 && h('button', { 'aria-label': `Add a category to stage ${i + 1}`, onclick: go(() => { x.cats.push({ id: key(), name: '' }); }) }, 'Add a category'), s.stages.length > 2 && h('button', { 'aria-label': `Remove stage ${i + 1}`, onclick: () => { const l = s.people.filter(p => p.st === x.id); if (l.some(p => !empty(p)) && !confirm(`Remove stage ${i + 1} and everyone in it?`)) return; l.forEach(drop); s.stages.splice(i, 1); keep(); draw(); } }, 'Remove stage')))),
      s.stages.length < 12 && h('div.acts', h('button', { onclick: go(() => { s.stages.push({ ...newStage(), ids: true, show: false, cols: [], off: new Set(), opened: false, said: '' }); }) }, 'Add a stage')), h('div.acts', move('Open stage 1', 0, true, true))];
  }
  function prepare(st, k) {
    columns(st); const ready = h('div.acts');
    ready.append(move(`Open stage ${k + 1}`, k, true, true), move(`Reopen stage ${k}`, k - 1, true));
    ready.firstChild.addEventListener('click', e => { const f = [...faults(st).values()], text = st.ids && !named(st).length ? 'Add at least one respondent.' : st.ids && f.length ? f[0] : !earlier(k).some(p => p.a) ? 'Nobody in the earlier stages has responded yet.' : ''; if (text) { e.stopImmediatePropagation(); toast(text); } }, { capture: true });
    return [h('p', `Check the responses so far, and set up stage ${k + 1}. Nobody can respond until you open it.`), isLast(st) && named(st).some(p => p.a) && decide(st, k),
      h('h2', 'Responses so far'), people(earlier(k), k), h('div.acts', h('button', { onclick: () => edit(null, k) }, 'Add a respondent')), maybes(k), availTable(k),
      h('h2', `Stage ${k + 1}${label(st) ? `: ${label(st)}` : ''}`), h('fieldset.goal', h('legend', 'Who each respondent depends on'), [[true, 'Set by you', 'Each respondent enters an ID and sees only the times available to them. Nobody else’s name or availability is shown.'], [false, 'Selected by the respondent', 'Anyone with the link selects who must be present. They can see the names and available times of earlier respondents.']].map(([v, t, d]) => h('label.check', h('input', { type: 'radio', name: 'ids', checked: st.ids === v, onchange: () => { const l = s.people.filter(p => p.st === st.id); if (l.some(p => !empty(p)) && !confirm(`This removes everyone in stage ${k + 1}. Continue?`)) return draw(); l.forEach(drop); st.ids = v; keep(); draw(); } }), h('span', h('b', t), h('small', d))))),
      st.ids && h('label.check.showteam', h('input', { type: 'checkbox', checked: st.show, onchange: go(() => { st.show = !st.show; }) }), h('span', h('b', 'Show respondents who they depend on'), h('small', 'When this is off, they see only the available times. It applies to automatic IDs only.'))), st.ids && sheet(st),
      ready];
  }
  /** What the organiser has to decide, and in the last stage also the final times. They stay visible after that stage is closed. */
  function decide(st, k) {
    const last = isLast(st), bad = [], again = p => h('button', { onclick: () => setFinal(p, null) }, `Clear the final time of ${p.name}`), rank = (p, j) => ranked(p).indexOf(j) + 1, suits = (p, l = 'y') => J.filter(j => level(p, j) === l).sort((a, b) => (rank(p, a) || 1e4) - (rank(p, b) || 1e4)), possible = p => [...suits(p), ...suits(p, 'm')];
    if (last) booked().forEach((p, i, all) => {
      const off = [counted(p, p.at) !== 'n' ? '' : p.name, ...direct(p).filter(q => !free(q, p.at)).map(q => q.name)].filter(Boolean), twice = clash(p, p.at).filter(b => all.indexOf(b) < i);
      if (off.length) bad.push(h('div.al-issue', h('b', `${and(off)} ${off.length === 1 ? 'is' : 'are'} not available at the final time${off.length === 1 && off[0] === p.name ? '' : ` of ${p.name}`}`), h('p', long(p.at)), h('div.acts', again(p))));
      if (twice.length) bad.push(h('div.al-issue', h('b', `${and(everyone(p).filter(q => everyone(twice[0]).includes(q)).map(q => q.name))}: two final times at once`), h('p', `${long(p.at)}, with ${twice[0].name} and ${p.name}`), h('div.acts', again(p))));
    });
    if (last) named(st).filter(p => p.a && !p.at && !possible(p).length).forEach(p => bad.push(h('div.al-issue', h('b', `No time suits ${p.name} and everyone they depend on`), h('p', 'Add a time, or ask for more availability.'), h('div.acts', h('a.btn', { href: `#/edit/${poll.id}` }, 'Add a time')))));
    named(st).filter(p => p.ask && !p.a).forEach(p => { const no = direct(p).filter(q => !q.a), some = offered(p).length;
      bad.push(h('div.al-issue', h('b', `${p.name} asked for another time`), h('p', some ? `${n(some, 'time')} ${some === 1 ? 'is' : 'are'} available to them now. Tell them to open the link again.` : no.length ? `${names(no)} ${no.length === 1 ? 'has' : 'have'} not responded.` : `${names(direct(p))} ${direct(p).length === 1 ? 'has' : 'have'} no time left${direct(p).length === 1 ? '' : ' in common'}. Add a time, or change the availability below.`), h('div.acts', !some && h('a.btn', { href: `#/edit/${poll.id}` }, 'Add a time'), h('button', { onclick: () => { wipe(p); keep(); draw(); } }, 'Dismiss')))); });
    const row = p => h('div.bk', h('span', h('b', p.name), h('small', hours(p.at) + (rank(p, p.at) ? `, preference ${rank(p, p.at)}` : '')), h('small', names(everyone(p))), unsure(p, p.at).length > 0 && h('small', `Maybe: ${and(unsure(p, p.at))}`)), h('button.link', { 'aria-label': `Clear the final time of ${p.name}`, onclick: () => setFinal(p, null) }, 'Clear'));
    const busy = (p, j) => [...new Set(clash(p, j).flatMap(b => everyone(b).filter(q => everyone(p).includes(q))))].map(q => q.name);
    const choice = p => { const l = possible(p), k = suits(p).length, all = p.at && !l.includes(p.at) ? [p.at, ...l] : l; return h('label.final-row', h('span', h('b', p.name), h('small', `${n(k, 'time')} ${k === 1 ? 'suits' : 'suit'} everyone${l.length > k ? `, ${l.length - k} with a maybe` : ''}`)),
      h('select', { 'aria-label': `Final time of ${p.name}`, disabled: !all.length, onchange: e => setFinal(p, e.target.value || null) }, h('option', { value: '' }, 'Not selected'), all.map(j => { const b = busy(p, j), u = unsure(p, j); return h('option', { value: j, selected: j === p.at }, long(j) + (rank(p, j) ? ` (preference ${rank(p, j)})` : '') + (b.length ? ` (${and(b)} already needed)` : '') + (u.length ? ` (maybe: ${and(u)})` : '')); }))); };
    const byTime = () => { const used = J.filter(j => booked().some(p => p.at === j)); return used.length ? days(used, j => h('div', booked().filter(p => p.at === j).map(row))) : h('p.quiet', 'No final times yet.'); };
    const byPerson = () => earlier(k).map(q => { const l = booked().filter(p => everyone(p).includes(q)).sort((a, b) => J.indexOf(a.at) - J.indexOf(b.at)); return h('div.who', h('span', h('b', q.name), h('small', cat(q))), h('span', l.length ? l.map(p => h('small', `${short(p.at)}: ${p.name}`)) : h('small', 'No final times'))); });
    const excel = () => schedule(st, k);
    const calendar = () => download(`${file}.ics`, S.toIcs(poll, booked().map(p => ({ ...byId.get(p.at), id: `${p.at}-${p.id}`, label: [p.name, ...everyone(p).map(q => q.name)].join(', ') })), linkFor(poll.id)), 'text/calendar');
    return [
      bad.length > 0 && [h('h3.todo', n(bad.length, 'decision needed', 'decisions needed')), bad],
      last && [h('h2', 'Final times'), h('p.quiet', 'Select a final time for each respondent. The list holds only the times that they and everyone they depend on can attend. Times that suit everyone come first and times with a maybe last, each in the order of preference of the respondent. Respondents see their own final time when they open the same link again.'), named(st).some(p => p.a) ? named(st).filter(p => p.a).map(choice) : h('p', 'No responses yet.'), h('h2', 'Schedule'), h('div.views.al-views', { role: 'group', 'aria-label': 'Show the schedule' }, [['time', 'By time'], ['person', 'By person']].map(([v, t]) => h('button', { 'aria-pressed': String(view === v), onclick: () => { view = v; draw(); } }, t))), view === 'time' ? byTime() : byPerson(), h('div.acts', h('button', { disabled: !named(st).some(p => p.a), onclick: excel }, 'Download Excel'), h('button', { disabled: !booked().length, onclick: calendar }, 'Calendar file'))]];
  }
  function running(st, k) {
    const last = isLast(st), url = linkFor(poll.id, st.id);
    if (k && st.ids) columns(st);
    return [h('p', `Send this link to the respondents of stage ${k + 1}. ${!k ? 'They fill in their own details and availability.' : `${st.ids ? 'They enter their ID' : 'They select who must be present'} and mark which of the times that are left suit them.`}`),
      h('div.share', h('input', { value: url, readonly: true, 'aria-label': 'Link to share', onfocus: e => e.target.select() }), h('button.primary', { onclick: copy(url) }, 'Copy link'), h('a.btn', { href: url, target: '_blank' }, 'Open')),
      k > 0 && st.ids && h('p.quiet', 'Give each respondent their own ID, or use “Download IDs and links” for a list with a personal link for each person. The ID is already filled in there.'),
      decide(st, k),
      k && st.ids ? [h('h2', 'Respondents'), sheet(st)] : [h('h2', `Responses (${named(st).length})`), named(st).length ? people(named(st)) : h('p.quiet', 'No responses yet.')], h('div.acts', h('button', { onclick: act(reload) }, 'Refresh')), maybes(k), k > 0 && availTable(k + 1),
      h('div.acts', !last && move(`Close stage ${k + 1} and prepare stage ${k + 2}`, k + 1, false, true), move(k ? `Close stage ${k + 1}` : 'Back to setup', k, false))];
  }
  function draw() { const k = s.k, st = s.stages[k]; el.replaceChildren(...[h('p.quiet', 'Only you can see this page and the stages.'), fall(), !k && !s.open ? setup() : s.open ? running(st, k) : prepare(st, k)].flat(Infinity).filter(Boolean)); }
  draw();
  // The times or the responses may have changed since the last visit, so what respondents can open is brought up to date.
  // In the first version the last stage took bookings of one time. Such a poll takes availability from now on.
  if (s.open && !idle) flush(poll.books ? { books: false } : undefined).catch(failed);
  /** The schedule, and the IDs and links of every stage that has them, for the download of all data. */
  const sheets = () => { schedule(s.stages.at(-1), s.stages.length - 1); s.stages.forEach((st, k) => { if (k && st.ids && named(st).length) links(st, `-${k + 1}`); }); };
  return { el, done, sheets };
}

// ---------------------------------------------------------------- Respondent

/** `sid` and `code` come from the link. The stage is never mentioned here. */
export async function cascadePage({ poll, sid, code, intro, show, linkFor, withdrawButton }) {
  sid ||= poll.stage || poll.stages[0].id; const st = poll.stages.find(x => x.id === sid), first = st === poll.stages[0], open = S.isOpen(poll) && poll.stage === sid, last = st === poll.stages.at(-1);
  const slots = S.sortSlots(poll.slots), byId = new Map(slots.map(x => [x.id, x])), own = S.localZone(); let tz = poll.timezone;
  const m = { step: 1, wrong: '', code: code ? decodeURIComponent(code) : '', name: '', cat: st.cats[0].id, team: [], a: {}, rid: '', needs: [], ticket: null, mine: null, sent: false, order: [] }; let people = [];
  const uid = await db.guestKnown(), long = j => S.fmtSlot(byId.get(j), tz), draw = (...x) => show(...intro, ...x);
  const step = fn => () => { fn(); page(); scrollTo(0, 0); }, STEPS = [open && poll.byId ? 'Identification' : 'Your details', 'Availability'];
  const steps = k => h('ol.stages', { 'aria-label': 'Steps' }, STEPS.map((t, i) => h('li', i === k ? { 'aria-current': 'step' } : {}, h('small', `Step ${i + 1} of 2`), h('b', t))));
  const zone = () => h('div.zone', h('span', 'Times are in ', h('b', S.zoneName(tz, poll.slots))), !S.sameClock(poll.slots, own, poll.timezone) && h('button', { type: 'button', onclick: () => { tz = tz === own ? poll.timezone : own; page(); } }, tz === own ? `Back to ${S.zoneName(poll.timezone, poll.slots)}` : `Convert to my time: ${S.zoneName(own, poll.slots)}`));
  const take = r => { m.mine = r?.other ? null : r; if (!m.mine) return; m.name = r.name; m.cat = r.cat || m.cat; m.team = [...(r.team ?? [])]; m.a = { ...r.answers }; m.order = Object.keys(r.prefs ?? {}).sort((a, b) => r.prefs[a] - r.prefs[b]); };
  /** Opens what belongs to an ID. */
  async function enter() {
    m.wrong = ''; if (!db.plainCode(m.code)) { m.wrong = 'Enter your ID first.'; return page(); }
    const t = await db.getTicket(poll.id, m.code); 
    // Says what is wrong beside the field, and leaves it there while the ID is corrected.
    if (!t || t.stage !== sid) { m.wrong = t ? `The ID “${m.code.trim()}” is correct, but the form for it is not open. Open the most recent link from the organiser, or contact them.` : `No one in this poll has the ID “${m.code.trim()}”. Compare each character with the ID that you received, and check that it belongs to this poll. Spaces, hyphens and capital or small letters make no difference.`; page(); return document.querySelector('.idbox')?.focus(); }
    const r = await db.getCascadeResponse(poll.id, t.pid); Object.assign(m, { ticket: t, rid: t.pid, needs: t.needs, other: !!r?.other, a: {}, order: [], step: 2, sent: false }); take(r); if (m.mine) m.sent = true;
    page(); scrollTo(0, 0);
  }
  /** The times that suit everyone this person depends on. */
  const offered = () => { const l = m.ticket ? slots.filter(x => m.ticket.slots.includes(x.id)) : first ? slots : slots.filter(x => m.team.length && m.team.every(p => people.find(q => q.id === p)?.slots.includes(x.id))); return l.map(x => x.id); };
  /** Someone who must be present is not certain about this time. Only the last stage is told, and without a name. */
  const loose = j => last && !first && !!(m.ticket ? m.ticket.maybe : m.team.flatMap(p => people.find(q => q.id === p)?.maybe ?? []))?.includes(j);
  /** The times that can be attended, in the order in which they are pressed. Only in the last stage, because it leads to one final time. */
  const prefBox = h('div'), able = () => offered().filter(j => m.a[j] === 'y' || m.a[j] === 'm');
  function paintPrefs() {
    const l = able(); m.order = m.order.filter(j => l.includes(j));
    prefBox.replaceChildren(...(l.length < 2 ? [] : [h('fieldset.goal.prefs', h('legend', 'Your preference (optional)'), h('p.quiet', 'Press the times in your order of preference, starting with the one that suits you best. Press a time again to take it out. The organiser selects the final time.'),
      l.map(j => { const k = m.order.indexOf(j) + 1; return h('button', { type: 'button', 'aria-pressed': String(k > 0), 'aria-label': `${long(j)}: ${k ? `preference ${k}` : 'no preference'}`, onclick: () => { m.order = k ? m.order.filter(x => x !== j) : [...m.order, j]; paintPrefs(); prefBox.querySelectorAll('button')[l.indexOf(j)].focus({ preventScroll: true }); } }, h('b', k ? String(k) : '–'), h('span', long(j), loose(j) && h('small', 'Not yet confirmed'))); }))]));
  }
  const prefs = () => (last && !first && m.order.length ? { prefs: Object.fromEntries(m.order.map((j, i) => [j, i + 1])) } : {});
  const send = data => act(async () => {
    const rid = m.rid || `${await db.guestReady()}_${sid}`, name = m.ticket ? m.ticket.name || `ID ${m.code.trim()}`.slice(0, 80) : m.name.trim();
    const final = m.mine && (await db.getCascadeResponse(poll.id, rid))?.reasons?.final; // The organiser may have selected it while this page was open.
    await db.submitCascade(poll, rid, { name, stage: sid, cat: m.ticket?.cat ?? m.cat, team: m.needs, ...(m.ticket ? { ticket: m.ticket.ticket } : {}), ...(final ? { reasons: { final } } : {}), ...data() });
    m.rid = rid; m.mine = await db.getCascadeResponse(poll.id, rid); m.sent = true; page(); scrollTo(0, 0);
  });
  const day = (list, row) => S.groupByDay(list.map(j => byId.get(j)), tz).map(d => h('div', h('h3.day-h', d.label), d.slots.map(x => row(x.id))));
  const marks = list => [day(list, j => { const x = byId.get(j), box = h('div.slot.three'); const paint = () => { box.dataset.a = m.a[j] ?? ''; box.replaceChildren(h('div.time', x.allDay ? h('b', 'Whole day') : [h('b', S.fmtClock(x.start, tz)), h('small', S.fmtTime(x, tz).slice(6))]), ...['y', 'm', 'n'].map((v, i) => tick(v, m.a[j] === v, long(j), () => { if (m.a[j] === v) delete m.a[j]; else m.a[j] = v; paint(); if (last && !first) paintPrefs(); box.children[i + 1].focus({ preventScroll: true }); })), ...(loose(j) ? [h('small.loose', 'Not yet confirmed')] : [])); }; paint(); return box; })];
  const left = list => { const k = list.filter(j => !m.a[j]).length; if (k) toast(`${n(k, 'time')} still ${k === 1 ? 'needs' : 'need'} an answer.`); return k > 0; };
  const nameBox = () => h('label.field', h('span', 'Your name or nickname'), h('input', { type: 'text', value: m.name, maxlength: 60, autocomplete: 'name', oninput: e => { m.name = e.target.value; } }));
  const catBox = () => st.cats.length > 1 && h('label.field', h('span', 'Your category'), h('select', { onchange: e => { m.cat = e.target.value; } }, st.cats.map(c => h('option', { value: c.id, selected: c.id === m.cat }, c.name || 'Other'))));
  // Said before anything is sent, and true for whichever way the organiser sets up what follows.
  const privacy = () => h('p.quiet.private', last ? 'Only the organiser can see your name and answers.' : 'The organiser can see your name and answers, and uses them to offer times to later respondents. The organiser may show your name and available times to those who need you to be present. They may also see that a time is not yet confirmed if you mark it as maybe.', m.ticket || (open && poll.byId) ? ' Only the organiser can see the list of IDs. Keep yours to yourself, because someone else who has it could respond in your place.' : '');
  const submit = data => h('button.primary.big', { type: 'button', onclick: send(data) }, 'Submit response');

  function sent() {
    const final = byId.get(m.mine.reasons?.final), those = v => slots.filter(x => m.mine.answers[x.id] === v).map(x => S.fmtSlot(x, tz)), yes = those('y'), maybe = those('m'), liked = m.order.filter(j => byId.has(j) && ['y', 'm'].includes(m.mine.answers[j]));
    draw(m.mine.ask ? h('div.al-issue.info', h('b', 'Request sent to the organiser'), h('p', 'Open the same link again later to see whether a time has become available.')) : h('div.al-issue.ok', h('b', 'Response submitted'), last && !final && h('p', 'Open the same link again later to see the final time that the organiser selects.')), m.mine.name && h('p', h('b', m.ticket && !m.ticket.name ? '' : 'Name: '), m.mine.name),
      final && h('section.final', h('h2', 'Your final time'), h('p', h('b', S.fmtSlot(final, tz))), addToCalendar(poll, [final], linkFor(poll.id, sid), { tz })), !m.mine.ask && h('p', h('b', 'Available: '), yes.length ? and(yes) : 'none'), maybe.length > 0 && h('p', h('b', 'Maybe: '), and(maybe)), liked.length > 0 && h('p', h('b', 'Preference: '), liked.map((j, i) => `${i + 1}. ${long(j)}`).join('; ')),
      !open && h('p.quiet', 'Responses can no longer be changed here. Contact the organiser if something has changed.'), h('div.acts', open && h('button', { type: 'button', onclick: step(() => { m.sent = false; m.step = m.ticket ? 2 : 1; }) }, 'Edit response'), open && withdrawButton(poll, { ...m.mine, id: m.rid }), m.ticket && h('button', { type: 'button', onclick: step(() => { Object.assign(m, { sent: false, ticket: null, code: '', rid: '', needs: [], mine: null, a: {}, step: 1 }); }) }, 'Use another ID')), open && h('p.quiet', 'To change it later, open the same link again in this browser.'));
  }
  function page() {
    if (m.sent && m.mine) return sent();
    if (!open) return draw(h('div.al-issue.info', h('b', 'This form is not open'), h('p', 'The organiser has not opened it yet, or has closed it. Your link stays the same.')));
    if (m.other) return draw(h('div.al-issue.info', h('b', 'This ID has already been used'), h('p', 'For privacy, a response can only be opened in the browser that sent it. Contact the organiser if it was not you, or if you need to respond again from here.')), h('div.acts', h('button', { type: 'button', onclick: step(() => { Object.assign(m, { other: false, ticket: null, code: '', rid: '', step: 1 }); }) }, 'Use another ID')));
    if (first) return draw(zone(), h('p', 'Fill in your details and mark when you are available. Use “Maybe” for a time that you could attend if necessary.'), nameBox(), catBox(), marks(slots.map(x => x.id)), privacy(), h('div.acts', guard(() => named() || left(slots.map(x => x.id)), () => ({ answers: m.a }))));
    if (m.step === 1 && poll.byId) {
      const go = act(enter); return draw(steps(0), h('p', 'Enter the ID that you received from the organiser. The next step shows only the times that are available to you.'), h('label.field', h('span', 'ID'), h('input.idbox', { type: 'text', value: m.code, maxlength: 40, autocomplete: 'off', autocapitalize: 'characters', spellcheck: 'false', 'aria-invalid': m.wrong ? 'true' : null, 'aria-describedby': m.wrong ? 'id-wrong' : null, oninput: e => { m.code = e.target.value; }, onkeydown: e => { if (e.key === 'Enter') { e.preventDefault(); go(); } } })), m.wrong && h('div.al-issue', { id: 'id-wrong', role: 'alert' }, h('b', 'ID not accepted'), h('p', m.wrong)), privacy(), h('div.acts', h('button.primary.big', { type: 'button', onclick: go }, 'Continue')));
    }
    if (m.step === 1) {
      const groups = [...new Set(people.map(p => p.cat))];
      return draw(steps(0), h('p', 'Select everyone who must be present. The next step shows only the times that suit all of them.'), nameBox(), catBox(), groups.map(g => h('fieldset.goal', h('legend', g), people.filter(p => p.cat === g).map(p => h('label.check', h('input', { type: 'checkbox', checked: m.team.includes(p.id), onchange: e => { m.team = e.target.checked ? [...m.team, p.id] : m.team.filter(x => x !== p.id); } }), h('span', p.name))))), !people.length && h('p', 'Nobody can be selected yet. Contact the organiser.'), privacy(),
        h('div.acts', h('button.primary.big', { type: 'button', onclick: act(async () => { if (named()) return; if (!m.team.length) return toast('Select at least one person.'); m.needs = [...new Set(m.team.flatMap(p => [p, ...(people.find(q => q.id === p)?.needs ?? [])]))]; m.step = 2; page(); scrollTo(0, 0); }) }, 'Continue')));
    }
    const list = offered(), back = h('button', { type: 'button', onclick: step(() => { Object.assign(m, m.ticket ? { ticket: null, code: '', rid: '', needs: [], mine: null, a: {} } : {}, { step: 1 }); }) }, m.ticket ? 'Use another ID' : 'Edit your details');
    const top = [steps(1), (m.ticket ? m.ticket.name : m.name) && h('p', h('b', 'Name: '), m.ticket ? m.ticket.name : m.name), m.ticket ? m.ticket.with.length > 0 && h('p', h('b', 'Must be present: '), and(m.ticket.with)) : h('p', h('b', 'Must be present: '), and(m.team.map(p => people.find(q => q.id === p)?.name).filter(Boolean))), zone()];
    if (!list.length) return draw(top, h('div.al-issue', h('b', 'No time is available to you'), h('p', 'The organiser can add another time or change the availability.'), h('div.acts', h('button.primary', { type: 'button', onclick: send(() => ({ answers: {}, ask: true })) }, 'Ask the organiser for another time'), back)));
    const count = h('b', `${n(list.length, 'time')} ${list.length === 1 ? 'is' : 'are'} available to you.`);
    if (last) paintPrefs();
    draw(top, h('p', count, ' Mark when you can attend. Use “Maybe” for a time that you could attend if necessary.'), list.some(loose) && h('p', h('b', 'Not yet confirmed'), ' means that someone who must be present is not certain about that time.'), marks(list), last && prefBox, privacy(), h('div.acts', guard(() => left(list), () => ({ answers: Object.fromEntries(list.map(j => [j, m.a[j]])), ...prefs() })), back));
  }
  const named = () => { if (!m.name.trim()) toast('Fill in your name or nickname.'); return !m.name.trim(); };
  /** The submit button, which first checks whether anything is missing. */
  function guard(stop, data) { const b = submit(data); b.addEventListener('click', e => { if (stop()) e.stopImmediatePropagation(); }, { capture: true }); return b; }

  if (open && poll.people) people = (await db.getPeople(poll.id)).sort((a, b) => a.name.localeCompare(b.name));
  if (m.code && (poll.byId || !open)) { await enter(); if (!m.ticket) page(); }
  else { if (uid && !(open && poll.byId)) { m.rid = `${uid}_${sid}`; take(await db.getCascadeResponse(poll.id, m.rid)); if (m.mine) { m.sent = true; m.team = m.team.filter(p => !people.length || people.some(q => q.id === p)); m.needs = [...m.team]; } } page(); }
}

/**
 * The example on the home page: each time is a row of arrows, with one block for each of three people. Available and maybe end in a point
 * that fits into the next block. After "not available" the rest of the row is shaded, and the last block always has a flat end.
 */
export function cascadeExample() {
  const T = ['Mon 09:00', 'Mon 14:00', 'Tue 11:00', 'Thu 09:00', 'Thu 14:00'], who = ['Judge', 'Mentor', 'Presenter'], a = [['y', 'n', 'y', 'y', 'y'], ['y', 'y', 'y', 'n', 'm'], ['', '', '', '', '']], el = h('div.casc');
  let now = 2; // Whose turn it is. The answers of this person have only an outline in their colour, because they can still change.
  const draw = focus => {
    const open = (p, i) => a.slice(0, p).every(l => l[i] === 'y' || l[i] === 'm'), all = T.filter((_, i) => a.every(l => l[i] === 'y')), some = T.filter((t, i) => open(3, i) && !all.includes(t));
    const block = (p, i) => {
      const v = a[p][i], pass = p < 2 && v !== 'n';
      if (!open(p, i)) return open(p - 1, i) && h(`span.hatch.s${3 - p}`, { role: 'img', 'aria-label': `${T[i]} can no longer be booked` });
      return h(`button.seg${p === now ? '.own' : ''}.${v || 'ask'}${p ? '.on' : ''}${pass ? '.pass' : ''}`, { type: 'button', 'data-k': `${p}-${i}`, 'aria-label': `${who[p]}, ${T[i]}: ${v ? S.DATES[v].toLowerCase() : 'not answered'}`,
        // The last person starts without answers, and can also clear one.
        onclick: () => { a[p][i] = v === 'n' && p === 2 ? '' : NEXT[v] ?? 'y'; now = p; draw(`${p}-${i}`); } }, p === now && v && h('i.rim'), h('span', v ? icon(v) : 'Select'));
    };
    el.replaceChildren(h('p.lead', 'Press a block to change it. The underlined person is selecting now. A maybe passes the time on, and diagonal lines mean that it can no longer be booked.'),
      h('div.fl-row.fl-head', h('b', 'Time'), who.map((x, p) => h(p === now ? 'b.now' : 'b', h('span', x)))), ...T.map((t, i) => h('div.fl-row', { role: 'group', 'aria-label': t }, h('b', t), who.map((_, p) => block(p, i)))),
      h('div', { role: 'status' }, h('p', h('b', 'Suits everyone: '), all.length ? `${and(all)}.` : 'no time yet.'), some.length > 0 && h('p', h('b', 'Possible, with a maybe: '), `${and(some)}.`)));
    if (focus) el.querySelector(`[data-k="${focus}"]`)?.focus({ preventScroll: true });
  };
  draw(); return el;
}
