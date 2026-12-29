import { h, toast } from './dom.js';
import { shade, tone } from './display.js';
import { METHODS, assign, byTurn } from './assign.js';
import * as S from './slots.js';
import { calendarList } from './addtocalendar.js';

export const and = l => (l.length < 2 ? l.join('') : `${l.slice(0, -1).join(', ')} and ${l.at(-1)}`), n = (k, one, many = `${one}s`) => `${k} ${k === 1 ? one : many}`;
const X = null;
/** A window that asks one thing. `shut` closes it. */
export function dialog(title, text, ...body) { const d = h('dialog.ask', { onclose: () => d.remove() }, h('h2', title), text && h('p.quiet', text), body); document.body.append(d); d.showModal(); d.shut = () => d.close(); return d; }

/**
 * The allocation of a preference ranking, on the organiser's page only. It gives everyone one of the times, which the organiser
 * can change. Nothing is sent. `saved` is what `save` kept before, with the ids of responses and times.
 */
export function allocation({ poll, responses, tz, saved, save, xlsx, file, invitees, url }) {
  const all = S.sortSlots(poll.slots), slots = all.map(x => ({ d: S.fmtDay(x, tz).replace(/ \d{4}$/, ''), time: S.fmtTime(x, tz), from: x.allDay ? 'Whole day' : S.fmtClock(x.start, tz), rest: x.allDay ? '' : S.fmtTime(x, tz).slice(5) })), places = S.placesIn(poll);
  const short = j => `${slots[j].d}, ${slots[j].from}`, long = j => `${slots[j].d}, ${slots[j].time}`;
  // A time without a number counts as the choice after the last numbered one, and is shown as no preference.
  const people = responses.map(r => {
    const order = S.orderOf(poll, r.answers), any = new Set(all.flatMap((x, j) => (order.includes(x.id) || r.answers[x.id] === 'n' ? [] : [j])));
    return { id: r.id, name: r.name, any, ranks: all.map((x, j) => (r.answers[x.id] === 'n' ? X : any.has(j) ? order.length + 1 : order.indexOf(x.id) + 1)) };
  });
  const slotAt = id => { const j = all.findIndex(x => x.id === id); return j < 0 ? null : j; };
  const load = () => {
    const at = { method: saved?.method in METHODS ? saved.method : 'fit', seed: saved?.seed ?? 1, limit: saved?.limit ?? true, spaces: all.map(x => saved?.spaces?.[x.id] ?? null), setup: false, got: null, mine: {}, fine: [], stale: '' };
    if (!saved?.got) return at;
    at.got = people.map(p => slotAt(saved.got[p.id]));
    // A place on a time that the organiser has since removed is no longer kept.
    people.forEach((p, i) => { if (p.id in (saved.mine ?? {}) && (saved.mine[p.id] === null || slotAt(saved.mine[p.id]) !== null)) at.mine[i] = slotAt(saved.mine[p.id]); if (saved.fine?.includes(p.id)) at.fine.push(i); });
    const late = responses.filter(r => !(r.id in saved.got) || r.updatedAt > saved.at).map(r => r.name), gone = Object.keys(saved.got).some(id => !responses.some(r => r.id === id)) || Object.values(saved.got).some(x => x !== null && slotAt(x) === null);
    at.stale = late.length ? `${late.length > 3 ? `${late.length} people` : and(late)} responded after this allocation was made` : gone ? 'The responses or times have changed since this allocation was made' : '';
    if (at.stale) at.since = saved.at;
    return at;
  };
  let s = load(), view = 'time', past = [], open = false, compare = false; const el = h('div.allocation');
  /** Saves by id, so that a new response or time never shifts the places of others. */
  let shared = saved?.shared ?? null, line = Promise.resolve(); // What respondents see now, as the time of each response.
  const queue = (data, share) => { line = line.catch(() => {}).then(() => save(data, share)); return line.catch(e => { console.error(e); toast('The allocation could not be saved. Check your connection and reload the page.'); throw e; }); };
  const got = () => Object.fromEntries(people.map((p, i) => [p.id, s.got[i] === null ? null : all[s.got[i]].id]));
  const keep = share => queue({ shared, method: s.method, seed: s.seed, limit: s.limit, spaces: Object.fromEntries(all.flatMap((x, j) => (s.spaces[j] === null ? [] : [[x.id, s.spaces[j]]]))),
    got: s.got && Object.fromEntries(people.map((p, i) => [p.id, s.got[i] === null ? null : all[s.got[i]].id])), mine: Object.fromEntries(Object.entries(s.mine).map(([i, j]) => [people[i].id, j === null ? null : all[j].id])), fine: s.fine.map(i => people[i].id), at: s.stale ? s.since : Date.now() }, share).catch(() => {});
  /** Spaces at a time. An empty box, or no limit at all, means any number. */
  const cap = j => (s.limit ? s.spaces[j] ?? Infinity : Infinity), endless = () => slots.every((_, j) => cap(j) === Infinity), room = j => (cap(j) === Infinity ? 'No limit' : `${n(cap(j) - count(j), 'space')} free`);
  const count = j => s.got.filter(x => x === j).length, name = i => people[i].name, rank = (i, j) => people[i].ranks[j];
  const step = fn => { past.push(structuredClone(s)); fn(); keep(); draw(); };
  /** Describes every method, and lets the organiser choose one from there. */
  function about() { const d = dialog('Allocation methods', null, Object.entries(METHODS).map(([k, [t, how, why]]) => h(k === s.method ? 'div.about.now' : 'div.about', h('b', t), h('p', how), h('p.quiet', why), k === s.method ? h('small', 'Selected') : h('button', { 'aria-label': `Use ${t}`, onclick: () => { d.shut(); useMethod(k); } }, 'Use this method'))), h('div.acts', h('button', { onclick: () => d.shut() }, 'Close'))); }
  const useMethod = v => (s.got ? step(() => { s.method = v; solve(); }) : (s.method = v, draw()));
  /** Shares out the spaces. People whom the organiser placed keep their time. */
    function result(method) {
      const held = i => i in s.mine, rest = people.map((_, i) => i).filter(i => !held(i)), left = slots.map((_, j) => Math.max(0, cap(j) - Object.values(s.mine).filter(x => x === j).length));
      const got = assign(rest.map(i => people[i].ranks), left, method, s.seed);
      return people.map((_, i) => (held(i) ? s.mine[i] : got[rest.indexOf(i)]));
    }
    function solve() { s.got = result(s.method); s.fine = []; s.stale = ''; }
  /** Everyone and every time that stands in the way of a person without a time. */
  function blocked(i) {
    const who = new Set([i]), times = new Set(), todo = [i]; let free = false;
    while (todo.length) { const p = todo.pop(); slots.forEach((_, j) => { if (rank(p, j) === X || times.has(j)) return; times.add(j); if (count(j) < cap(j)) free = true; s.got.forEach((x, q) => { if (x === j && !(q in s.mine) && !who.has(q)) { who.add(q); todo.push(q); } }); }); }
    return { times: [...times].sort(), who, free };
  }
  function issues() {
    const out = [], box = (title, text, ...acts) => out.push(h('div.al-issue', { role: 'group' }, h('b', title), h('p', text), acts.length > 0 && h('div.acts', acts)));
    const add = (j, named) => h('button', { onclick: () => step(() => { s.spaces[j]++; if (count(j) < cap(j)) solve(); }) }, named ? `Add a space on ${short(j)}` : 'Add a space');
    slots.forEach((_, j) => { const c = count(j); if (c <= cap(j)) return; const held = Object.values(s.mine).filter(x => x === j).length;
      box(`${short(j)} has too many people`, `${n(c, 'person', 'people')} for ${n(cap(j), 'space')}: ${and(s.got.flatMap((x, i) => (x === j ? [name(i)] : [])))}.`, add(j), held <= cap(j) && h('button', { onclick: () => step(solve) }, 'Move someone else automatically')); });
    s.got.forEach((j, i) => { if (j !== null && rank(i, j) === X) box(`${name(i)} can’t attend ${short(j)}`, 'You placed them there.', h('button', { onclick: () => pick(i) }, `Move ${name(i)}`)); });
    const groups = new Map(); s.got.forEach((j, i) => { if (j !== null || s.fine.includes(i) || i in s.mine) return; const b = blocked(i), key = b.times.join(); const g = groups.get(key) ?? { ...b, none: [], all: new Set() }; b.who.forEach(x => g.all.add(x)); g.none.push(i); groups.set(key, g); });
    for (const g of groups.values()) {
      const no = and(g.none.map(name)), head = `${no} ${g.none.length === 1 ? 'has' : 'have'} no time`, leave = h('button', { onclick: () => step(() => s.fine.push(...g.none)) }, `Leave ${no} without a time`);
      if (!g.times.length) { box(head, 'They can’t attend any of the times.', leave); continue; }
      if (g.free && byTurn(s.method)) { box(head, `This can happen with “${METHODS[s.method][0]}”. Another method may find a time for more people.`, h('button', { onclick: () => step(() => { s.method = 'fit'; solve(); }) }, `Use “${METHODS.fit[0]}”`), leave); continue; }
      if (g.free) { box(head, 'There is now space for them.', h('button', { onclick: () => step(solve) }, 'Allocate a time'), leave); continue; }
      const total = g.times.reduce((a, j) => a + cap(j), 0), one = g.times.length === 1, pure = !g.times.some(j => Object.values(s.mine).includes(j)), names = [...g.all].sort((a, b) => a - b).map(name), when = g.times.length === slots.length ? 'these times' : and(g.times.map(short));
      box(head, pure ? `${names.length > 5 ? n(names.length, 'person', 'people') : and(names)} can only attend ${when}, and there ${total === 1 ? 'is' : 'are'} ${n(total, 'space')}${one ? '' : ' in total'}.` : `${when} ${one ? 'is' : 'are'} full, and they can’t attend another time.`, g.times.slice(0, 3).map(j => add(j, !one)), leave);
    }
    return out;
  }
  const any = (i, j) => !!people[i].any.has(j), nth = (i, j) => (any(i, j) ? 'no preference' : `${S.nth(rank(i, j))} choice`);
  const badge = (i, j) => { const r = j === null ? X : rank(i, j); return r === X ? h('i.no', j === null ? '–' : '×') : h('i', tone(r, places), any(i, j) ? '○' : S.nth(r)); };
  function pick(i) {
    const at = s.got[i], d = dialog(`Move ${name(i)}`, at === null ? 'No time.' : `Currently on ${short(at)}${rank(i, at) === X ? '.' : `, ${any(i, at) ? 'no preference' : `their ${nth(i, at)}`}.`}`,
      slots.map((t, j) => h(j === at ? 'button.mvrow.sel' : 'button.mvrow', { disabled: j === at, onclick: () => { d.shut(); move(i, j); } }, badge(i, j), h('span', h('b', `${t.time}`), t.d), h('em', j === at ? 'Current time' : rank(i, j) === X ? 'Can’t attend' : count(j) < cap(j) ? room(j) : 'Full'))),
      at !== null && h('button.mvrow.plain', { onclick: () => { d.shut(); move(i, null); } }, 'No time'),
      i in s.mine && h('button.mvrow.plain', { onclick: () => { d.shut(); step(() => { delete s.mine[i]; solve(); }); } }, 'Allocate automatically'),
      h('div.acts', h('button', { onclick: () => d.shut() }, 'Cancel')));
  }
  function move(i, j, sure = false) {
    const at = s.got[i], put = () => { s.got[i] = j; s.mine[i] = j; };
    if (j !== null && rank(i, j) === X && !sure) { const d = dialog(`${name(i)} can’t attend ${short(j)}`, 'They marked this time as “Can’t attend”.', h('div.acts', h('button', { onclick: () => { d.shut(); move(i, j, true); } }, 'Place them there anyway'), h('button.primary', { onclick: () => d.shut() }, 'Cancel'))); return draw(); }
    if (j === null || count(j) < cap(j)) return step(put);
    const row = (a, b, fn, off) => h('button', { disabled: off, onclick: () => { d.shut(); step(fn); } }, h('span', a), h('small', b));
    const d = dialog(`${short(j)} is full`, `Choose how to make space for ${name(i)}.`, h('div.stack',
      at !== null && s.got.map((x, q) => x === j && row(`Swap with ${name(q)}`, rank(q, at) === X ? `Can’t attend ${short(at)}` : `Gets ${short(at)}, ${any(q, at) ? 'no preference' : `their ${nth(q, at)}`}`, () => { put(); s.got[q] = s.mine[q] = at; }, rank(q, at) === X)),
      Object.values(s.mine).filter(x => x === j).length < cap(j) && row('Move someone else automatically', 'GatherSlot finds the change that affects the rankings least', () => { put(); solve(); }),
      row('Add a space', `${short(j)} gets ${n(cap(j) + 1, 'space')}`, () => { put(); s.spaces[j]++; }), row('Place them there anyway', 'This exceeds the number of spaces', put)), h('div.acts', h('button', { onclick: () => d.shut() }, 'Cancel')));
    draw();
  }
  const mark = i => i in s.mine && h('small.pinned', 'Placed by you');
  const VIEWS = {
    time: () => h('div.al-times', slots.map((t, j) => { const c = count(j); return h(c > cap(j) ? 'div.al-time.over' : 'div.al-time', h('div.al-head', h('small', t.d), h('b', `${t.time}`), h('small', c > cap(j) ? `${n(c, 'person', 'people')}, ${n(cap(j), 'space')}` : cap(j) === Infinity ? n(c, 'person', 'people') : `${c} of ${n(cap(j), 'space')}`)),
      s.got.map((x, i) => x === j && h('div.al-p', badge(i, j), h('span', name(i), mark(i)), h('button.mv', { 'aria-label': `Move ${name(i)}`, onclick: () => pick(i) }, 'Move'))), Array.from({ length: cap(j) === Infinity ? 0 : Math.max(0, cap(j) - c) }, () => h('div.al-p.free', 'Free'))); }),
      s.got.includes(null) && h('div.al-time', h('div.al-head', h('small', 'Without'), h('b', 'No time'), h('small', n(s.got.filter(x => x === null).length, 'person', 'people'))), s.got.map((x, i) => x === null && h('div.al-p', badge(i, null), h('span', name(i), mark(i)), h('button.mv', { 'aria-label': `Move ${name(i)}`, onclick: () => pick(i) }, 'Give a time'))))),
    person: () => h('div.al-people', s.got.map((j, i) => h('div.al-row', h('b', name(i), mark(i)), h('select', { 'aria-label': `Time for ${name(i)}`, onchange: e => move(i, e.target.value === '' ? null : +e.target.value) }, h('option', { value: '', selected: j === null }, 'No time'), slots.map((_, k) => h('option', { value: k, selected: k === j }, `${long(k)}${rank(i, k) === X ? ' (can’t attend)' : ` (${any(i, k) ? 'no preference' : S.nth(rank(i, k))})`}`))),
      j === null || rank(i, j) === X ? h('span.badge', j === null ? 'No time' : 'Can’t attend') : h('span.badge', tone(rank(i, j), places), any(i, j) ? 'Any time' : nth(i, j))))),
    table: () => h('div.scroll', h('table.grid.fit', h('thead', h('tr', h('th', 'Name'), slots.map((t, j) => h('th', h('span', t.d), h('b', t.from, h('span.wide-only', t.rest)), h('small', cap(j) === Infinity ? String(count(j)) : `${count(j)} of ${cap(j)}`))))),
      h('tbody', people.map((_, i) => h('tr', h('th', name(i), mark(i)), slots.map((_, j) => { const r = rank(i, j), on = s.got[i] === j; return h(`td.pcell${r === X ? '.n' : '.r'}${on ? '.al-got' : ''}`, r === X ? {} : tone(r, places), h('button', { 'aria-pressed': String(on), 'aria-label': `${name(i)}, ${long(j)}, ${r === X ? 'can’t attend' : nth(i, j)}`, onclick: () => !on && move(i, j) }, r === X ? [h('span.wide-only', 'Can’t attend'), h('span.small-only', '×')] : any(i, j) ? '○' : S.nth(r))); })))))),
  };
  const spacesForm = () => { const put = fn => (s.got ? step(() => { fn(); solve(); }) : (fn(), draw()));
    return [h('fieldset.goal', h('legend', 'Number of people at each time'), [[false, 'No limit', 'Any number of people can be allocated the same time.'], [true, 'Limited', 'Each time has a number of spaces.']].map(([v, t, d]) => h('label.check', h('input', { type: 'radio', name: 'limit', checked: s.limit === v, onchange: () => put(() => { s.limit = v; }) }), h('span', h('b', t), h('small', d))))),
      s.limit && h('div', h('div.space-head', h('b', 'Time'), h('b', 'Spaces')), h('div.spaces', slots.map((_, j) => h('label', h('span', long(j)), h('input', { type: 'number', inputmode: 'numeric', min: 0, max: 99, placeholder: 'No limit', value: s.spaces[j] ?? '', onchange: e => { const t = e.target.value.trim(); put(() => { s.spaces[j] = t === '' ? null : Math.max(0, Math.min(99, Math.floor(+t) || 0)); }); } })))), h('p.quiet', 'Leave a box empty if that time has no limit.'))]; };
  const methodPick = () => h('div.method', h('label', { for: 'method' }, h('b', 'Allocation method')), h('div.with-info', h('select', { id: 'method', onchange: e => useMethod(e.target.value) }, Object.entries(METHODS).map(([k, [t]]) => h('option', { value: k, selected: k === s.method }, t))), h('button.info-btn', { 'aria-label': 'Describe the allocation methods', title: 'Describe the allocation methods', onclick: about }, 'i')));
  function comparison() {
    const line = k => { const got = result(k), n = r => got.filter((j, i) => j !== null && !any(i, j) && rank(i, j) === r).length, low = Math.max(0, ...got.map((j, i) => (j === null || any(i, j) || rank(i, j) === X ? 0 : rank(i, j)))); return h(k === s.method ? 'tr.now' : 'tr', h('th', METHODS[k][0]), h('td', `${got.filter(j => j !== null).length} of ${got.length}`), h('td', String(n(1))), h('td', low ? S.nth(low) : '–')); };
    return h('details', { open: compare, ontoggle: e => { compare = e.target.open; } }, h('summary', 'Compare methods'), h('div.scroll', h('table.grid.fit.compare', h('thead', h('tr', ['Method', 'Have a time', 'First choice', 'Lowest choice'].map(t => h('th', t)))), h('tbody', Object.keys(METHODS).map(line)))));
  }
  const start = () => { const gone = Object.keys(shared ?? {}).map(id => [id, null]); saved = shared = null; s = load(); past = []; queue(null, gone).catch(() => {}); draw(); };
  /** Shows each respondent their own time on the poll page, or takes that back. */
  function publish(on) { const before = shared ?? {}; shared = on ? got() : null; keep([...new Set([...Object.keys(before), ...Object.keys(shared ?? {})])].filter(id => (before[id] ?? null) !== (shared?.[id] ?? null)).map(id => [id, shared?.[id] ?? null])); draw(); toast(on ? 'Respondents can now see their own time.' : 'Respondents no longer see a time.'); }
  const sharing = () => { const now = got(), same = shared && [...new Set([...Object.keys(now), ...Object.keys(shared)])].every(id => (now[id] ?? null) === (shared[id] ?? null));
    return h('div.state', h('span', h('b', !shared ? 'Not visible to respondents' : same ? 'Visible to respondents' : 'Changed since you confirmed it'), h('small', !shared ? 'After you confirm, each respondent sees only their own time when they open the link again in the same browser, and can add it to their calendar. Nothing is emailed.' : same ? 'Each respondent sees only their own time when they open the link again in the same browser.' : 'Respondents still see the time that you confirmed earlier.')),
      h('div.acts', !same && h('button.primary', { onclick: () => publish(true) }, shared ? 'Confirm the changes' : 'Confirm and show times'), shared && h('button', { onclick: () => publish(false) }, 'Hide the times'))); };
  const excel = () => xlsx(`${file}-allocation`, [['Name', 'Allocated time', 'Choice'], ...people.map((p, i) => { const j = s.got[i]; return [p.name, j === null ? 'No time' : S.fmtSlot(all[j], tz), j === null ? '' : rank(i, j) === X ? S.CANT : any(i, j) ? 'No preference' : rank(i, j)]; })], null, // Numbers, so that Excel can sort them.
    { from: 2, words: [...Array.from({ length: Math.min(8, places) }, (_, i) => [i + 1, ...shade(i + 1, places, 'light', 'standard')]), ['No preference', ...S.TINTS.m], [S.CANT, ...S.TINTS.n], ['No time', ...S.TINTS.n]] });
  const none = () => h('p.promise', 'With no limit, everyone receives their first choice, and no method is needed.');
  function draw() {
    if (!s.got && !s.setup) return el.replaceChildren(h('div.alloc', h('h2', 'Allocation'), h('p', 'Give each person one of the times, based on the rankings. This is optional, and respondents do not see it.', S.isOpen(poll) && ' The poll can stay open, and the allocation can be updated when more people respond.'), h('button.primary', { onclick: () => { s.setup = true; draw(); } }, 'Allocate times')));
    if (!s.got) return el.replaceChildren(h('h2', 'Allocation'), ...spacesForm().filter(Boolean), endless() ? none() : methodPick(), h('div.acts', h('button.primary.big', { onclick: () => step(solve) }, 'Suggest an allocation'), h('button', { onclick: () => { s.setup = false; draw(); } }, 'Cancel')));
    const received = r => s.got.filter((j, i) => j !== null && !any(i, j) && rank(i, j) === r).length, has = s.got.filter(j => j !== null).length, words = ['first', 'second', 'third', 'fourth', 'fifth'].map((w, k) => [received(k + 1), w]).filter(x => x[0]);
    const bad = issues(), moved = Object.keys(s.mine).length > 0;
    el.replaceChildren(...[h('h2', 'Suggested allocation'),  endless() ? none() : methodPick(), s.method === 'draw' && !endless() && h('button', { onclick: () => step(() => { s.seed = crypto.getRandomValues(new Uint32Array(1))[0] >>> 1; solve(); }) }, 'Draw again'),
      h('p.result', h('b', has === people.length ? 'Everyone has a time.' : `${has} of ${people.length} people have a time.`), words.length ? ` ${and(words.map(([k, w], i) => `${k} received their ${w}${i ? '' : ' choice'}`))}.` : ''),
      s.stale && h('div.al-issue.info', h('b', s.stale), h('p', 'Nothing has changed yet. People whom you placed keep their time.'), h('div.acts', h('button.primary', { onclick: () => step(solve) }, 'Update the allocation'))),
      bad.length > 0 && [h('h3.todo', n(bad.length, 'decision needed', 'decisions needed')), bad],
      h('div.al-bar', h('div.views.al-views', { role: 'group', 'aria-label': 'Show the allocation' }, [['time', 'By time'], ['person', 'By person'], ['table', 'Table']].map(([k, t]) => h('button', { 'aria-pressed': String(view === k), onclick: () => { view = k; draw(); } }, t)))),
      h('p.quiet', view === 'table' ? 'A dark outline marks the allocated time. Press another time to move someone.' : view === 'time' ? '“1st” means that the time was the first choice of that person.' : 'Select another time to move someone.'), VIEWS[view](),
      h('div.acts', past.length > 0 && past.at(-1).got && h('button', { onclick: () => { s = past.pop(); keep(); draw(); } }, 'Undo'), moved && h('button', { onclick: () => step(() => { s.mine = {}; solve(); }) }, 'Undo all my changes'), h('button', { onclick: excel }, 'Download allocation'), h('button', { onclick: () => { if (confirm('Remove this allocation? The rankings stay.')) start(); } }, 'Remove allocation')),
      sharing(), calendarList(poll, people.flatMap((p, i) => (s.got[i] === null ? [] : [{ id: p.id, name: p.name, slots: [all[s.got[i]]], email: invitees.find(x => x.token === responses[i].invite)?.email }])), url, { file: `${file}-allocation`, tz }),
      !endless() && comparison(), h('details', { open, ontoggle: e => { open = e.target.open; } }, h('summary', 'Change the number of spaces'), spacesForm())].flat(Infinity).filter(Boolean));
  }
  draw(); if (s.got) el.excel = excel; return el;
}
