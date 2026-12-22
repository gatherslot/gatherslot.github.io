import { h } from './dom.js';
import { ANSWERS, fmtClock, fmtTime, groupByDay } from './slots.js';

const SHAPES = { y: 'M4 13l6 6L20 6', m: 'M3 14c3-6 6-6 9-2s6 4 9-2', n: 'M5 5l14 14M19 5L5 19' };
/** Tick, wave or cross, so that an answer never depends on colour alone. */
export function icon(answer) {
  const box = h('i.icon', { 'aria-hidden': 'true' });
  if (SHAPES[answer]) box.innerHTML = `<svg viewBox="0 0 24 24"><path d="${SHAPES[answer]}"/></svg>`;
  return box;
}

/**
 * The answer board: one equal row per time, grouped by day. In a poll every row has a button for
 * each answer; for sign-up sheets and bookings there is a single button that takes the place.
 * The row fills with the colour of the answer.
 */
export function board(poll, answers, { tz, left = () => null, readonly = false, isNew = () => false }) {
  const isPoll = poll.type === 'poll', days = h('div'), rows = new Map(), choices = isPoll && !readonly;

  const full = s => left(s) === 0 && answers[s.id] !== 'y';
  const word = s => {
    const a = answers[s.id], free = left(s);
    if (isPoll) return ANSWERS[a] ?? 'No answer';
    return a === 'y' ? 'Yours' : full(s) ? 'Full' : readonly ? '' : s.places > 1 ? `${free} left` : 'Free';
  };
  function refresh(s) {
    const { el, picks } = rows.get(s.id), a = answers[s.id];
    el.dataset.a = a ?? '';
    for (const [k, b] of picks) {
      const on = choices ? k === a : !!a;
      b.classList.toggle('on', on);
      if (!readonly) b.setAttribute('aria-pressed', String(on));
      if (choices) continue;
      b.replaceChildren(icon(a), word(s));
      if (!readonly) { b.disabled = full(s); b.setAttribute('aria-label', `${fmtTime(s, tz)}${s.label ? `, ${s.label}` : ''}: ${word(s)}`); }
    }
  }
  const set = (s, a) => { if (a) answers[s.id] = a; else delete answers[s.id]; refresh(s); };
  /** Pressing the current answer again clears it. */
  function press(s, a) {
    const value = answers[s.id] === a ? undefined : a;
    if (value && poll.type === 'booking') for (const x of poll.slots) if (answers[x.id]) set(x, undefined);
    set(s, value);
  }

  function row(s) {
    const picks = new Map();
    if (choices) for (const [k, t] of Object.entries(ANSWERS)) picks.set(k, h('button.pick', { type: 'button', 'data-pick': k, onclick: () => press(s, k) }, icon(k), t));
    else picks.set('y', readonly ? h('div.pick.wide') : h('button.pick.wide', { type: 'button', onclick: () => press(s, 'y') }));
    const el = h('div.slot', { role: 'group', 'data-id': s.id, 'aria-label': `${fmtTime(s, tz)}${s.label ? `, ${s.label}` : ''}` },
      labelled && h('span.label', { title: s.label || null }, [isNew(s) && !answers[s.id] ? 'New time' : '', s.label].filter(Boolean).join(': ')),
      h('span.time', s.allDay ? h('b', 'All day') : [h('b', fmtClock(s.start, tz)), ' ', h('small', `to ${fmtClock(s.end, tz)}`)]), [...picks.values()]);
    rows.set(s.id, { el, picks });
    refresh(s);
    return el;
  }

  // If one row needs a line for a label, every row gets it, so that they stay the same height.
  const labelled = poll.slots.some(s => s.label || (choices && isNew(s) && !answers[s.id]));
  function draw() {
    rows.clear();
    days.replaceChildren(...groupByDay(poll.slots, tz).map(d => {
      const date = new Intl.DateTimeFormat('en-GB', { timeZone: d.slots[0].allDay ? 'UTC' : tz, weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }).format(d.slots[0].start);
      return h('section.day', { 'aria-label': d.label }, h('div.day-head', h('h3', date),
        choices && h('button.link', { type: 'button', 'aria-label': `Yes to all of ${d.label}`, onclick: () => d.slots.forEach(s => set(s, 'y')) }, 'Yes to all')), d.slots.map(row));
    }));
  }
  draw();
  // Room for the longest label, on a phone and on a wider screen.
  const long = Math.max(...poll.slots.map(s => (s.label ?? '').length)) + (poll.slots.some(isNew) ? 10 : 0);
  const lines = per => String(Math.max(1, Math.ceil(long / per)));
  const el = h(labelled ? 'div.board.tall' : 'div.board', { style: { '--lines': lines(30), '--wide-lines': lines(75) } }, choices && h('p.lead', 'Choose an answer for each time.'), days,
    choices && h('button.link.rest', { type: 'button', onclick: () => poll.slots.forEach(s => { if (!answers[s.id]) set(s, 'n'); }) }, 'Mark the rest as no'));
  return { el, draw, setZone(zone) { tz = zone; draw(); } };
}
