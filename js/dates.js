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
export function dateCalendar(poll, answers, { readonly = false, others = null, everyone = false, colours = null, onchange = () => {} } = {}) {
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
    el.replaceChildren(...[colours && h('div.palette', colours), h('div.monhead', h('button', { type: 'button', 'aria-label': 'Previous month', disabled: page <= first, onclick: turn(-1) }, '‹'), h('b', { 'aria-live': 'polite' }, fmt(page, { month: 'long', year: 'numeric' })), h('button', { type: 'button', 'aria-label': 'Next month', disabled: Date.UTC(y, m + 1, 1) > last, onclick: turn(1) }, '›')),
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

/** The organiser's view of the results. `edit` and `remove` get a response. */
export function dateResults(poll, responses, { edit, remove, colours }) {
  const list = bestDates(poll, responses), total = responses.length, box = h('div'); let all = false;
  const draw = () => box.replaceChildren(...list.slice(0, all ? 200 : 5).map(p => { const quiet = total - p.y.length - p.m.length - p.n.length; return h('div.date-card', h('div.t', h('b', spell(p.slots)), h('small', [p.m.length ? `Maybe: ${and(p.m.map(r => r.name))}.` : '', p.n.length ? `Not available: ${and(p.n.map(r => r.name))}.` : '', quiet ? `No answer: ${quiet === 1 ? '1 person' : `${quiet} people`}.` : ''].filter(Boolean).join(' ') || 'Everyone is available.')), h('div.v', h('b', `${p.y.length} of ${total}`), 'available')); }),
    ...(list.length > 5 ? [h('button.link', { onclick: () => { all = !all; draw(); } }, all ? 'Show fewer dates' : 'Show all dates')] : []));
  draw();
  return [h('h2', 'Dates by availability'), h('p.quiet', 'Neighbouring dates with the same answers are combined.'), list.length ? box : h('p', 'Nobody has marked a date as available yet.'),
    h('h2', 'Calendar'), dateCalendar(poll, {}, { readonly: true, everyone: true, others: responses, colours }).el,
    h('h2', 'Individual responses'), h('div.date-people', responses.map(r => h('section', h('div.head', h('h3', r.name), h('div.acts', h('button.link', { 'aria-label': `Edit ${r.name}`, onclick: () => edit(r) }, 'Edit'), h('button.link', { 'aria-label': `Remove ${r.name}`, onclick: () => remove(r) }, 'Remove'))), dateSummary(poll, r.answers), r.comment && h('p', h('b', 'Comment: '), r.comment))))];
}

/** The two fields of the editor that replace the week calendar. Returns { el, read }, where `read` gives the days or null after telling what is wrong. */
export function dateRange(slots, changed) {
  const value = t => new Date(t).toISOString().slice(0, 10), l = S.sortSlots(slots), box = (name, v) => h('input', { type: 'date', name, value: v, oninput: () => { say(); changed(); } });
  const a = box('firstDate', l.length ? value(l[0].start) : ''), b = box('lastDate', l.length ? value(l.at(-1).start) : ''), out = h('p.quiet', { role: 'status' });
  const count = () => (a.value && b.value ? Math.round((Date.parse(b.value) - Date.parse(a.value)) / S.DAY) + 1 : 0);
  const say = () => { const n = count(); out.textContent = n > 0 ? `${n === 1 ? '1 date' : `${n} dates`} on the calendar.${n > MAX_DAYS ? ` Choose at most ${MAX_DAYS}.` : ''}` : ''; }; say();
  return { el: h('div.date-range', h('p.quiet', 'Respondents mark each date from the first to the last as available, maybe or not available.'), h('div.two', h('label.field', h('span', 'First date'), h('span.inbox', a)), h('label.field', h('span', 'Last date'), h('span.inbox', b))), out),
    read() {
      const n = count(); if (!a.value || !b.value) { (a.value ? b : a).focus(); toast('Fill in the first and last date.'); return null; }
      if (n < 1) { b.focus(); toast('The last date must not be before the first.'); return null; } if (n > MAX_DAYS) { b.focus(); toast(`Choose at most ${MAX_DAYS} dates, which is about six months.`); return null; }
      return daySlots(Date.parse(a.value), Date.parse(b.value));
    } };
}

/** The example on the home page. */
export function dateExample(colours) {
  const now = new Date(), first = Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1), slots = daySlots(first, Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 3, 0)), fri = (12 - new Date(first).getUTCDay()) % 7;
  const mark = (y, n = [], m = []) => Object.fromEntries([...m.map(i => [slots[fri + i].id, 'm']), ...y.map(i => [slots[fri + i].id, 'y']), ...n.map(i => [slots[fri + i].id, 'n'])]);
  const others = [mark([0, 1, 2, 7, 8, 9]), mark([0, 1, 7, 8, 9]), mark([7, 8, 9, 14], [], [15]), mark([8, 9, 14, 15, 16]), mark([1, 2, 8, 9])].map(answers => ({ answers }));
  return [h('p.lead', 'Press a date once for available, twice for maybe and three times for not available.'), dateCalendar({ slots }, mark([7, 8, 9], [0], [1]), { others, colours }).el];
}
