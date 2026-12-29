// The date finder: people mark whole days on a calendar as available, maybe or not available.
import { h, toast } from './dom.js';
import { icon } from './board.js';
import * as S from './slots.js';

const WEEK = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'], fmt = (t, o) => new Intl.DateTimeFormat('en-GB', { timeZone: 'UTC', ...o }).format(t);
const monthOf = t => { const d = new Date(t); return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1); }, dayName = t => fmt(t, { weekday: 'short', day: 'numeric', month: 'long' }).replace(',', '');
export const and = l => (l.length < 2 ? l.join('') : `${l.slice(0, -1).join(', ')} and ${l.at(-1)}`);
export const MAX_DAYS = 184;
export const OTHERS = { none: 'Not shown', count: 'Number of people for each date', names: 'Names, dates and comments of everyone' };
/** One whole day for each date from the first to the last, both as midnight in UTC. The id follows from the date, so answers survive a change of the range. */
export const daySlots = (first, last) => Array.from({ length: Math.round((last - first) / S.DAY) + 1 }, (_, i) => { const start = first + i * S.DAY; return { id: `d${new Date(start).toISOString().slice(0, 10).replaceAll('-', '')}`, start, end: start + S.DAY, allDay: true }; });
/** Dates in words, with days in a row as one period: "Fri 12 March to Sun 14 March and Fri 19 March". */
export const spell = slots => and(S.periods(slots).map(p => (p.end - p.start > S.DAY ? `${dayName(p.start)} to ${dayName(p.end - S.DAY)}` : dayName(p.start))));

/** The calendar. `others`: a list of { name?, answers } to count, or null if the organiser does not show them. */
export function dateCalendar(poll, answers, { readonly = false, others = null, everyone = false, onchange = () => {} } = {}) {
  const slots = S.sortSlots(poll.slots), at = new Map(slots.map(s => [s.start, s])), first = slots[0].start, last = slots.at(-1).start, named = !!others?.some(o => o.name);
  const mine = slots.find(s => answers[s.id]), el = h('div.date-cal'); let page = monthOf((mine ?? slots[0]).start), picked = null;
  const who = (s, a) => (others ?? []).filter(o => o.answers?.[s.id] === a), NEXT = { undefined: 'y', y: 'm', m: 'n' };
  const status = named && h('p.quiet', { role: 'status' });
  const tell = () => { if (!named) return; const y = picked && who(picked, 'y').map(o => o.name), m = picked && who(picked, 'm').map(o => o.name), n = picked && who(picked, 'n').map(o => o.name); status.textContent = picked ? `${dayName(picked.start)}. Available: ${and(y) || (everyone || readonly ? 'nobody' : 'nobody else yet')}.${m.length ? ` Maybe: ${and(m)}.` : ''}${n.length ? ` Not available: ${and(n)}.` : ''}` : `Press a date to see who ${everyone || readonly ? 'is' : 'else is'} available.`; };
  function press(s) { picked = s; if (!readonly) { const a = NEXT[answers[s.id]]; if (a) answers[s.id] = a; else delete answers[s.id]; onchange(); } const id = s.id; draw(); el.querySelector(`[data-id=${id}]`)?.focus({ preventScroll: true }); }
  function draw() {
    const d = new Date(page), y = d.getUTCFullYear(), m = d.getUTCMonth(), turn = by => () => { page = Date.UTC(y, m + by, 1); draw(); };
    const cell = i => {
      const t = Date.UTC(y, m, i + 1), s = at.get(t); if (!s) return h('span.off', String(i + 1));
      const a = answers[s.id], n = who(s, 'y').length, k = who(s, 'm').length;
      return h(a ? `button.${a}` : 'button', { type: 'button', 'data-id': s.id, disabled: readonly && !named, 'aria-label': `${dayName(t)}: ${a ? S.DATES[a].toLowerCase() : 'no answer'}${others ? `, ${n} ${everyone ? (n === 1 ? 'person' : 'people') : n === 1 ? 'other' : 'others'} available${k ? `, ${k} maybe` : ''}` : ''}`, onclick: () => press(s) },
        h('b', String(i + 1)), a && icon(a), others && h('small', n ? String(n) : ''), others && n > 0 && h('i.level', { style: { '--w': `${n / others.length * 100}%` } }));
    };
    el.replaceChildren(...[h('div.monhead', h('button', { type: 'button', 'aria-label': 'Previous month', disabled: page <= first, onclick: turn(-1) }, '‹'), h('b', { 'aria-live': 'polite' }, fmt(page, { month: 'long', year: 'numeric' })), h('button', { type: 'button', 'aria-label': 'Next month', disabled: Date.UTC(y, m + 1, 1) > last, onclick: turn(1) }, '›')),
      h(others ? 'div.mon.counts' : 'div.mon', WEEK.map(w => h('small', w)), Array.from({ length: (d.getUTCDay() + 6) % 7 }, () => h('span')), Array.from({ length: new Date(Date.UTC(y, m + 1, 0)).getUTCDate() }, (_, i) => cell(i))),
      h('p.calkey', h('span', h('i.y', icon('y')), S.DATES.y), h('span', h('i.m', icon('m')), S.DATES.m), h('span', h('i.n', icon('n')), S.DATES.n), others && h('span', h('i.level'), everyone ? 'Number of people available' : 'Number of others available')), status].filter(Boolean));
    tell();
  }
  draw();
  return { el, draw, refresh: draw, setZone() {} };
}

/** A response in words, below or in place of the calendar. */
export const dateSummary = (poll, answers) => h('div.summary', ['y', 'm', 'n'].map(a => { const l = poll.slots.filter(s => answers[s.id] === a); return l.length > 0 && h('p', h('b', `${S.DATES[a]}: `), spell(l)); }));

/** Neighbouring dates with the same answers as one period, best first. Like in a group poll, someone who marked a maybe can attend, and more certain dates come before less certain ones. */
export function bestDates(poll, responses) {
  const out = [];
  for (const s of S.sortSlots(poll.slots)) {
    const [y, m, n] = ['y', 'm', 'n'].map(a => responses.filter(r => r.answers[s.id] === a)), key = [y, m, n].map(l => l.map(r => r.id)).join('|'), last = out.at(-1);
    if (last?.key === key && last.slots.at(-1).end === s.start) last.slots.push(s); else out.push({ key, slots: [s], y, m, n });
  }
  return out.filter(p => p.y.length + p.m.length).sort((a, b) => b.y.length + b.m.length - a.y.length - a.m.length || b.y.length - a.y.length || a.n.length - b.n.length || b.slots.length - a.slots.length || a.slots[0].start - b.slots[0].start);
}

/** The number of dates in a row that the organiser needs, or 0. */
export const needed = poll => (poll.days > 1 ? poll.days : 0);
/** The dates to announce unless the organiser chooses others. */
export function suggested(poll, responses) { const n = needed(poll), run = n && S.bestRuns(poll, responses, n)[0]; return run ? run.slots.slice(0, n) : bestDates(poll, responses)[0]?.slots; }

/** Who answered what in one week: a row for each respondent and a column for each date, with the dates of `p` marked. Starts on the Monday before, or on the first date of a period that does not fit in that week. */
function whoTable(poll, responses, p) {
  const slots = S.sortSlots(poll.slots), first = p.slots[0].start, end = p.slots.at(-1).end, monday = first - ((new Date(first).getUTCDay() + 6) % 7) * S.DAY, chosen = new Set(p.slots.map(s => s.id)), box = h('div.who-box');
  let from = end <= monday + 7 * S.DAY ? monday : first;
  const score = r => p.slots.reduce((t, s) => t + ({ y: 1, m: .99 }[r.answers[s.id]] ?? 0), 0), people = [...responses].sort((a, b) => score(b) - score(a));
  const draw = focus => {
    const days = slots.filter(s => s.start >= from && s.start < from + 7 * S.DAY), look = s => (chosen.has(s.id) ? 'in' : ''), edge = s => [look(s), s === p.slots[0] && 'from', s === p.slots.at(-1) && 'to'].filter(Boolean).join(' ');
    const step = (name, by, sign, off) => h('button', { type: 'button', 'aria-label': name, 'data-by': by, disabled: off, onclick: () => { from += by * S.DAY; draw(by); } }, sign);
    const early = !slots.some(s => s.start < from), late = !slots.some(s => s.start >= from + 7 * S.DAY);
    box.replaceChildren(...[!(early && late) && h('div.monhead', step('Earlier dates', -7, '‹', early), h('b', { 'aria-live': 'polite' }, spell(days)), step('Later dates', 7, '›', late)),
      h('table.attend', { style: { '--n': days.length } }, h('thead', h('tr', h('th', { scope: 'col' }, h('span.sr', 'Name')), days.map(s => h('th', { scope: 'col', class: edge(s) }, h('small', fmt(s.start, { weekday: 'short' })), h('b', fmt(s.start, { day: 'numeric' })))))),
        h('tbody', people.map(r => h('tr', h('th', { scope: 'row' }, r.name), days.map(s => { const a = r.answers[s.id]; return h('td', { class: edge(s) }, h(a ? `i.${a}` : 'i', a && icon(a)), h('span.sr', a ? S.DATES[a] : 'No answer')); })))),
        h('tfoot', h('tr', h('th', { scope: 'row' }, 'Available'), days.map(s => h('td', { class: edge(s) }, String(responses.filter(r => r.answers[s.id] === 'y').length))))))].filter(Boolean));
    if (focus) box.querySelector(`[data-by="${focus}"]:enabled, [data-by="${-focus}"]`)?.focus({ preventScroll: true });
  };
  draw(); return box;
}

/** The organiser's view of the results. `edit` and `remove` get a response. */
export function dateResults(poll, responses, { edit, remove }) {
  const n = needed(poll), runs = n ? S.bestRuns(poll, responses, n) : [], list = runs.length ? runs : bestDates(poll, responses), total = responses.length, box = h('div'), names = l => and(l.map(r => r.name)); let all = false, open = 0;
  const card = (p, i) => {
    const part = p.part ?? [], quiet = total - p.y.length - p.m.length - p.n.length - part.length, wide = p.part && p.slots.length > n;
    const text = [p.m.length ? `Maybe: ${names(p.m)}.` : '', part.length ? `Part of the time: ${part.map(x => `${x.r.name} (${spell(x.days)})`).join(', ')}.` : '', p.n.length ? `Not available: ${names(p.n)}.` : '', quiet ? `No answer: ${quiet === 1 ? '1 person' : `${quiet} people`}.` : ''].filter(Boolean).join(' ');
    return h('div.date-card', h('div.t', h('b', wide ? `Any ${n} days from ${spell(p.slots)}` : spell(p.slots)), h('small', text || 'Everyone is available.'),
      h('button.link', { type: 'button', 'data-i': i, 'aria-expanded': String(open === i), onclick: () => { open = open === i ? -1 : i; draw(); box.querySelector(`[data-i="${i}"]`).focus({ preventScroll: true }); } }, open === i ? 'Hide who is available' : 'Show who is available')), h('div.v', h('b', `${p.y.length} of ${total}`), 'available'),
      open === i && whoTable(poll, responses, p));
  };
  const draw = () => box.replaceChildren(...list.slice(0, all ? 200 : 5).map(card),
    ...(list.length > 5 ? [h('button.link', { onclick: () => { all = !all; draw(); } }, all ? 'Show fewer dates' : 'Show all dates')] : []));
  draw();
  const about = !n ? 'Neighbouring dates with the same answers are combined.' : runs.length ? `Each option is ${n} days in a row, and the number shows how many people are available on all of them.` : `Nobody is available for ${n} days in a row. These are the best single dates and shorter periods.`;
  return [h('h2', 'Dates by availability'), list.length ? [h('p.quiet', about), box] : h('p', 'Nobody has marked a date as available yet.'),
    h('h2', 'Calendar'), dateCalendar(poll, {}, { readonly: true, everyone: true, others: responses }).el,
    h('h2', 'Individual responses'), h('div.date-people', responses.map(r => h('section', h('div.head', h('h3', r.name), h('div.acts', h('button.link', { 'aria-label': `Edit ${r.name}`, onclick: () => edit(r) }, 'Edit'), h('button.link', { 'aria-label': `Remove ${r.name}`, onclick: () => remove(r) }, 'Remove'))), dateSummary(poll, r.answers), r.comment && h('p', h('b', 'Comment: '), r.comment))))];
}

/** The two fields of the editor that replace the week calendar. Returns { el, read }, where `read` gives the days or null after telling what is wrong. */
export function dateRange(slots, days, changed) {
  const value = t => new Date(t).toISOString().slice(0, 10), l = S.sortSlots(slots), box = (name, v) => h('input', { type: 'date', name, value: v, oninput: () => { say(); changed(); } });
  const a = box('firstDate', l.length ? value(l[0].start) : ''), b = box('lastDate', l.length ? value(l.at(-1).start) : ''), out = h('p.quiet', { role: 'status' });
  const run = h('input', { type: 'number', name: 'days', inputmode: 'numeric', min: 1, max: MAX_DAYS, value: days || '', placeholder: 'Any', oninput: changed });
  const count = () => (a.value && b.value ? Math.round((Date.parse(b.value) - Date.parse(a.value)) / S.DAY) + 1 : 0);
  const say = () => { const n = count(); out.textContent = n > 0 ? `${n === 1 ? '1 date' : `${n} dates`} on the calendar.${n > MAX_DAYS ? ` Choose at most ${MAX_DAYS}.` : ''}` : ''; }; say();
  return { el: h('div.date-range', h('p.quiet', 'Respondents mark each date from the first to the last as available, maybe or not available.'), h('div.two', h('label.field', h('span', 'First date'), h('span.inbox', a)), h('label.field', h('span', 'Last date'), h('span.inbox', b))), out,
    h('label.field', h('span', 'Number of days needed (optional)'), h('small', 'For example 3 for a long weekend. The results then compare every 3 days in a row by who is available on all of them. Respondents still mark single dates.'), h('span.inbox', run))),
    read() {
      const n = count(); if (!a.value || !b.value) { (a.value ? b : a).focus(); toast('Fill in the first and last date.'); return null; }
      if (n < 1) { b.focus(); toast('The last date must not be before the first.'); return null; } if (n > MAX_DAYS) { b.focus(); toast(`Choose at most ${MAX_DAYS} dates, which is about six months.`); return null; }
      const need = Number(run.value || 0); if (!Number.isInteger(need) || need < 0 || need > n) { run.focus(); toast(`The number of days needed must be a whole number from 1 to ${n}, the number of dates on the calendar.`); return null; }
      return daySlots(Date.parse(a.value), Date.parse(b.value));
    } };
}

/** The example on the home page. */
export function dateExample() {
  const now = new Date(), first = Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1), slots = daySlots(first, Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 3, 0)), fri = (12 - new Date(first).getUTCDay()) % 7;
  const mark = (y, n = [], m = []) => Object.fromEntries([...m.map(i => [slots[fri + i].id, 'm']), ...y.map(i => [slots[fri + i].id, 'y']), ...n.map(i => [slots[fri + i].id, 'n'])]);
  const others = [mark([0, 1, 2, 7, 8, 9]), mark([0, 1, 7, 8, 9]), mark([7, 8, 9, 14], [], [15]), mark([8, 9, 14, 15, 16]), mark([1, 2, 8, 9])].map(answers => ({ answers }));
  return [h('p.lead', 'Press a date once for available, twice for maybe and three times for not available.'), dateCalendar({ slots }, mark([7, 8, 9], [0], [1]), { others }).el];
}
