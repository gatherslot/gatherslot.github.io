import { h } from './dom.js';
import * as S from './slots.js';
import { icon } from './board.js';
import { setTone, swatches, tone } from './display.js';
import { glide, holdPage, lift } from './drag.js';
import { week } from './week.js';

const again = 'Then press your second choice, your third, and so on. Press a time again to take its number away.';
/** The layouts an organiser can choose from: `what` is for the organiser, `how` for the people who answer. */
export const LAYOUTS = {
  list: { name: 'Numbered list', what: 'People press the times from best to worst, and each time shows its number. The times stay under their own dates. Works with any number of times.',
    how: ['Press the time you like best. It gets number 1.', again, 'Press “Can’t attend” on a time that does not work for you.'] },
  sort: { name: 'Sortable list', what: 'All times are in one list, which people drag until the best is at the top. Everyone ranks every time they can attend. Best with up to about 8 times.',
    how: ['Drag the times until the best is at the top. The arrows move a time one place.', 'Press “Can’t attend” on a time that does not work for you. It moves out of the list.'] },
  board: { name: 'Ranking board', what: 'Times are cards next to a column of numbered places. People press a card or drag it to a place, and always see their order so far. Best with up to about 10 times.',
    how: ['Press a time to give it the next free place, or drag it by its dots to the place you want.', 'Drag a time to another place to change your order. Press it to take it back.', 'Press the cross on a time you can’t attend, or drag it to “Can’t attend”.'] },
  calendar: { name: 'Numbered calendar', what: 'The times are on a week calendar, and people press them from best to worst. Shows how the times lie in the week. Best when the days matter most.',
    how: ['Press the time you like best. It gets number 1.', again, 'Press the cross in the corner of a time you can’t attend.'] },
  podium: { name: 'Top three', what: 'People choose only their three best times and put them on a podium. The rest counts as no preference. Quickest to answer, and best with many times.',
    how: ['Press your best time, then your second and third. You can also drag them onto the steps by their dots.', 'Press a time on the steps to take it back.', 'Press the cross on a time you can’t attend, or drag it to “Can’t attend”.'] },
};

const longDay = (s, tz) => new Intl.DateTimeFormat('en-GB', { timeZone: s.allDay ? 'UTC' : tz, weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }).format(s.start);
const shortDay = (s, tz) => new Intl.DateTimeFormat('en-GB', { timeZone: s.allDay ? 'UTC' : tz, weekday: 'short', day: 'numeric', month: 'short' }).format(s.start);
const when = (s, tz) => [h('b', shortDay(s, tz)), h('small', S.fmtTime(s, tz))];

/**
 * The page on which someone ranks the times, in the layout of the poll. `read()` gives the answers and the reasons.
 * `missing()` says in words what is still open, or nothing.
 */
export function rankBoard(poll, answers = {}, reasons = {}, { tz, colours = null } = {}) {
  const kind = poll.rankBy, layout = LAYOUTS[kind], places = S.placesIn(poll), slots = S.sortSlots(poll.slots), byId = new Map(slots.map(s => [s.id, s]));
  const order = S.orderOf(poll, answers), cant = slots.filter(s => answers[s.id] === 'n').map(s => s.id), why = { ...reasons }, opened = new Set();
  const open = () => slots.filter(s => !order.includes(s.id) && !cant.includes(s.id));
  const ranked = order.length > 0;
  if (kind === 'sort') order.push(...open().map(s => s.id));
  let touched = ranked, cal = null, full = false;

  const lead = h('p.lead', { role: 'status' }), area = h('div.rank-area'), under = h('div');
  const el = h('div.board.ranking', h('ol.how', layout.how.map(t => h('li', t))),
    h('p.quiet', `You can add a reason to any time you rank or can’t attend.${kind === 'sort' ? '' : ' Times you leave out count as no preference.'}`), h('div.lead-row', lead, colours), area, under);
  holdPage(el);

  const drop = (list, id) => { const i = list.indexOf(id); if (i >= 0) list.splice(i, 1); };
  /** Puts a time in the order, with the times that cannot, or back among the open ones. */
  function put(id, where, k = order.length) {
    drop(order, id); drop(cant, id); touched = true; full = false;
    if (where === 'order') { order.splice(k, 0, id); order.splice(places); }
    if (where === 'cant') cant.push(id);
  }
  /** Draws again and keeps the keyboard on the same button. */
  function redraw() {
    const key = el.contains(document.activeElement) && document.activeElement.dataset.key;
    draw();
    if (key) el.querySelector(`[data-key="${key}"]`)?.focus({ preventScroll: true });
  }
  const change = (id, ...to) => glide(el, () => { put(id, ...to); redraw(); }, ['board', 'podium'].includes(kind) ? id : null);

  // ---- Parts that several layouts use
  const label = s => `${longDay(s, tz)}, ${S.fmtTime(s, tz)}`;
  const place = k => h('span.place', k ? String(k) : '');
  const openWhy = id => { opened.add(id); draw(); el.querySelector(`[data-why="${id}"]`).focus(); };
  const hasWhy = id => opened.has(id) || !!why[id];
  const whyLink = id => !hasWhy(id) && h('button.link.add-why', { type: 'button', 'data-key': `${id}:why`, 'aria-label': `Add a reason for ${label(byId.get(id))}`, onclick: () => openWhy(id) }, 'Add a reason');
  function whyField(id) {
    if (!hasWhy(id)) return null;
    const text = cant.includes(id) ? 'Why can’t you attend? (optional)' : 'Why this place? (optional)';
    return h('input.why', { 'data-why': id, value: why[id] ?? '', maxlength: 200, placeholder: text, 'aria-label': `${label(byId.get(id))}: ${text}`, oninput: e => { why[id] = e.target.value; } });
  }
  function cantButton(id) {
    const on = cant.includes(id);
    return h(on ? 'button.cant.on' : 'button.cant', { type: 'button', 'data-key': `${id}:cant`, 'aria-pressed': String(on), 'aria-label': `${label(byId.get(id))}: ${S.CANT}`, onclick: () => change(id, on ? (kind === 'sort' ? 'order' : 'open') : 'cant') }, icon('n'), S.CANT);
  }
  const lines = () => (order.length > 0 || (cant.length > 0 && kind === 'calendar')) && [h('div.day-head', h('h3', kind === 'podium' ? 'Reasons' : 'Order of preference')),
    [...order, ...(kind === 'calendar' ? cant : [])].map(id => { const k = order.indexOf(id) + 1; return [h(k ? 'div.line' : 'div.line.out', k ? tone(k, places) : {}, k ? place(k) : h('span.place', icon('n')), h('span.when', when(byId.get(id), tz)), whyLink(id)), whyField(id)]; })];

  // ---- Numbered list
  const drawList = () => S.groupByDay(slots, tz).map(d => h('section.day', { 'aria-label': d.label }, h('div.day-head', h('h3', longDay(d.slots[0], tz))), d.slots.map(s => {
    const k = order.indexOf(s.id) + 1, no = cant.includes(s.id);
    return [h(k ? 'div.rank-row.ranked' : no ? 'div.rank-row.out' : 'div.rank-row', k ? tone(k, places) : {},
      h('button.choose-rank', { type: 'button', 'data-key': `${s.id}:time`, 'aria-pressed': String(!!k), 'aria-label': `${label(s)}${k ? `: ${S.nth(k)} choice` : ''}`, onclick: () => change(s.id, k ? 'open' : 'order') },
        k || no ? place(k) : h('span.place', h('i.empty')), h('span.time', s.allDay ? h('b', 'All day') : [h('b', S.fmtClock(s.start, tz)), h('small', S.fmtTime(s, tz).slice(6))])), cantButton(s.id)),
    k || no ? h('div.why-row', whyLink(s.id), whyField(s.id)) : null];
  })));

  // ---- Sortable list
  function drawSort() {
    const list = h('div.sort-list'), n = order.length;
    const step = (id, by) => { const i = order.indexOf(id); if (order[i + by] === undefined) return; glide(el, () => { put(id, 'order', i + by); redraw(); }); };
    const grab = e => {
      const items = [...list.children], held = e.target.closest('.sort-item'), from = items.indexOf(held), id = held.dataset.id;
      let tops, size, middles, to = from;
      lift(e, { lock: true,
        start(scroll) {
          const boxes = items.map(x => x.getBoundingClientRect()), rows = items.map(x => x.firstChild.getBoundingClientRect());
          tops = boxes.map(b => b.top + scroll); size = boxes.map(b => b.height); middles = rows.map(b => b.top + scroll + b.height / 2); list.classList.add('making-room');
        },
        // Where each time belongs follows from the place of the card alone, so nothing can flicker between two places.
        move(at, ghost) {
          let next = from;
          items.forEach((x, i) => { if (i < from && at.top < middles[i]) next--; else if (i > from && at.bottom > middles[i]) next++; });
          if (next === to) return;
          to = next;
          items.forEach((x, i) => {
            const up = i > from && i <= to, down = i < from && i >= to, now = i === from ? to : up ? i - 1 : down ? i + 1 : i;
            const y = i === from ? (to > from ? tops[to] + size[to] - tops[from] - size[from] : tops[to] - tops[from]) : up ? -size[from] : down ? size[from] : 0;
            x.style.transform = y ? `translateY(${y}px)` : '';
            for (const row of i === from ? [x.firstChild, ghost] : [x.firstChild]) { setTone(row, now + 1, places); row.querySelector('.place').textContent = now + 1; }
          });
        },
        drop(box) { glide(el, () => { if (box && to !== from) put(id, 'order', to); draw(); }, id, box); },
      });
    };
    list.append(...order.map((id, i) => { const s = byId.get(id); return h('div.sort-item', { 'data-id': id }, h('div.rank-row.ranked.sortable', { ...tone(i + 1, places), 'data-card': id },
      h('div.grip', { onpointerdown: grab }, place(i + 1), h('span.time', when(s, tz)), h('span.dots6')),
      h('span.updown', h('button', { type: 'button', 'data-key': `${id}:up`, disabled: !i, 'aria-label': `Move ${label(s)} up`, onclick: () => step(id, -1) }, '↑'), h('button', { type: 'button', 'data-key': `${id}:down`, disabled: i === n - 1, 'aria-label': `Move ${label(s)} down`, onclick: () => step(id, 1) }, '↓')),
      cantButton(id)), h('div.why-row', whyLink(id), whyField(id))); }));
    return [h('div.day-head', h('h3', 'Order of preference')), list, cant.length > 0 && [h('div.day-head', h('h3', S.CANT)),
      cant.map(id => [h('div.rank-row.out.sortable', { 'data-card': id }, h('div.grip.still', place(0), h('span.time', when(byId.get(id), tz))), cantButton(id)), h('div.why-row', whyLink(id), whyField(id))])]];
  }

  // ---- Cards, for the ranking board and the podium
  const grabCard = id => e => {
    if (e.target.closest('.no, .link') || (e.pointerType !== 'mouse' && !e.target.closest('.handle'))) return;
    let zones, target = null;
    lift(e, {
      start(scroll) { zones = [...el.querySelectorAll('[data-zone]')].map(z => { const b = z.getBoundingClientRect(); return { z, left: b.left, right: b.right, top: b.top + scroll, bottom: b.bottom + scroll }; }); },
      move(at) {
        const under = (x, y) => zones.find(b => x >= b.left && x <= b.right && y >= b.top && y <= b.bottom)?.z, free = order.filter(o => o !== id).length;
        let z = under(at.x, at.y) ?? under(at.middle, (at.top + at.bottom) / 2) ?? null;
        // Places fill from the first one on, so a card over a later empty place goes to the first empty one.
        if (z?.dataset.k > free) z = el.querySelector(`[data-zone=order][data-k="${free}"]`);
        if (z !== target) { target?.classList.remove('target'); z?.classList.add('target'); target = z; }
      },
      drop(box) { target?.classList.remove('target'); glide(el, () => { if (box && target) put(id, target.dataset.zone, target.dataset.k && +target.dataset.k); draw(); }, id, box); },
    });
  };
  function card(s, where) {
    const id = s.id, k = order.indexOf(id) + 1;
    const press = () => { if (where === 'open' && order.length >= places) { full = true; return redraw(); } change(id, where === 'open' ? 'order' : 'open'); };
    return h(`div.card.${where}${where === 'step' ? '.handle' : ''}`, { 'data-card': id, onpointerdown: grabCard(id) }, h('span.handle', h('span.dots6')),
      h('button.card-time', { type: 'button', 'data-key': `${id}:time`, 'aria-label': `${label(s)}: ${where === 'open' ? `make this your ${S.nth(Math.min(order.length + 1, places))} choice` : k ? `${S.nth(k)} choice, press to take back` : `${S.CANT}, press to take back`}`, onclick: press }, when(s, tz)),
      where === 'open' ? h('button.no', { type: 'button', 'data-key': `${id}:cant`, title: S.CANT, 'aria-label': `${label(s)}: ${S.CANT}`, onclick: () => change(id, 'cant') }, icon('n')) : where !== 'step' && whyLink(id));
  }
  const pool = title => [h('div.day-head', h('h3', title)), h('div.pool', { 'data-zone': 'open' }, open().map(s => card(s, 'open')), !open().length && h('p.quiet', 'Every time has a place.'))];
  const cannot = () => [h('div.day-head.cant-head', h('h3', S.CANT)), h('div.cannot', { 'data-zone': 'cant' }, cant.map(id => [card(byId.get(id), 'out'), whyField(id)]), !cant.length && h('p.quiet', 'Press the cross on a time, or drag it here.'))];
  const drawBoard = () => h('div.places-grid',
    h('section.my-order', h('div.day-head', h('h3', 'Order of preference')), slots.map((_, i) => { const id = order[i]; return [h(id ? 'div.spot.full' : 'div.spot', { 'data-zone': 'order', 'data-k': i, ...(id ? tone(i + 1, places) : {}) }, place(i + 1), id && card(byId.get(id), 'placed')), id && whyField(id)]; })),
    h('section.others', pool('Unranked times'), cannot()));
  const drawPodium = () => [h('div.day-head', h('h3', 'Top three preferences')),
    h('div.steps', [1, 0, 2].filter(i => i < places).map(i => { const id = order[i]; return h(`div.step.s${i + 1}`, { 'data-zone': 'order', 'data-k': i, ...tone(i + 1, places) }, h('div.seat', id && card(byId.get(id), 'step')), h(id ? 'div.rise.full' : 'div.rise', String(i + 1))); })),
    pool('Unranked times'), cannot()];

  // ---- Numbered calendar. It stays on the page, so that it does not jump back to the first day at each press.
  function drawCalendar() {
    if (cal) return slots.forEach(cal.refresh);
    cal = week(slots, { tz, onpick: s => change(s.id, order.includes(s.id) ? 'open' : 'order'),
      state: s => { const k = order.indexOf(s.id) + 1, no = cant.includes(s.id); return { a: k ? 'r' : no ? 'n' : '', tone: k ? [k, places] : null, pressed: k, text: k ? `${S.nth(k)} choice` : no ? S.CANT : 'No number yet', mark: h('span.num', k ? String(k) : no ? '' : h('i.empty')) }; },
      corner: s => h('button.no', { type: 'button', title: S.CANT, 'aria-label': `${label(s)}: ${S.CANT}`, onclick: () => change(s.id, cant.includes(s.id) ? 'open' : 'cant') }, icon('n')) });
    area.replaceChildren(cal.el);
  }

  function draw() {
    const next = order.length + 1, all = !open().length;
    lead.textContent = kind === 'sort' ? (touched ? 'Best at the top.' : 'The times start in order of date.')
      : full ? 'Your top three is full. Press one of the three to take it back first.' : kind === 'podium' && order.length >= places ? 'Your top three is complete.' : all ? 'Every time has an answer.'
        : next === 1 ? 'Press the time you like best.' : `Now press your ${S.nth(next)} choice.`;
    if (kind === 'calendar') drawCalendar();
    else area.replaceChildren(...[{ list: drawList, sort: drawSort, board: drawBoard, podium: drawPodium }[kind]()].flat(Infinity).filter(Boolean));
    under.replaceChildren(...(['calendar', 'podium'].includes(kind) ? [lines()] : []).flat(Infinity).filter(Boolean));
  }
  draw();
  return { el, draw, setZone(zone) { tz = zone; cal = null; draw(); },
    read: () => ({ answers: Object.fromEntries([...order.map((id, i) => [id, i + 1]), ...cant.map(id => [id, 'n'])]), reasons: Object.fromEntries([...order, ...cant].filter(id => why[id]?.trim()).map(id => [id, why[id].trim()])) }),
    missing() {
      const n = open().length, few = places - order.length;
      if (kind === 'sort') return touched ? '' : 'You have not moved anything, so this is still the order of the dates.';
      if (kind === 'podium') return few > 0 && n ? `You have chosen ${order.length} of ${places} times.` : '';
      return n ? `${n === 1 ? '1 time has' : `${n} times have`} no number and ${n === 1 ? 'counts' : 'count'} as no preference.` : '';
    } };
}

/** Someone's ranking in short lines, for reading only. */
export function rankSummary(poll, answers, reasons, tz) {
  const order = S.orderOf(poll, answers), places = S.placesIn(poll), slots = S.sortSlots(poll.slots), byId = id => slots.find(s => s.id === id);
  const line = (s, k) => [h(k ? 'div.line' : 'div.line.out', k ? tone(k, places) : {}, h('span.place', k ? String(k) : icon('n')), h('span.when', when(s, tz), !k && h('small', S.CANT))), reasons?.[s.id] && h('p.said', reasons[s.id])];
  return h('div.board.summary', order.map((id, i) => line(byId(id), i + 1)), slots.filter(s => answers?.[s.id] === 'n').map(s => line(s, 0)));
}
/** One person's answer for one time, in the results table. */
export function rankCell(poll, r, s) {
  const k = S.orderOf(poll, r.answers).indexOf(s.id) + 1, no = r.answers?.[s.id] === 'n';
  return h(k ? 'td.r' : no ? 'td.n' : 'td', k ? tone(k, S.placesIn(poll)) : {}, h('b', k ? S.nth(k) : no ? [icon('n'), S.CANT] : '–'), r.reasons?.[s.id] && h('small', r.reasons[s.id]));
}
/** The times from best to worst, with points. */
export function rankResults(poll, responses, tz) {
  const scores = S.rankScores(poll, responses), most = scores[0].points || 1, n = S.placesIn(poll);
  return [h('h2', 'Overall ranking'), h('ol.score', scores.map(({ slot, points, firsts, no }, i) => h('li', h('span.place', String(i + 1)), h('span.when', when(slot, tz)),
    h('span.tally', h('span.bar', h('i', { style: { width: `${points / most * 100}%` } })), h('small', `${points} ${points === 1 ? 'point' : 'points'}. ${firsts} first ${firsts === 1 ? 'choice' : 'choices'}, ${no ? `${no} can’t attend` : 'everyone can attend'}.`))))),
  h('p.quiet', `A first choice gives ${n} ${n === 1 ? 'point' : 'points'}${n > 1 ? `, a second choice ${n - 1}${n > 2 ? ', and so on' : ''}` : ''}. “Can’t attend” and no preference give none.`)];
}

/** Lets an organiser try a layout with example times, and see the results it leads to. Nothing is saved. */
export function rankDemo(kind, choose) {
  const tz = S.localZone(), day = n => { const d = new Date(); d.setDate(d.getDate() + ((8 - d.getDay()) % 7 || 7) + n); return d; };
  const slot = (id, n, from, to) => ({ id, start: day(n).setHours(from, 0, 0, 0), end: day(n).setHours(to, 0, 0, 0) });
  const poll = { type: 'rank', rankBy: kind, slots: [slot('a', 0, 9, 10), slot('b', 0, 14, 16), slot('c', 1, 11, 12), slot('d', 2, 9, 11), slot('e', 2, 13, 14)] };
  const others = [{ name: 'Bo', answers: { b: 1, d: 2, a: 3, e: 4, c: 'n' }, reasons: { b: 'Straight after lunch suits me', c: 'I teach on Tuesday mornings' } }, { name: 'Cy', answers: { d: 1, b: 2, e: 3, a: 'n' }, reasons: { a: 'School run' } }, { name: 'Di', answers: { d: 1, a: 2, b: 3, c: 4 }, reasons: { d: 'I am in the building already' } }];
  const b = rankBoard(poll, {}, {}, { tz, colours: swatches }), body = h('div');
  const tabs = ['Respondent view', 'Organiser view'].map((t, i) => h('button', { type: 'button', onclick: () => turn(i) }, t));
  function turn(i) {
    tabs.forEach((t, j) => t.setAttribute('aria-pressed', String(i === j))); box.scrollTop = 0;
    if (!i) return body.replaceChildren(b.el);
    const mine = b.read(), all = [...others, ...(Object.keys(mine.answers).length ? [{ name: 'You', ...mine }] : [])];
    body.replaceChildren(...rankResults(poll, all, tz), h('h2', 'Individual rankings'), h('div.scroll', h('table.grid', h('thead', h('tr', h('th', 'Name'), poll.slots.map(s => h('th', when(s, tz))))), h('tbody', all.map(r => h('tr', h('th', r.name), poll.slots.map(s => rankCell(poll, r, s))))))));
  }
  const box = h('dialog.demo', { 'aria-label': `Demo: ${LAYOUTS[kind].name}`, onclose: () => box.remove() }, h('div.head', h('h2', `Demo: ${LAYOUTS[kind].name}`), h('button', { type: 'button', onclick: () => box.close() }, 'Close')),
    h('p.quiet', 'Rank the example times, then look at “Organiser view”. Three example people have already answered. Nothing here is saved.'), h('div.views', { role: 'group', 'aria-label': 'Show' }, tabs), body,
    h('div.acts.confirm', h('button.primary.big', { type: 'button', onclick: () => { choose(); box.close(); } }, `Use ${LAYOUTS[kind].name.toLowerCase()}`)));
  document.body.append(box); turn(0); box.showModal();
}
