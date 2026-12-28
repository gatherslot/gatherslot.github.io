// Other times that respondents propose in a group poll: the form, and the line below each one.
import { h, toast } from './dom.js';
import * as S from './slots.js';

const WEEK = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'], KINDS = { time: 'Time', days: 'Days', week: 'Weekly', custom: 'Custom' };
const fmt = (t, o) => new Intl.DateTimeFormat('en-GB', { timeZone: 'UTC', ...o }).format(t), date = t => new Date(t).toISOString().slice(0, 10), midnight = v => Date.parse(`${v}T00:00Z`), monthOf = t => { const d = new Date(t); return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1); };

/** `zone()` is the time zone on the page, `listed()` all times that are already there, and `add` gets the new ones. */
export function proposalForm({ zone, listed, add, room }) {
  const today = () => Math.floor(S.toWall(Date.now(), zone()) / S.DAY) * S.DAY, first = Math.max(today(), Math.floor(Math.min(...listed().map(s => (s.allDay ? s.start : S.toWall(s.start, zone())))) / S.DAY) * S.DAY);
  const f = { date: date(first), last: date(first), from: '19:00', to: '20:00', day: 0, timed: false, note: '' }, chosen = new Set(), box = h('div'); let open = false, kind = 'time', month = monthOf(first);
  const draw = () => { box.replaceChildren(open ? form() : h('button.propose', { type: 'button', onclick: () => { open = true; draw(); box.querySelector('input, select')?.focus({ preventScroll: true }); } }, 'Propose an alternative')); };
  const shut = () => { open = false; chosen.clear(); f.note = ''; draw(); box.querySelector('button')?.focus({ preventScroll: true }); };
  const field = (label, k, type) => h('label.field', h('span', label), h('span.inbox', h('input', { type, value: f[k], onchange: e => { f[k] = e.target.value; } }))), times = () => h('div.two', field('Start', 'from', 'time'), field('End', 'to', 'time'));
  /** Turns a date and the two clock times into a real moment. An end before the start is on the next day. */
  function timed(day) { const at = v => day + Date.parse(`1970-01-01T${v}Z`), a = at(f.from); let b = at(f.to); if (b < a) b += S.DAY; return { start: S.fromWall(a, zone()), end: S.fromWall(b, zone()), allDay: false }; }
  function send() {
    const needTimes = kind === 'time' || kind === 'week' || (kind === 'custom' && f.timed); let days = [];
    if (needTimes && (!f.from || !f.to)) return toast('Fill in the start and end time.');
    if (needTimes && f.from === f.to) return toast('The end time must differ from the start time.');
    if ((kind === 'time' || kind === 'days') && !f.date) return toast('Choose a date.');
    if (kind === 'time') days = [timed(midnight(f.date))];
    else if (kind === 'week') { const now = today(); days = [{ ...timed(now + ((f.day - (new Date(now).getUTCDay() + 6) % 7 + 7) % 7) * S.DAY), weekly: true }]; }
    else if (kind === 'days') { const a = midnight(f.date), b = midnight(f.last); if (!(b >= a)) return toast('The last day must not be before the first day.'); if (b - a > 59 * S.DAY) return toast('Choose at most 60 days.'); days = [{ start: a, end: b + S.DAY, allDay: true }]; }
    else { if (!chosen.size) return toast('Select at least one date.'); days = [...chosen].sort((a, b) => a - b).map(d => (f.timed ? timed(d) : { start: d, end: d + S.DAY, allDay: true })); }
    if (days.some(d => (d.allDay ? d.start < today() : !d.weekly && d.start < Date.now()))) return toast('Choose a moment that has not passed yet.');
    const key = s => `${S.slotKey(s)}|${s.weekly ? 1 : 0}`, have = new Set(listed().map(key)), list = days.filter(d => !have.has(key(d)));
    if (!list.length) return toast('This time is already in the poll.');
    if (list.length > room()) return toast(room() ? `You can propose ${room()} more ${room() === 1 ? 'time' : 'times'}.` : 'You have reached the limit of 20 proposals. Remove one first.');
    add(list.map(d => ({ id: S.newId(), weekly: false, ...d, note: f.note.trim() }))); shut();
  }
  function months() {
    const d = new Date(month), y = d.getUTCFullYear(), m = d.getUTCMonth(), turn = by => () => { month = Date.UTC(y, m + by, 1); draw(); }, there = new Set(listed().map(s => Math.floor((s.allDay ? s.start : S.toWall(s.start, zone())) / S.DAY) * S.DAY));
    return h('div.date-cal', h('div.monhead', h('button', { type: 'button', 'aria-label': 'Previous month', disabled: month <= monthOf(today()), onclick: turn(-1) }, '‹'), h('b', { 'aria-live': 'polite' }, fmt(month, { month: 'long', year: 'numeric' })), h('button', { type: 'button', 'aria-label': 'Next month', onclick: turn(1) }, '›')),
      h('div.mon', WEEK.map(w => h('small', w.slice(0, 3))), Array.from({ length: (d.getUTCDay() + 6) % 7 }, () => h('span')), Array.from({ length: new Date(Date.UTC(y, m + 1, 0)).getUTCDate() }, (_, i) => {
        const t = Date.UTC(y, m, i + 1), on = chosen.has(t); if (t < today()) return h('span.off', String(i + 1));
        return h(`button${on ? '.sel' : ''}${there.has(t) ? '.dot' : ''}`, { type: 'button', 'data-day': t, 'aria-pressed': String(on), 'aria-label': `${fmt(t, { weekday: 'long', day: 'numeric', month: 'long' })}${there.has(t) ? ', already in the poll' : ''}`, onclick: () => { on ? chosen.delete(t) : chosen.add(t); draw(); box.querySelector(`[data-day="${t}"]`)?.focus({ preventScroll: true }); } }, h('b', String(i + 1)));
      })), h('p.quiet', 'A dot marks a date that is already in the poll.'));
  }
  function form() {
    const body = {
      time: () => [field('Date', 'date', 'date'), times()],
      days: () => h('div.two', field('First day', 'date', 'date'), field('Last day', 'last', 'date')),
      week: () => [h('label.field', h('span', 'Day'), h('select', { onchange: e => { f.day = +e.target.value; } }, WEEK.map((w, i) => h('option', { value: i, selected: i === f.day }, w)))), times()],
      custom: () => [h('p.quiet', 'Select every date that you want to propose. Each one is answered separately.'), months(), h('label.check', h('input', { type: 'checkbox', checked: f.timed, onchange: e => { f.timed = e.target.checked; draw(); } }), h('span', 'Specify a time')), f.timed && times()],
    }[kind]();
    return h('div.propose-form', { role: 'group', 'aria-label': 'Propose an alternative' }, h('h3', 'Propose an alternative'), h('div.views', { role: 'group', 'aria-label': 'Kind of time' }, Object.entries(KINDS).map(([k, t]) => h('button', { type: 'button', 'aria-pressed': String(k === kind), onclick: () => { kind = k; draw(); } }, t))), body,
      kind !== 'days' && (kind !== 'custom' || f.timed) && h('p.quiet', `Times are in ${S.zoneName(zone(), listed().filter(s => !s.weekly))}.`),
      h('label.field', h('span', 'Comment on this proposal (optional)'), h('input', { type: 'text', value: f.note, maxlength: 300, oninput: e => { f.note = e.target.value; } })),
      h('p.quiet', 'Everyone with this link can see your proposal, its comment and your name.'),
      h('div.acts', h('button.primary', { type: 'button', onclick: send }, kind === 'custom' && chosen.size > 1 ? `Add ${chosen.size} proposals` : 'Add proposal'), h('button', { type: 'button', onclick: shut }, 'Cancel')));
  }
  draw();
  return { el: box, draw };
}

/** Who proposed a time, their comment and, if respondents may see answers, the numbers so far. */
export const proposalLine = (s, { counts = null, remove = null }) => h('div.by', h('p', s.mine ? 'Proposed by you' : `Proposed by ${s.by}`, s.unsent && ', not submitted yet', counts && ` · ${counts.y} yes, ${counts.m} if need be`, s.note && h('span', s.note)), remove && h('button.link', { type: 'button', 'aria-label': `Remove the proposal ${s.label || ''}`.trim(), onclick: remove }, 'Remove'));
